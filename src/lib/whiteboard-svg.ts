import { groupStrokes, strokePath, usesPressure } from './ink-geometry';
import { inkBounds } from './ink-selection';
import type { Stroke } from './ink-types';
import { BOARD_SIZE, type BoardBackground } from './whiteboard-storage';

export function whiteboardSvg(strokes: Stroke[], background: BoardBackground): Blob {
  const box = [0, 0, BOARD_SIZE, BOARD_SIZE];
  const bounds = inkBounds(strokes, true);
  const margin = 24;
  const left = strokes.length ? Math.max(0, Math.floor(bounds.minX - margin)) : 0;
  const right = strokes.length ? Math.min(BOARD_SIZE, Math.ceil(bounds.maxX + margin)) : 640;
  const top = strokes.length ? Math.max(0, Math.floor(BOARD_SIZE - bounds.maxY - margin)) : 0;
  const bottom = strokes.length
    ? Math.min(BOARD_SIZE, Math.ceil(BOARD_SIZE - bounds.minY + margin))
    : 480;
  const width = right - left;
  const height = bottom - top;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}" width="${width}" height="${height}">`,
    `<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="white"/>`,
  ];
  if (background !== 'blank') {
    const pattern =
      background === 'grid'
        ? '<path d="M0 .5H24M.5 0V24" fill="none" stroke="#749486" stroke-opacity=".2"/>'
        : '<circle cx="2" cy="2" r="1" fill="#749486" fill-opacity=".53"/>';
    parts.push(
      `<defs><pattern id="paper" width="24" height="24" patternUnits="userSpaceOnUse">${pattern}</pattern></defs>`,
      `<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="url(#paper)"/>`,
    );
  }
  const groups = groupStrokes(strokes);
  parts.push(`<g transform="translate(0 ${BOARD_SIZE}) scale(1 -1)">`);
  for (const kind of ['marker', 'pen']) {
    if (kind === 'marker') parts.push('<g style="mix-blend-mode:multiply">');
    for (const group of groups) {
      if (group.kind !== kind) continue;
      parts.push(`<g opacity="${group.opacity}">`);
      for (const stroke of group.strokes) {
        const width = stroke.width * BOARD_SIZE;
        if (stroke.points.length === 1 && !usesPressure(stroke)) {
          const [p] = stroke.points;
          parts.push(
            `<circle cx="${p.x * BOARD_SIZE}" cy="${p.y * BOARD_SIZE}" r="${width / 2}" fill="${stroke.color}"/>`,
          );
        } else {
          const paint = usesPressure(stroke)
            ? `fill="${stroke.color}"`
            : `fill="none" stroke="${stroke.color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
          parts.push(`<path d="${strokePath(stroke, box)}" ${paint}/>`);
        }
      }
      parts.push('</g>');
    }
    if (kind === 'marker') parts.push('</g>');
  }
  parts.push('</g></svg>');
  return new Blob(parts, { type: 'image/svg+xml' });
}
