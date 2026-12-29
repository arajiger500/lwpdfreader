import { SvelteMap } from 'svelte/reactivity';
import { inkOrder, type Stroke, type Tool } from './ink';
import { pageInk, writeInk } from './storage';

interface Edit {
  strokes: Stroke[];
  add: boolean;
}
function apply(items: Stroke[], edit: Edit) {
  const first = edit.strokes[0];
  if (
    edit.add &&
    edit.strokes.length === 1 &&
    (!items.length || inkOrder(items[items.length - 1], first) < 0)
  )
    return [...items, first];
  const ids = new Set(edit.strokes.map((s) => s.id));
  const rest = items.filter((s) => !ids.has(s.id));
  return edit.add ? rest.concat(edit.strokes).sort(inkOrder) : rest;
}

// One session per open document. Only mounted pages and the last 80 edits retain ink.
export class InkSession {
  tool = $state<Tool>('hand');
  ignoreTouch = $state(false);
  straight = $state(false);
  pen = $state({ color: '#2056d7', size: 1 });
  marker = $state({ color: '#ffdf21', size: 1 });
  readonly pages = new SvelteMap<number, Stroke[]>();
  private loading = new Map<number, Edit[]>();
  private undoStack: Edit[] = [];
  private redoStack: Edit[] = [];
  private pending: Edit[] = [];
  private writing?: Promise<void>;
  canUndo = $state(false);
  canRedo = $state(false);
  saving = $state(false);
  failed = $state(false);
  constructor(
    readonly documentId: string,
    private onError: (e: unknown) => void,
    readonly notebook = false,
  ) {
    if (notebook) this.tool = 'pen';
  }

  mount(page: number) {
    // Replay edits made during the read, including writes not yet committed.
    const changes = this.pending.filter((e) => e.strokes[0].page === page);
    this.loading.set(page, changes);
    void pageInk(this.documentId, page)
      .then((items) => {
        if (this.loading.get(page) !== changes) return;
        this.loading.delete(page);
        this.pages.set(page, changes.reduce(apply, items));
      })
      .catch(this.onError);
    return () => {
      this.loading.delete(page);
      this.pages.delete(page);
    };
  }
  commit(strokes: Stroke[], add: boolean) {
    if (!strokes.length) return;
    const edit = { strokes, add };
    this.undoStack.push(edit);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
    this.enqueue(edit);
  }
  history(redo: boolean) {
    const edit = (redo ? this.redoStack : this.undoStack).pop();
    if (!edit) return;
    (redo ? this.undoStack : this.redoStack).push(edit);
    this.enqueue(redo ? edit : { ...edit, add: !edit.add });
    return edit.strokes[0].page;
  }
  private enqueue(edit: Edit) {
    this.canUndo = !!this.undoStack.length;
    this.canRedo = !!this.redoStack.length;
    const page = edit.strokes[0].page;
    this.loading.get(page)?.push(edit);
    const items = this.pages.get(page);
    if (items) this.pages.set(page, apply(items, edit));
    this.pending.push(edit);
    void this.flush();
  }
  async flush() {
    if (!this.writing && this.pending.length) this.writing = this.drain();
    await this.writing;
    return !this.pending.length;
  }
  private async drain() {
    this.saving = true;
    try {
      while (this.pending.length) {
        const edit = this.pending[0];
        await writeInk(edit.strokes, edit.add);
        this.pending.shift();
      }
      this.failed = false;
    } catch (e) {
      this.failed = true;
      this.onError(e);
    } finally {
      this.saving = false;
      this.writing = undefined;
    }
  }
}
