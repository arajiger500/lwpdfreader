export type Color = 'yellow' | 'green' | 'blue' | 'pink';
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Annotation {
  version: 1;
  id: string;
  documentId: string;
  page: number;
  kind: 'highlight' | 'note' | 'bookmark';
  color: Color;
  rects: Rect[];
  text: string;
  note: string;
  createdAt: number;
  updatedAt: number;
}
export interface Progress {
  page: number;
  offset: number;
  zoom: number;
  fit: 'width' | 'page' | 'custom';
  mode: 'continuous' | 'single';
  rotation: number;
}
export const papers = ['Blank', 'Lined', 'Grid', 'Dotted'] as const;
export interface Notebook {
  version: 1;
  paper: (typeof papers)[number];
  seed: string;
}
export interface BoardAnchor {
  id: string;
  documentId: string;
  page: number;
  x: number;
  y: number;
}
export interface Whiteboard {
  title: string;
  paper: Notebook['paper'];
  anchors: BoardAnchor[];
}
export type BoardPin = BoardAnchor & { target: DocumentMeta };
export interface DocumentMeta {
  board?: Whiteboard;
  notebook?: Notebook;
  id: string;
  name: string;
  size: number;
  pageCount: number;
  addedAt: number;
  lastOpened: number;
  progress: Progress;
  available: boolean;
}
interface BackupData {
  format: 'LWPDFReader';
  exportedAt: number;
  documents: DocumentMeta[];
  annotations: Annotation[];
}
export type Backup = BackupData &
  ({ version: 1; ink?: never } | { version: 2; ink: import('./ink').Stroke[] });
export const defaultProgress = (): Progress => ({
  page: 1,
  offset: 0,
  zoom: 1,
  fit: 'width',
  mode: 'continuous',
  rotation: 0,
});
export const colors: Color[] = ['yellow', 'green', 'blue', 'pink'];
export function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError')
    return 'Storage is full. Export your annotations, then free device storage or remove a PDF.';
  if (
    error instanceof DOMException &&
    error.name === 'UnknownError' &&
    error.message.includes('Blob/File')
  )
    return 'This browser could not store the PDF. If you are using private browsing, open a regular window and try again.';
  return error instanceof Error ? error.message : String(error);
}
export function newAnnotation(
  documentId: string,
  page: number,
  kind: Annotation['kind'],
  fields: Partial<Pick<Annotation, 'rects' | 'color' | 'text' | 'note'>> = {},
): Annotation {
  const now = Date.now();
  return {
    version: 1,
    id: crypto.randomUUID(),
    documentId,
    page,
    kind,
    color: 'yellow',
    rects: [],
    text: '',
    note: '',
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}
