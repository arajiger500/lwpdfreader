import { get, writable, type Subscriber } from 'svelte/store';
import { loadPageInk, applyInkChange } from './ink-storage';
import { fitsInkPage, pasteInk } from './ink-selection';
import { strokeOrder, type InkChange, type InkPoint, type Stroke } from './ink-types';
export interface InkPageState {
  strokes: Stroke[];
  loaded: boolean;
  error: string | null;
}
export interface InkStatus {
  pending: number;
  failed: boolean;
  canUndo: boolean;
  canRedo: boolean;
  historyActions: number;
}
export interface LassoSelection {
  page: number;
  polygon: InkPoint[];
  roots: Set<string>;
}

interface Page {
  state: InkPageState;
  store: ReturnType<typeof writable<InkPageState>>;
  users: number;
  used: number;
  loading?: Promise<void>;
}
interface Job {
  change: InkChange;
  kind: 'edit' | 'undo' | 'redo';
  entry?: InkChange;
}
export class InkSession {
  readonly status = writable<InkStatus>({
    pending: 0,
    failed: false,
    canUndo: false,
    canRedo: false,
    historyActions: 0,
  });
  readonly selection = writable<LassoSelection | null>(null);
  readonly placingInk = writable(false);
  private pages = new Map<number, Page>();
  private queue: Job[] = [];
  private undoStack: InkChange[] = [];
  private redoStack: InkChange[] = [];
  private running?: Promise<void>;
  private failure = false;
  private historyPoints = 0;
  private historyBusy = false;
  private historyPage: number | undefined;
  penActive = false;
  penFinishedAt = -Infinity;
  constructor(
    readonly documentId: string,
    private onError: (error: unknown) => void,
    readonly clipboard = writable<Stroke[]>([]),
  ) {}
  get inputBlocked() {
    return this.failure || this.historyBusy;
  }
  get failed() {
    return this.failure;
  }
  private page(n: number): Page {
    let page = this.pages.get(n);
    if (!page) {
      const state: InkPageState = { strokes: [], loaded: false, error: null };
      page = { state, store: writable(state), users: 0, used: Date.now() };
      this.pages.set(n, page);
    }
    page.used = Date.now();
    return page;
  }
  private async load(n: number) {
    const page = this.page(n);
    if (page.state.loaded) return;
    if (page.loading) return page.loading;
    page.loading = loadPageInk(this.documentId, n)
      .then((strokes) => {
        page.state = { strokes, loaded: true, error: null };
        page.store.set(page.state);
      })
      .catch((e) => {
        page.state = { ...page.state, error: e instanceof Error ? e.message : String(e) };
        page.store.set(page.state);
        this.failure = true;
        this.publish();
        this.onError(e);
      })
      .finally(() => {
        page.loading = undefined;
        this.evict();
      });
    return page.loading;
  }
  subscribePage(n: number, run: Subscriber<InkPageState>) {
    const page = this.page(n);
    page.users++;
    const off = page.store.subscribe(run);
    void this.load(n);
    return () => {
      off();
      page.users--;
      this.evict();
    };
  }
  private evict() {
    const unused = [...this.pages]
      .filter(
        ([n, p]) =>
          !p.users &&
          !p.loading &&
          n !== this.historyPage &&
          !this.queue.some((j) => j.change.page === n),
      )
      .sort((a, b) => a[1].used - b[1].used);
    while (this.pages.size > 12 && unused.length) this.pages.delete(unused.shift()![0]);
  }
  private apply(change: InkChange) {
    const page = this.page(change.page);
    const removed = new Set(change.before.map((s) => s.id));
    const added = new Set(change.after.map((s) => s.id));
    page.state = {
      ...page.state,
      strokes: [
        ...page.state.strokes.filter((s) => !removed.has(s.id) && !added.has(s.id)),
        ...change.after,
      ].sort(strokeOrder),
    };
    page.store.set(page.state);
  }
  private publish() {
    this.status.set({
      pending: this.queue.length,
      failed: this.failure,
      canUndo: !this.failure && !this.historyBusy && !this.queue.length && !!this.undoStack.length,
      canRedo: !this.failure && !this.historyBusy && !this.queue.length && !!this.redoStack.length,
      historyActions: this.undoStack.length,
    });
  }
  commit(change: InkChange, finishingActiveStroke = false) {
    if (this.historyBusy) throw new Error('Undo or redo is still finishing. Wait before drawing.');
    if (this.failure && !finishingActiveStroke)
      throw new Error('Retry unsaved ink before drawing again.');
    if (!this.page(change.page).state.loaded) throw new Error('Ink is still loading.');
    if (change.documentId !== this.documentId) throw new Error('Wrong ink session.');
    if (!change.before.length && !change.after.length) return;
    this.redoStack = [];
    this.enqueue({ change, kind: 'edit' });
  }
  private enqueue(job: Job) {
    this.apply(job.change);
    this.queue.push(job);
    this.publish();
    void this.drain();
  }
  private drain(): Promise<void> {
    if (this.running) return this.running;
    this.running = (async () => {
      while (this.queue.length && !this.failure) {
        const job = this.queue[0];
        try {
          const saved = await applyInkChange(job.change);
          const page = this.pages.get(job.change.page);
          if (page) {
            const stamped = new Map(saved.map((s) => [s.id, s]));
            page.state = {
              ...page.state,
              strokes: page.state.strokes.map((s) => stamped.get(s.id) ?? s),
            };
            page.store.set(page.state);
          }
          this.queue.shift();
          if (job.kind === 'edit') {
            const entry = { ...job.change, after: saved };
            const previous = this.undoStack.at(-1);
            const sameGesture =
              previous &&
              !previous.before.length &&
              !entry.before.length &&
              previous.page === entry.page &&
              previous.after[0]?.rootId === entry.after[0]?.rootId;
            if (sameGesture) {
              previous.after.push(...saved);
              this.historyPoints += saved.reduce((n, s) => n + s.points.length, 0);
            } else {
              this.undoStack.push(entry);
              this.historyPoints += this.points(entry);
            }
            while (this.undoStack.length > 80 || this.historyPoints > 200_000) {
              const old = this.undoStack.shift()!;
              this.historyPoints -= this.points(old);
            }
          } else if (job.kind === 'undo') {
            const old = this.undoStack.pop()!;
            this.historyPoints -= this.points(old);
            this.redoStack.push(old);
          } else {
            const old = this.redoStack.pop()!;
            this.undoStack.push(old);
            this.historyPoints += this.points(old);
          }
        } catch (e) {
          this.failure = true;
          this.onError(e);
        }
        this.publish();
      }
      this.evict();
    })().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private points(c: InkChange) {
    return [...c.before, ...c.after].reduce((sum, s) => sum + s.points.length, 0);
  }
  async flush(): Promise<boolean> {
    await this.drain();
    return !this.queue.length;
  }
  async retry() {
    this.failure = false;
    this.publish();
    await Promise.all(
      [...this.pages].filter(([, p]) => p.users && !p.state.loaded).map(([n]) => this.load(n)),
    );
    await this.drain();
  }
  private async history(direction: 'undo' | 'redo') {
    const stack = direction === 'undo' ? this.undoStack : this.redoStack;
    if (this.failure || this.historyBusy || this.queue.length || !stack.length) return;
    const entry = stack.at(-1)!;
    this.resetLasso();
    this.historyBusy = true;
    this.historyPage = entry.page;
    this.publish();
    try {
      await this.load(entry.page);
      if (!this.page(entry.page).state.loaded) return;
      this.enqueue({
        change:
          direction === 'undo'
            ? {
                documentId: this.documentId,
                page: entry.page,
                before: entry.after,
                after: entry.before,
              }
            : entry,
        kind: direction,
        entry,
      });
      await this.flush();
    } finally {
      this.historyBusy = false;
      this.historyPage = undefined;
      this.publish();
      this.evict();
    }
  }
  get isPlacingInk() {
    return get(this.placingInk);
  }
  resetLasso() {
    this.selection.set(null);
    this.placingInk.set(false);
  }
  private selectedStrokes() {
    const selection = get(this.selection);
    const page = selection && this.pages.get(selection.page);
    if (!selection || !page?.state.loaded) return [];
    return page.state.strokes.filter((stroke) => selection.roots.has(stroke.rootId));
  }
  copySelection() {
    const strokes = this.selectedStrokes();
    if (strokes.length) this.clipboard.set(strokes);
  }
  deleteSelection() {
    const before = this.selectedStrokes();
    if (!before.length || this.inputBlocked) return;
    this.commit({ documentId: this.documentId, page: before[0].page, before, after: [] });
    this.selection.set(null);
  }
  pasteSelection(page: number, at: InkPoint, pageWidth: number, pageHeight: number) {
    const copied = get(this.clipboard);
    if (!copied.length || this.inputBlocked) return;
    const current = this.page(page).state.strokes;
    if (!fitsInkPage(current, copied))
      throw new Error('The pasted handwriting exceeds the page capacity.');
    const start = Math.max(Date.now(), (current.at(-1)?.createdAt ?? 0) + 1);
    const after = pasteInk(
      copied,
      { documentId: this.documentId, page, pageWidth, pageHeight },
      at,
      start,
    );
    this.commit({ documentId: this.documentId, page, before: [], after });
    this.resetLasso();
  }
  async refreshPage(n: number) {
    const page = this.page(n);
    await page.loading;
    page.state = { ...page.state, loaded: false };
    page.store.set(page.state);
    await this.load(n);
  }
  async clearPage(page: number) {
    await this.load(page);
    const before = this.page(page).state.strokes;
    this.commit({ documentId: this.documentId, page, before, after: [] });
    return this.flush();
  }
  async undo() {
    await this.history('undo');
  }
  async redo() {
    await this.history('redo');
  }
  stats() {
    return {
      cachedPages: this.pages.size,
      historyPoints: this.historyPoints,
      pending: this.queue.length,
    };
  }
}
