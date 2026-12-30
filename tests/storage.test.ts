import type { Stroke } from '../src/lib/ink';
import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import init from '../src/wasm/lwpdf_core';
import {
  database,
  writeInk,
  pageInk,
  importDocument,
  getAnnotations,
  saveAnnotation,
  deleteAnnotation,
  saveProgress,
  listDocuments,
  removeDocument,
  migrateDatabase,
  getFile,
} from '../src/lib/storage';
import { validateBackup, exportBackup, importBackup } from '../src/lib/backup';
import { newAnnotation, defaultProgress, errorMessage, type DocumentMeta } from '../src/lib/types';
import { ProgressWriter } from '../src/lib/progress';
const id = 'a'.repeat(64),
  id2 = 'b'.repeat(64);
const meta = (key = id): DocumentMeta => ({
  id: key,
  name: 'Study.pdf',
  size: 5,
  pageCount: 1500,
  addedAt: 1,
  lastOpened: 1,
  available: true,
  progress: defaultProgress(),
});
beforeAll(async () => {
  await init({ module_or_path: await readFile('src/wasm/lwpdf_core_bg.wasm') });
});
beforeEach(async () => {
  const db = await database();
  for (const s of ['documents', 'files', 'annotations', 'ink', 'settings'] as const)
    await db.clear(s);
});
describe('transactional local library', () => {
  it('imports binary separately and deduplicates without losing progress', async () => {
    await importDocument(meta(), new Blob(['first']));
    await saveProgress(id, { ...defaultProgress(), page: 1000, offset: 0.3 });
    await importDocument(meta(), new Blob(['same file']));
    expect(await listDocuments()).toHaveLength(1);
    expect((await listDocuments())[0].progress.page).toBe(1000);
    expect(await (await getFile(id))!.text()).toBe('same file');
  });
  it('persists, edits and deletes annotations', async () => {
    await importDocument(meta(), new Blob());
    const a = newAnnotation(id, 1000, 'note', { note: 'remember' });
    await saveAnnotation(a);
    expect((await getAnnotations(id))[0].note).toBe('remember');
    await saveAnnotation({ ...a, note: 'revised' });
    expect((await getAnnotations(id))[0].note).toBe('revised');
    await deleteAnnotation(a.id);
    expect(await getAnnotations(id)).toEqual([]);
  });
  it('rejects invalid geometry and orphan pages without writes', async () => {
    await importDocument(meta(), new Blob());
    await expect(saveAnnotation(newAnnotation(id, 1501, 'note'))).rejects.toThrow();
    await expect(
      saveAnnotation(
        newAnnotation(id, 1, 'highlight', { rects: [{ x: 0.9, y: 0, w: 0.2, h: 0.1 }] }),
      ),
    ).rejects.toThrow();
    expect(await getAnnotations(id)).toEqual([]);
  });
  it('rolls back metadata if saving the binary fails synchronously', async () => {
    const original = IDBObjectStore.prototype.put;
    const mock = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === 'files') throw new DOMException('full', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    });
    await expect(importDocument(meta(), new Blob(['pdf']))).rejects.toThrow();
    mock.mockRestore();
    expect(await listDocuments()).toEqual([]);
  });
  it('atomically removes documents and associated data', async () => {
    await importDocument(meta(), new Blob());
    await saveAnnotation(newAnnotation(id, 1, 'bookmark'));
    await removeDocument(id);
    expect(await listDocuments()).toEqual([]);
    expect(await getFile(id)).toBeUndefined();
    expect(await getAnnotations(id)).toEqual([]);
  });
  it('migration is idempotent for existing schema versions', async () => {
    const db = await database();
    migrateDatabase(db, 2);
    expect([...db.objectStoreNames]).toEqual([
      'annotations',
      'documents',
      'files',
      'ink',
      'settings',
    ]);
  });
  it('never moves an existing annotation to another document', async () => {
    await importDocument(meta(), new Blob());
    await importDocument(meta(id2), new Blob());
    const a = newAnnotation(id, 1, 'note');
    await saveAnnotation(a);
    await expect(saveAnnotation({ ...a, documentId: id2 })).rejects.toThrow('identity');
    expect(await getAnnotations(id)).toHaveLength(1);
  });
});
describe('portable backups', () => {
  it('round trips annotations and progress; missing PDFs can be reattached', async () => {
    await importDocument(meta(), new Blob(['pdf']));
    await saveProgress(id, { ...defaultProgress(), page: 1200 });
    await saveAnnotation(
      newAnnotation(id, 12, 'highlight', {
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }],
        text: 'Cells',
      }),
    );
    const b = await exportBackup();
    await removeDocument(id);
    await importBackup(JSON.parse(JSON.stringify(b)));
    expect((await listDocuments())[0].available).toBe(false);
    expect((await getAnnotations(id))[0].text).toBe('Cells');
    await importDocument(meta(), new Blob(['pdf']));
    expect((await listDocuments())[0].progress.page).toBe(1200);
    expect((await listDocuments())[0].available).toBe(true);
  });
  it('rejects unsupported versions, malformed progress and bad references', async () => {
    await importDocument(meta(), new Blob());
    const b = await exportBackup();
    for (const bad of [
      { ...b, version: 2 },
      { ...b, documents: [{ ...meta(), progress: { ...defaultProgress(), page: 0 } }] },
      { ...b, annotations: [newAnnotation(id2, 1, 'note')] },
    ])
      expect(() => validateBackup(bad)).toThrow();
  });
  it('a rejected import leaves existing data untouched', async () => {
    await importDocument(meta(), new Blob());
    const a = newAnnotation(id, 1, 'note', { note: 'keep' });
    await saveAnnotation(a);
    const b = await exportBackup();
    await expect(importBackup({ ...b, annotations: [{ ...a, version: 9 }] })).rejects.toThrow();
    expect((await getAnnotations(id))[0].note).toBe('keep');
  });
  it('rolls back all writes after a transactional conflict', async () => {
    await importDocument(meta(), new Blob());
    await importDocument(meta(id2), new Blob());
    const a = newAnnotation(id, 1, 'note');
    await saveAnnotation(a);
    const b = await exportBackup();
    b.documents[0].progress.page = 100;
    b.documents[0].lastOpened = 999;
    b.annotations = [{ ...a, documentId: id2 }];
    await expect(importBackup(b)).rejects.toThrow('identity');
    expect((await listDocuments()).find((d) => d.id === id)!.progress.page).toBe(1);
  });
  it('merges by updated timestamp and scopes document exports', async () => {
    await importDocument(meta(), new Blob());
    await importDocument(meta(id2), new Blob());
    const a = newAnnotation(id, 1, 'note', { note: 'new' });
    await saveAnnotation(a);
    const b = await exportBackup(id);
    expect(b.documents).toHaveLength(1);
    b.annotations[0].note = 'old';
    b.annotations[0].updatedAt = a.createdAt;
    await importBackup(b);
    expect((await getAnnotations(id))[0].note).toBe('new');
  });
});
describe('progress reliability', () => {
  it('coalesces while preserving the newest location', async () => {
    vi.useFakeTimers();
    const write = vi.fn().mockResolvedValue(undefined);
    const writer = new ProgressWriter(write, vi.fn());
    for (let page = 1; page < 50; page++) writer.schedule({ ...defaultProgress(), page });
    await vi.advanceTimersByTimeAsync(600);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0].page).toBe(49);
    vi.useRealTimers();
  });
  it('reports failures and can retry pending progress', async () => {
    const error = vi.fn(),
      write = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined);
    const writer = new ProgressWriter(write, error);
    writer.schedule(defaultProgress());
    await writer.flush();
    expect(error).toHaveBeenCalledOnce();
    await writer.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('never retries a failed old position after a newer queued write', async () => {
    let reject!: (e: unknown) => void;
    const first = new Promise<void>((_, r) => (reject = r));
    const write = vi.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
    const writer = new ProgressWriter(write, vi.fn());
    writer.schedule({ ...defaultProgress(), page: 2 });
    const a = writer.flush();
    await Promise.resolve();
    writer.schedule({ ...defaultProgress(), page: 3 });
    const b = writer.flush();
    reject(new Error('disk'));
    await a;
    await b;
    await writer.flush();
    expect(write.mock.calls.map((c) => c[0].page)).toEqual([2, 3]);
  });
  it('explains quota failures', () => {
    expect(errorMessage(new DOMException('quota', 'QuotaExceededError'))).toContain(
      'Storage is full',
    );
  });
});

