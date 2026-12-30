import { MAX_POINTS, UNIT, palettes, widths, type Brush, type Stroke } from './ink';
import { defaultProgress, newAnnotation, type Backup, type Notebook } from './types';
import { notebookPdf } from './notebook';

interface OldStroke {
  version: number;
  id: string;
  documentId: string;
  page: number;
  kind: Brush;
  width: number;
  opacity: number;
  color: string;
  createdAt: number;
  pageWidth: number;
  pageHeight: number;
  points: { x: number; y: number }[];
}
interface Board {
  id: string;
  title: string;
  updatedAt: number;
  background: 'blank' | 'grid' | 'dotted';
  deleted: boolean;
}
interface Anchor {
  id: string;
  boardId: string;
  documentId: string;
  page: number;
  x: number;
  y: number;
  deleted: boolean;
}
interface Legacy {
  format: string;
  version: number;
  exportedAt: number;
  documents: Backup['documents'];
  annotations: Backup['annotations'];
  strokes: OldStroke[];
  inkDeleted: { id: string; documentId: string; page: number; deletedAt: number }[];
  whiteboards?: Board[];
  boardAnchors?: Anchor[];
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid drawing or whiteboard backup. No changes were made.');
}
const uuid = (s: string) => typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s);
const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
const time = (n: number) => Number.isSafeInteger(n) && n >= 0;

// Preserve the original aspect ratio and leave space around the occupied part of a board.
function frame(strokes: OldStroke[]) {
  let left = 1,
    right = 0,
    top = 0,
    bottom = 1;
  for (const s of strokes)
    for (const p of s.points) {
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      bottom = Math.min(bottom, p.y);
      top = Math.max(top, p.y);
    }
  const ratio = 596 / 842;
  const scale = 0.9 / Math.max(right - left, (top - bottom) * ratio, 1 / 64);
  return { scale, x: (left + right) / 2, y: (top + bottom) / 2, ratio };
}

function convert(s: OldStroke, documentId: string, view?: ReturnType<typeof frame>): Stroke {
  const points: number[] = [];
  for (const p of s.points) {
    const x = view ? 0.5 + (p.x - view.x) * view.scale : p.x;
    const y = view ? 0.5 + (p.y - view.y) * view.scale * view.ratio : p.y;
    points.push(Math.round(UNIT * x), Math.round(UNIT * y));
  }
  const width = 1000 * s.width * Math.min(1, s.pageHeight / s.pageWidth) * (view?.scale ?? 1);
  // Older v2 readers can still display the nearest palette and nib presets.
  const nearest = <T>(items: T[], distance: (item: T) => number) =>
    items.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
  const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const color = nearest(Object.values<string>(palettes[s.kind]), (c) =>
    [1, 3, 5].reduce((d, i) => d + (channel(c, i) - channel(s.color, i)) ** 2, 0),
  );
  return {
    id: s.id,
    documentId,
    page: s.page,
    createdAt: s.createdAt,
    brush: s.kind,
    points,
    color,
    width: nearest(widths[s.kind], (v) => Math.abs(v - width)),
    importedStyle: { width, color: s.color, opacity: s.opacity },
  };
}

