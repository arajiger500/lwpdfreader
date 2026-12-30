import { validStroke } from './ink';
import { papers, type Backup, type DocumentMeta, type Progress } from './types';
import { validateAnnotations } from './core';
import { migrateBackup } from './exportPdf';
import { database } from './storage';
function fail(): never {
  throw new Error('Invalid or unsupported LWPDFReader backup. No changes were made.');
}
function validProgress(p: Progress, pages: number) {
  return (
    p &&
    Number.isInteger(p.page) &&
    p.page >= 1 &&
    p.page <= pages &&
    Number.isFinite(p.offset) &&
    p.offset >= 0 &&
    p.offset <= 1 &&
    Number.isFinite(p.zoom) &&
    p.zoom >= 0.25 &&
    p.zoom <= 4 &&
    ['width', 'page', 'custom'].includes(p.fit) &&
    ['single', 'continuous'].includes(p.mode) &&
    [0, 90, 180, 270].includes(p.rotation)
  );
}
export function validateBackup(raw: unknown): Backup {
  if (!raw || typeof raw !== 'object') fail();
  const b = raw as Backup;
  if (
    b.format !== 'LWPDFReader' ||
    (b.version !== 1 && b.version !== 2) ||
    (b.version === 1 ? b.ink !== undefined : !Array.isArray(b.ink)) ||
    !Number.isSafeInteger(b.exportedAt) ||
    !Array.isArray(b.documents) ||
    b.documents.length > 10000 ||
    !Array.isArray(b.annotations)
  )
    fail();
  const docs = new Map<string, DocumentMeta>();
  for (const d of b.documents) {
    if (
      !d ||
      typeof d.id !== 'string' ||
      !/^[a-f0-9]{64}$/.test(d.id) ||
      docs.has(d.id) ||
      typeof d.name !== 'string' ||
      d.name.length > 1024 ||
      !Number.isSafeInteger(d.size) ||
      d.size < 0 ||
      !Number.isInteger(d.pageCount) ||
      d.pageCount < 1 ||
      d.pageCount > 1e6 ||
      !Number.isSafeInteger(d.addedAt) ||
      !Number.isSafeInteger(d.lastOpened) ||
      typeof d.available !== 'boolean' ||
      (d.notebook !== undefined &&
        (b.version !== 2 ||
          !d.notebook ||
          d.notebook.version !== 1 ||
          !papers.includes(d.notebook.paper) ||
          typeof d.notebook.seed !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(d.notebook.seed) ||
          d.pageCount > 200)) ||
      !validProgress(d.progress, d.pageCount)
    )
      fail();
    docs.set(d.id, d);
  }
  const pins = new Set<string>();
  for (const d of docs.values()) {
    if (d.board === undefined) continue;
    const board = d.board;
    if (
      b.version !== 2 ||
      !board ||
      d.notebook ||
      d.pageCount !== 1 ||
      typeof board.title !== 'string' ||
      !board.title.trim() ||
      board.title.length > 120 ||
      !papers.includes(board.paper) ||
      !Array.isArray(board.anchors)
    )
      fail();
    for (const a of board.anchors) {
      const parent = docs.get(a?.documentId);
      if (
        !a ||
        typeof a.id !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(a.id) ||
        pins.has(a.id) ||
        !parent ||
        parent.board ||
        !Number.isInteger(a.page) ||
        a.page < 1 ||
        a.page > parent.pageCount ||
        ![a.x, a.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
      )
        fail();
      pins.add(a.id);
    }
  }
  const seen = new Set<string>();
  for (const s of b.ink ?? []) {
    if (
      !validStroke(s) ||
      !docs.has(s.documentId) ||
      s.page > docs.get(s.documentId)!.pageCount ||
      seen.has(s.id)
    )
      fail();
    seen.add(s.id);
  }
  const annotations = validateAnnotations(b.annotations);
  for (const a of annotations)
    if (!docs.has(a.documentId) || a.page > docs.get(a.documentId)!.pageCount) fail();
  return {
    format: 'LWPDFReader',
    ...(b.version === 2 ? { version: 2 as const, ink: b.ink } : { version: 1 as const }),
    exportedAt: b.exportedAt,
    documents: b.documents,
    annotations,
  };
}
export async function exportBackup(documentId?: string, includeBoards = true): Promise<Backup> {
  const db = await database();
  const tx = db.transaction(['documents', 'annotations', 'ink']);
  const all = await tx.objectStore('documents').getAll();
  const documents = documentId
    ? all.flatMap((d) => {
        if (d.id === documentId) return [d];
        if (!includeBoards || !d.board) return [];
        const anchors = d.board.anchors.filter((a) => a.documentId === documentId);
        return anchors.length ? [{ ...d, board: { ...d.board, anchors } }] : [];
      })
    : all;
  const annotations = documentId
    ? await tx.objectStore('annotations').index('by-document').getAll(documentId)
    : await tx.objectStore('annotations').getAll();
  const ink = documentId
    ? (
        await Promise.all(
          documents.map((d) => tx.objectStore('ink').index('by-document').getAll(d.id)),
        )
      ).flat()
    : await tx.objectStore('ink').getAll();
  await tx.done;
  return validateBackup({
    format: 'LWPDFReader',
    ...(ink.length || documents.some((d) => d.notebook || d.board)
      ? { version: 2, ink }
      : { version: 1 }),
    exportedAt: Date.now(),
    documents,
    annotations,
  });
}
export async function importBackup(raw: unknown) {
  if (raw && typeof raw === 'object' && 'strokes' in raw) {
    // Server-side tooling has no browser worker. The app shares the PDF export worker.
    raw = import.meta.env.SSR
      ? await (await import('./legacyBackup')).convertLegacy(raw)
      : await migrateBackup(raw);
  }
  const b = validateBackup(raw);
  const db = await database();
  const tx = db.transaction(['documents', 'annotations', 'ink'], 'readwrite');
  try {
    for (const d of b.documents) {
      const existing = await tx.objectStore('documents').get(d.id);
      if (existing && existing.pageCount !== d.pageCount)
        throw new Error('Backup document page count conflicts with local data.');
      if (d.board) {
        if (existing && !existing.board && !existing.notebook) fail();
        // Keep edits from the earlier notebook conversion, reusing its stable ink key.
        const anchors = new Map(existing?.board?.anchors.map((a) => [a.id, a]));
        for (const a of d.board.anchors) {
          anchors.set(a.id, a);
          const key = 'board-link-' + a.id;
          const old = await tx.objectStore('annotations').get(key);
          if (
            old &&
            old.documentId === a.documentId &&
            old.page === a.page &&
            old.kind === 'note' &&
            old.note === 'Whiteboard → ' + d.name.replace(/\.pdf$/i, '') &&
            old.updatedAt === d.addedAt
          )
            await tx.objectStore('annotations').delete(key);
        }
        await tx
          .objectStore('documents')
          .put({ ...d, board: { ...d.board, anchors: [...anchors.values()] }, available: false });
        continue;
      }
      await tx.objectStore('documents').put(
        existing
          ? {
              ...existing,
              progress: d.lastOpened > existing.lastOpened ? d.progress : existing.progress,
              lastOpened: Math.max(d.lastOpened, existing.lastOpened),
            }
          : { ...d, available: false },
      );
    }
    // Pipeline requests in bounded batches within the same atomic transaction.
    const notes = tx.objectStore('annotations');
    for (let i = 0; i < b.annotations.length; i += 256) {
      const batch = b.annotations.slice(i, i + 256);
      const existing = await Promise.all(batch.map((a) => notes.get(a.id)));
      const changes = batch.filter((a, j) => {
        const old = existing[j];
        if (old && old.documentId !== a.documentId)
          throw new Error('Backup annotation identity conflicts with another document.');
        return !old || a.updatedAt > old.updatedAt;
      });
      await Promise.all(changes.map((a) => notes.put(a)));
    }
    // Ink strokes are immutable. Re-importing the same backup is idempotent.
    const ink = tx.objectStore('ink');
    if (b.ink)
      for (let i = 0; i < b.ink.length; i += 256) {
        const batch = b.ink.slice(i, i + 256);
        const index = ink.index('by-id');
        const keys = await Promise.all(batch.map((s) => index.getKey(s.id)));
        for (const [j, key] of keys.entries()) {
          if (key && (key[0] !== batch[j].documentId || key[1] !== batch[j].page))
            throw new Error('Backup drawing identity conflicts with another page.');
        }
        await Promise.all(batch.filter((_, j) => !keys[j]).map((s) => ink.add(s)));
      }
    await tx.done;
  } catch (e) {
    try {
      tx.abort();
    } catch {
      /* already aborted */
    }
    await tx.done.catch(() => {});
    throw e;
  }
  return b.annotations.length + (b.ink?.length ?? 0);
}
export function downloadBackup(b: Backup, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.lwpdf.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