describe('page-scoped ink storage', () => {
  const stroke = (page = 1, documentId = id): Stroke => ({
    id: crypto.randomUUID(),
    documentId,
    page,
    createdAt: 1,
    brush: 'pen',
    color: '#2056d7',
    width: 3,
    points: [0, 65535, 3200, 4411],
  });
  it('persists only the requested page and deletes ink with its document', async () => {
    await importDocument(meta(), new Blob());
    await importDocument(meta(id2), new Blob());
    const a = stroke(),
      b = stroke(2),
      c = stroke(1, id2);
    await writeInk([a], true);
    await writeInk([b], true);
    await writeInk([c], true);
    expect(await pageInk(id, 1)).toEqual([a]);
    await writeInk([b], false);
    expect(await pageInk(id, 2)).toEqual([]);
    const backup = await exportBackup(id);
    expect(backup.version).toBe(2);
    expect(backup.ink).toEqual([a]);
    await expect(
      importBackup({
        ...backup,
        annotations: [newAnnotation(id, 1, 'bookmark')],
        ink: [{ ...a, page: 2 }],
      }),
    ).rejects.toThrow('identity');
    expect(await getAnnotations(id)).toEqual([]);
    expect(await pageInk(id, 2)).toEqual([]);
    await removeDocument(id);
    expect(await pageInk(id, 1)).toEqual([]);
    expect(await pageInk(id2, 1)).toEqual([c]);
    await importBackup(backup);
    await importBackup(backup);
    expect(await pageInk(id, 1)).toEqual([a]);
  });
  it('rejects orphan strokes, untrusted brush data and malformed points before restoring', async () => {
    const a = stroke();
    const backup = {
      format: 'LWPDFReader',
      version: 2,
      exportedAt: 1,
      documents: [meta()],
      annotations: [],
      ink: [a],
    };
    for (const changes of [
      { page: 1501 },
      { documentId: id2 },
      { points: [] },
      { points: [1, 2, 3] },
      { points: [0, 65536] },
      { points: [NaN, 0] },
      { color: 'url(external)' },
      { width: -1 },
      { brush: 'other' },
    ]) {
      await expect(importBackup({ ...backup, ink: [{ ...a, ...changes }] })).rejects.toThrow();
    }
    await expect(importBackup({ ...backup, ink: [a, a] })).rejects.toThrow();
    await expect(importBackup({ ...backup, version: 1 })).rejects.toThrow();
    await expect(writeInk([a], true)).rejects.toThrow();
    expect(await listDocuments()).toEqual([]);
  });
});