// The study workspace used "strokes" in v2 and added whiteboards in v3.
// Complete conversion before opening a transaction so a bad record cannot partially restore.
export async function convertLegacy(raw: unknown): Promise<Backup> {
  const b = raw as Legacy;
  check(
    b?.format === 'LWPDFReader' &&
      (b.version === 2 || b.version === 3) &&
      !('ink' in b) &&
      Array.isArray(b.strokes) &&
      Array.isArray(b.inkDeleted) &&
      Array.isArray(b.annotations) &&
      Array.isArray(b.documents),
  );
  const boards = b.version === 3 ? b.whiteboards : [];
  const links = b.version === 3 ? b.boardAnchors : [];
  check(
    Array.isArray(boards) &&
      boards.length <= 10000 &&
      Array.isArray(links) &&
      links.length <= 100000,
  );
  const documents = b.documents.slice(),
    annotations = b.annotations.slice(),
    ink: Stroke[] = [];
  const pages = new Map(documents.map((d) => [d.id, d.pageCount]));
  const groups = new Map<string, OldStroke[]>(),
    anchors = new Map<string, Anchor[]>();
  const seen = new Set<string>();
  for (const w of boards) {
    check(
      w &&
        uuid(w.id) &&
        !seen.has(w.id) &&
        typeof w.deleted === 'boolean' &&
        time(w.updatedAt) &&
        typeof w.title === 'string' &&
        w.title.trim() &&
        w.title.length <= 120 &&
        ['blank', 'grid', 'dotted'].includes(w.background),
    );
    seen.add(w.id);
    if (w.deleted) continue;
    const key = 'whiteboard:' + w.id;
    groups.set(key, []);
    pages.set(key, 1);
    anchors.set(w.id, []);
  }
  const validPage = (id: string, n: number) =>
    Number.isInteger(n) && n > 0 && n <= (pages.get(id) ?? 0);
  const linkIds = new Set<string>();
  for (const a of links) {
    check(a && uuid(a.id) && !linkIds.has(a.id) && typeof a.deleted === 'boolean');
    linkIds.add(a.id);
    if (a.deleted) continue;
    const list = anchors.get(a.boardId);
    check(list && validPage(a.documentId, a.page) && unit(a.x) && unit(a.y));
    list.push(a);
  }
  const ids = new Set<string>();
  for (const d of b.inkDeleted) {
    check(
      d && uuid(d.id) && !ids.has(d.id) && validPage(d.documentId, d.page) && time(d.deletedAt),
    );
    ids.add(d.id);
  }
  for (const s of b.strokes) {
    check(
      s &&
        s.version === 1 &&
        uuid(s.id) &&
        !ids.has(s.id) &&
        validPage(s.documentId, s.page) &&
        (s.kind === 'pen' || s.kind === 'marker') &&
        time(s.createdAt) &&
        unit(s.opacity) &&
        unit(s.width) &&
        s.width > 0 &&
        Number.isFinite(s.pageWidth) &&
        s.pageWidth > 0 &&
        Number.isFinite(s.pageHeight) &&
        s.pageHeight > 0 &&
        typeof s.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(s.color) &&
        Array.isArray(s.points) &&
        s.points.length > 0 &&
        s.points.length <= MAX_POINTS &&
        s.points.every((p) => p && unit(p.x) && unit(p.y)),
    );
    ids.add(s.id);
    const group = groups.get(s.documentId);
    if (group) {
      check(s.pageWidth === 32768 && s.pageHeight === 32768);
      group.push(s);
    } else ink.push(convert(s, s.documentId));
    if (ids.size % 256 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const paper = { blank: 'Blank', grid: 'Grid', dotted: 'Dotted' } as const;
  for (const w of boards) {
    if (w.deleted) continue;
    const strokes = groups.get('whiteboard:' + w.id)!;
    const notebook: Notebook = { version: 1, seed: w.id, paper: paper[w.background] };
    const bytes = await notebookPdf(notebook, 1);
    const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    const id = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
    const list = anchors.get(w.id)!;
    const name = w.title + (list.length ? ' · p. ' + list[0].page : '') + ' · ' + w.id.slice(0, 6);
    documents.push({
      id,
      name: name + '.pdf',
      size: bytes.length,
      notebook,
      pageCount: 1,
      addedAt: w.updatedAt,
      lastOpened: w.updatedAt,
      available: false,
      progress: { ...defaultProgress(), fit: 'page' },
    });
    for (const a of list) {
      annotations.push({
        ...newAnnotation(a.documentId, a.page, 'note', { note: 'Whiteboard → ' + name }),
        id: 'board-link-' + a.id,
        createdAt: w.updatedAt,
        updatedAt: w.updatedAt,
      });
    }
    const view = frame(strokes);
    for (const s of strokes) ink.push(convert(s, id, view));
  }
  return {
    format: 'LWPDFReader',
    version: 2,
    exportedAt: b.exportedAt,
    documents,
    annotations,
    ink,
  };
}
