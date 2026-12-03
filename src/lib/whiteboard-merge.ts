import { cloneInk, fitsInkPage, inkBounds } from './ink-selection';
import { abort, database } from './storage';
import { BOARD_SIZE, boardInkId, boardTombstone } from './whiteboard-storage';

/** Move a board's contents and PDF links together, or leave both boards intact. */
export async function mergeBoards(targetId: string, sourceId: string) {
  if (sourceId === targetId) throw new Error('Choose a different whiteboard.');
  const tx = (await database()).transaction(
    ['whiteboards', 'boardAnchors', 'ink', 'inkDeleted'],
    'readwrite',
  );
  try {
    const boards = tx.objectStore('whiteboards');
    const [target, source] = await Promise.all([boards.get(targetId), boards.get(sourceId)]);
    if (!target || target.deleted || !source || source.deleted)
      throw new Error('One of these whiteboards was removed.');

    const targetInkId = boardInkId(targetId);
    const sourceInkId = boardInkId(sourceId);
    const ink = tx.objectStore('ink');
    const erased = tx.objectStore('inkDeleted');
    const anchors = tx.objectStore('boardAnchors');
    const [current, incoming, sourceLinks, sourceDeletions] = await Promise.all([
      ink.index('by-document').getAll(targetInkId),
      ink.index('by-document').getAll(sourceInkId),
      anchors.index('by-board').getAll(sourceId),
      erased.index('by-document').getAllKeys(sourceInkId),
    ]);

    if (!fitsInkPage(current, incoming))
      throw new Error('The combined handwriting exceeds the whiteboard capacity.');

    const time = Math.max(Date.now(), target.updatedAt + 1, source.updatedAt + 1);
    let offset = { x: 0, y: 0 };
    if (current.length && incoming.length) {
      const a = inkBounds(current, true);
      const b = inkBounds(incoming, true);
      const gap = 48;
      offset =
        [
          { x: a.maxX + gap - b.minX, y: 0 },
          { x: a.minX - gap - b.maxX, y: 0 },
          { x: 0, y: a.minY - gap - b.maxY },
          { x: 0, y: a.maxY + gap - b.minY },
        ].find(
          ({ x, y }) =>
            (!x || (b.minX + x >= 0 && b.maxX + x <= BOARD_SIZE)) &&
            (!y || (b.minY + y >= 0 && b.maxY + y <= BOARD_SIZE)),
        ) ?? offset;
    }
    const start = current.reduce((max, stroke) => Math.max(max, stroke.createdAt + 1), time);
    const merged = cloneInk(
      incoming,
      { documentId: targetInkId, page: 1, pageWidth: BOARD_SIZE, pageHeight: BOARD_SIZE },
      offset,
      1,
      start,
    );

    // Links retain their identity across merges, unlinks and backup restores.
    for (const link of sourceLinks) {
      if (!link.deleted) await anchors.put({ ...link, boardId: targetId });
    }
    for (const stroke of merged) await ink.add(stroke);
    for (const stroke of incoming) await ink.delete(stroke.id);
    for (const id of sourceDeletions) await erased.delete(id);
    const board = { ...target, updatedAt: time };
    await boards.put(board);
    await boards.put(boardTombstone({ ...source, updatedAt: time, mergedInto: targetId }));
    await tx.done;
    return { board, bounds: merged.length ? inkBounds(merged) : null };
  } catch (error) {
    return abort(tx, error);
  }
}