it('upgrades an existing v1 library without rewriting the original or notes', async () => {
  const { openDB, deleteDB } = await import('idb');
  const name = 'lwpdf-migration-test';
  const v1 = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('documents', { keyPath: 'id' });
      db.createObjectStore('files');
      db.createObjectStore('annotations', { keyPath: 'id' }).createIndex(
        'by-document',
        'documentId',
      );
      db.createObjectStore('settings');
    },
  });
  await v1.put('documents', meta());
  await v1.put('files', new Blob(['original']), id);
  const note = newAnnotation(id, 1, 'note', { note: 'preserve' });
  await v1.put('annotations', note);
  v1.close();
  const v2 = await openDB(name, 2, { upgrade: migrateDatabase });
  expect(await v2.get('annotations', note.id)).toEqual(note);
  expect(await (await v2.get('files', id))!.text()).toBe('original');
  expect(await v2.getAllFromIndex('ink', 'by-page', [id, 1])).toEqual([]);
  v2.close();
  await deleteDB(name);
});

it('explains the WebKit temporary profile storage error without claiming a successful import', () => {
  expect(
    errorMessage(
      new DOMException(
        'Error preparing Blob/File data to be stored in object store',
        'UnknownError',
      ),
    ),
  ).toContain('regular window');
});

describe('study workspace backups', () => {
  const board = crypto.randomUUID();
  const stroke = {
    version: 1,
    id: crypto.randomUUID(),
    documentId: id,
    page: 13,
    kind: 'marker',
    color: '#f5d742',
    opacity: 0.28,
    width: 0.02,
    pageWidth: 800,
    pageHeight: 600,
    createdAt: 1,
    points: [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ],
  };
  const legacy = {
    format: 'LWPDFReader',
    version: 2,
    exportedAt: 2,
    documents: [meta()],
    annotations: [],
    inkDeleted: [],
    strokes: [stroke],
  };
  const pen = {
    ...stroke,
    id: crypto.randomUUID(),
    page: 1,
    documentId: 'whiteboard:' + board,
    pageWidth: 32768,
    pageHeight: 32768,
    kind: 'pen',
    width: 0.0001,
  };
  const v3 = {
    ...legacy,
    version: 3,
    strokes: [stroke, pen],
    whiteboards: [
      { id: board, title: 'Algebra', updatedAt: 2, deleted: false, background: 'grid' },
      {
        id: crypto.randomUUID(),
        title: 'Deleted',
        updatedAt: 1,
        deleted: true,
        background: 'blank',
      },
    ],
    boardAnchors: [
      {
        id: crypto.randomUUID(),
        documentId: id,
        page: 13,
        boardId: board,
        x: 0.4,
        y: 0.6,
        deleted: false,
      },
    ],
  };
  it('preserves v2 page coordinates, color, opacity and normalized width', async () => {
    await importBackup(legacy);
    const [item] = await pageInk(id, 13);
    expect(item.points).toEqual([0, 65535, 65535, 0]);
    expect(item.importedStyle).toEqual({ color: stroke.color, opacity: 0.28, width: 15 });
  });
  it('rebuilds live boards and page references once across repeated imports', async () => {
    await importBackup(v3);
    await importBackup(v3);
    const saved = await exportBackup();
    expect(saved.documents).toHaveLength(2);
    expect(saved.ink).toHaveLength(2);
    const book = saved.documents.find((d) => d.board)!;
    expect(book.board?.paper).toBe('Grid');
    expect((await pageInk(book.id, 1))[0].id).toBe(pen.id);
    expect(saved.annotations).toHaveLength(0);
    const { boardId, ...pin } = v3.boardAnchors[0];
    expect(book.board?.anchors).toEqual([{ id: pin.id, documentId: id, page: 13, x: 0.4, y: 0.6 }]);
    const scoped = await exportBackup(id);
    expect(scoped.documents).toHaveLength(2);
    expect(scoped.ink).toHaveLength(2);
    expect((await exportBackup(id, false)).ink).toHaveLength(1);
    await removeDocument(id);
    expect((await exportBackup()).documents[0].board?.anchors).toEqual([]);
    await importBackup(scoped);
    expect((await exportBackup()).documents.find((d) => d.board)?.board?.anchors).toHaveLength(1);
  });
  it('rejects missing boards, conflicting deletions and unsafe styles atomically', async () => {
    for (const bad of [
      { ...v3, whiteboards: [] },
      { ...legacy, inkDeleted: [{ ...stroke, deletedAt: 1 }] },
      { ...legacy, strokes: [{ ...stroke, color: 'url(bad)' }] },
      { ...legacy, strokes: [{ ...stroke, points: [{ x: 2, y: 0 }] }] },
    ])
      await expect(importBackup(bad)).rejects.toThrow();
    expect(await listDocuments()).toHaveLength(0);
  });
});
