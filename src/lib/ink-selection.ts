import { strokeOrder, type InkPoint, type Stroke } from './ink-types';

type Point = Pick<InkPoint, 'x' | 'y'>;
export type InkBounds = { minX: number; minY: number; maxX: number; maxY: number };

export function inkBounds(strokes: Stroke[], includeWidth = false): InkBounds {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const stroke of strokes) {
    const { pageWidth, pageHeight } = stroke;
    const radius = includeWidth ? stroke.width * Math.min(pageWidth, pageHeight) * 0.75 : 0;
    for (const p of stroke.points) {
      const x = p.x * pageWidth;
      const y = p.y * pageHeight;
      bounds.minX = Math.min(bounds.minX, x - radius);
      bounds.maxX = Math.max(bounds.maxX, x + radius);
      bounds.minY = Math.min(bounds.minY, y - radius);
      bounds.maxY = Math.max(bounds.maxY, y + radius);
    }
  }
  return bounds;
}

const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const within = (a: Point, b: Point, c: Point) =>
  c.x >= Math.min(a.x, b.x) &&
  c.x <= Math.max(a.x, b.x) &&
  c.y >= Math.min(a.y, b.y) &&
  c.y <= Math.max(a.y, b.y);

/** Test only when the gesture ends. Segment crossings also catch sparse strokes. */
export function lassoRoots(polygon: Point[], strokes: Stroke[]) {
  const roots = new Set<string>();
  if (polygon.length < 3) return roots;
  const edges = polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return a.x === b.x && a.y === b.y
      ? []
      : [
          {
            a,
            b,
            minX: Math.min(a.x, b.x),
            maxX: Math.max(a.x, b.x),
            minY: Math.min(a.y, b.y),
            maxY: Math.max(a.y, b.y),
          },
        ];
  });
  if (edges.length < 3) return roots;
  const minX = Math.min(...edges.map((e) => e.minX));
  const maxX = Math.max(...edges.map((e) => e.maxX));
  const minY = Math.min(...edges.map((e) => e.minY));
  const maxY = Math.max(...edges.map((e) => e.maxY));
  if (minX === maxX || minY === maxY) return roots;

  for (const stroke of strokes) {
    if (roots.has(stroke.rootId)) continue;
    let previous = stroke.points[0];
    for (const p of stroke.points) {
      if (
        Math.max(previous.x, p.x) >= minX &&
        Math.min(previous.x, p.x) <= maxX &&
        Math.max(previous.y, p.y) >= minY &&
        Math.min(previous.y, p.y) <= maxY
      ) {
        let inside = false;
        let hit = false;
        for (const edge of edges) {
          const { a, b } = edge;
          const side = cross(a, b, p);
          if (side === 0 && within(a, b, p)) {
            hit = true;
            break;
          }
          if (a.y > p.y !== b.y > p.y && side > 0 === b.y > a.y) inside = !inside;
          if (
            previous === p ||
            Math.max(previous.x, p.x) < edge.minX ||
            Math.min(previous.x, p.x) > edge.maxX ||
            Math.max(previous.y, p.y) < edge.minY ||
            Math.min(previous.y, p.y) > edge.maxY
          )
            continue;
          if (
            cross(a, b, previous) * side <= 0 &&
            cross(previous, p, a) * cross(previous, p, b) <= 0
          ) {
            hit = true;
            break;
          }
        }
        if (inside || hit) {
          roots.add(stroke.rootId);
          break;
        }
      }
      previous = p;
    }
  }
  return roots;
}

export function cloneInk(
  strokes: Stroke[],
  destination: Pick<Stroke, 'documentId' | 'page' | 'pageWidth' | 'pageHeight'>,
  translate: Point,
  scale = 1,
  start = Date.now(),
): Stroke[] {
  const roots = new Map<string, { id: string; time: number }>();
  const { pageWidth, pageHeight } = destination;
  const unit = Math.min(pageWidth, pageHeight);
  const coordinate = (n: number) => Math.max(0, Math.min(1, n));
  return [...strokes].sort(strokeOrder).map((stroke) => {
    let root = roots.get(stroke.rootId);
    if (!root) {
      root = { id: crypto.randomUUID(), time: start + roots.size };
      roots.set(stroke.rootId, root);
    }
    return {
      ...stroke,
      ...destination,
      id: crypto.randomUUID(),
      rootId: root.id,
      width: (stroke.width * Math.min(stroke.pageWidth, stroke.pageHeight) * scale) / unit,
      points: stroke.points.map((p) => ({
        ...p,
        x: coordinate((p.x * stroke.pageWidth * scale + translate.x) / pageWidth),
        y: coordinate((p.y * stroke.pageHeight * scale + translate.y) / pageHeight),
      })),
      createdAt: root.time,
      updatedAt: root.time,
    };
  });
}

export function pasteInk(
  strokes: Stroke[],
  destination: Pick<Stroke, 'documentId' | 'page' | 'pageWidth' | 'pageHeight'>,
  at: Point,
  start: number,
) {
  const bounds = inkBounds(strokes);
  const { pageWidth, pageHeight } = destination;
  const unit = Math.min(pageWidth, pageHeight);
  const widest = strokes.reduce(
    (max, s) => Math.max(max, s.width * Math.min(s.pageWidth, s.pageHeight)),
    0,
  );
  const scale = Math.min(
    1,
    pageWidth / (bounds.maxX - bounds.minX),
    pageHeight / (bounds.maxY - bounds.minY),
    (0.25 * unit) / widest,
  );
  const offset = (min: number, max: number, size: number, center: number) =>
    Math.max(-min * scale, Math.min(size - max * scale, center * size - ((min + max) * scale) / 2));
  return cloneInk(
    strokes,
    destination,
    {
      x: offset(bounds.minX, bounds.maxX, pageWidth, at.x),
      y: offset(bounds.minY, bounds.maxY, pageHeight, at.y),
    },
    scale,
    start,
  );
}

/** The stored page must fit the stroke count and point budget accepted by the vector core. */
export function fitsInkPage(current: Stroke[], incoming: Stroke[]) {
  const pointCount = (strokes: Stroke[]) => strokes.reduce((sum, s) => sum + s.points.length, 0);
  return (
    current.length + incoming.length <= 100_000 &&
    pointCount(current) + pointCount(incoming) <= 2_000_000
  );
}
