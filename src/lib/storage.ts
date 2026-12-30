import { validStroke, inkOrder, type Stroke } from './ink';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  defaultProgress,
  type Annotation,
  type DocumentMeta,
  type Progress,
  type BoardPin,
} from './types';
import { validateAnnotations } from './core';

interface Schema extends DBSchema {
  documents: { key: string; value: DocumentMeta };
  files: { key: string; value: Blob };
  annotations: { key: string; value: Annotation; indexes: { 'by-document': string } };
  ink: {
    key: [string, number, string];
    value: Stroke;
    indexes: { 'by-document': string; 'by-page': [string, number]; 'by-id': string };
  };
  settings: { key: string; value: unknown };
}

export function migrateDatabase(db: IDBPDatabase<Schema>, oldVersion: number) {
  if (oldVersion < 1) {
    db.createObjectStore('documents', { keyPath: 'id' });
    db.createObjectStore('files');
    db.createObjectStore('annotations', { keyPath: 'id' }).createIndex('by-document', 'documentId');
    db.createObjectStore('settings');
  }
  if (oldVersion < 2) {
    const ink = db.createObjectStore('ink', { keyPath: ['documentId', 'page', 'id'] });
    ink.createIndex('by-document', 'documentId');
    ink.createIndex('by-id', 'id', { unique: true });
    ink.createIndex('by-page', ['documentId', 'page']);
  }
}

// Synchronous request errors do not necessarily abort an IDB transaction.
// Explicitly abort and consume tx.done for every failed multi-step mutation.
async function abort(
  tx: { abort(): void; done: Promise<unknown> },
  error: unknown,
): Promise<never> {
  try {
    tx.abort();
  } catch {
    /* The transaction may already have aborted. */
  }
  await tx.done.catch(() => {});
  throw error;
}

let connection: Promise<IDBPDatabase<Schema>> | undefined;
export function database() {
  return (connection ??= openDB<Schema>('lwpdfreader', 2, {
    upgrade: migrateDatabase,
    blocking() {
      void connection?.then((db) => db.close());
      connection = undefined;
    },
  }).catch((e) => {
    connection = undefined;
    throw e;
  }));
}
export const listDocuments = async () =>
  (await (await database()).getAll('documents')).sort((a, b) => b.lastOpened - a.lastOpened);
export const getFile = async (id: string) => (await database()).get('files', id);
export const getAnnotations = async (id: string) =>
  validateAnnotations(await (await database()).getAllFromIndex('annotations', 'by-document', id));

export async function importDocument(meta: DocumentMeta, file: Blob) {
  const db = await database();
  const tx = db.transaction(['documents', 'files'], 'readwrite');
  try {
    const existing = await tx.objectStore('documents').get(meta.id);
    if (existing && existing.pageCount !== meta.pageCount)
      throw new Error('Backup page count does not match this original PDF.');
    const saved = existing ? { ...existing, available: true, lastOpened: Date.now() } : meta;
    await tx.objectStore('documents').put(saved);
    await tx.objectStore('files').put(file, meta.id);
    await tx.done;
    return saved;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function saveAnnotation(item: Annotation) {
  const [valid] = validateAnnotations([item]);
  const db = await database();
  const tx = db.transaction(['documents', 'annotations'], 'readwrite');
  try {
    const doc = await tx.objectStore('documents').get(valid.documentId);
    if (!doc || valid.page > doc.pageCount)
      throw new Error('Annotation does not belong to a valid page.');
    const existing = await tx.objectStore('annotations').get(valid.id);
    if (existing && existing.documentId !== valid.documentId)
      throw new Error('Annotation identity conflict.');
    await tx.objectStore('annotations').put(valid);
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function deleteAnnotation(id: string) {
  const db = await database();
  const tx = db.transaction('annotations', 'readwrite');
  try {
    await tx.store.delete(id);
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function saveProgress(id: string, progress: Progress) {
  const db = await database();
  const tx = db.transaction(['documents', 'settings'], 'readwrite');
  try {
    const doc = await tx.objectStore('documents').get(id);
    if (!doc)
      throw new Error('This document was removed. Its reading position could not be saved.');
    await tx.objectStore('documents').put({ ...doc, progress, lastOpened: Date.now() });
    await tx.objectStore('settings').put(id, 'lastDocument');
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function removeDocument(id: string) {
  const db = await database();
  const tx = db.transaction(['documents', 'files', 'annotations', 'settings', 'ink'], 'readwrite');
  try {
    // Detach only this book's pins. Keep the drawing accessible after removal.
    const docs = tx.objectStore('documents');
    for (const d of await docs.getAll()) {
      if (!d.board?.anchors.some((a) => a.documentId === id)) continue;
      d.board.anchors = d.board.anchors.filter((a) => a.documentId !== id);
      await docs.put(d);
    }
    await docs.delete(id);
    await tx.objectStore('files').delete(id);
    await tx.objectStore('ink').delete(IDBKeyRange.bound([id], [id, []]));
    for (const key of await tx.objectStore('annotations').index('by-document').getAllKeys(id))
      await tx.objectStore('annotations').delete(key);
    if ((await tx.objectStore('settings').get('lastDocument')) === id)
      await tx.objectStore('settings').delete('lastDocument');
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function setSetting(key: string, value: unknown) {
  const db = await database();
  const tx = db.transaction('settings', 'readwrite');
  try {
    await tx.store.put(value, key);
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}
export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await database()).get('settings', key) as Promise<T | undefined>;
}

export async function pageInk(id: string, page: number) {
  const strokes = await (await database()).getAllFromIndex('ink', 'by-page', [id, page]);
  return strokes.sort(inkOrder);
}
export async function writeInk(strokes: Stroke[], add: boolean) {
  if (!strokes.length) return;
  const { documentId, page } = strokes[0];
  if (strokes.some((s) => !validStroke(s) || s.page !== page || s.documentId !== documentId))
    throw new Error('Invalid ink stroke.');
  const tx = (await database()).transaction(['documents', 'ink'], 'readwrite');
  try {
    const doc = await tx.objectStore('documents').get(documentId);
    if (!doc || page > doc.pageCount) throw new Error('Invalid drawing page.');
    const store = tx.objectStore('ink');
    await Promise.all(
      strokes.map((s) => (add ? store.put(s) : store.delete([documentId, page, s.id]))),
    );
    await tx.done;
  } catch (e) {
    return abort(tx, e);
  }
}

export async function pinBoard(
  documentId: string,
  page: number,
  x: number,
  y: number,
): Promise<BoardPin> {
  const tx = (await database()).transaction('documents', 'readwrite');
  try {
    const parent = await tx.store.get(documentId);
    if (
      !parent ||
      parent.board ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > parent.pageCount ||
      ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
      throw new Error('Invalid whiteboard location.');
    const now = Date.now();
    const anchor = { documentId, page, x, y, id: crypto.randomUUID() };
    const title = 'Whiteboard · ' + page;
    const target: DocumentMeta = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
        n.toString(16).padStart(2, '0'),
      ).join(''),
      name: title,
      addedAt: now,
      lastOpened: now,
      available: false,
      size: 0,
      pageCount: 1,
      progress: defaultProgress(),
      board: { title, paper: 'Blank', anchors: [anchor] },
    };
    await tx.store.add(target);
    await tx.done;
    return { ...anchor, target };
  } catch (e) {
    return abort(tx, e);
  }
}
