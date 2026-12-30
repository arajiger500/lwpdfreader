export const palettes = {
  pen: { Graphite: '#202431', Blue: '#2056d7', Red: '#d33043', Teal: '#008476', Violet: '#8040c9' },
  marker: { Lemon: '#ffdf21', Mint: '#55df91', Sky: '#65bfff', Rose: '#ff81b0', Lilac: '#be91ff' },
};
export const widths = { pen: [1.5, 3, 5], marker: [12, 22, 36] };
export type Brush = keyof typeof palettes;
export type Tool = Brush | 'eraser' | 'hand';
export interface Stroke {
  id: string;
  documentId: string;
  page: number;
  createdAt: number;
  brush: Brush;
  importedStyle?: { color: string; width: number; opacity: number };
  color: string;
  // Width in thousandths of the unrotated PDF page width.
  width: number;
  // Interleaved x,y in PDF space relative to the crop box, quantized to 16 bits.
  points: number[];
}
export const MAX_POINTS = 32768;
export const UNIT = 65535;
export function validStroke(s: Stroke): boolean {
  return (
    !!s &&
    typeof s.id === 'string' &&
    /^[a-f0-9-]{36}$/.test(s.id) &&
    typeof s.documentId === 'string' &&
    /^[a-f0-9]{64}$/.test(s.documentId) &&
    Number.isSafeInteger(s.page) &&
    s.page > 0 &&
    Number.isSafeInteger(s.createdAt) &&
    s.createdAt >= 0 &&
    (s.brush === 'pen' || s.brush === 'marker') &&
    Object.values<string>(palettes[s.brush]).includes(s.color) &&
    widths[s.brush].includes(s.width) &&
    (s.importedStyle === undefined ||
      (!!s.importedStyle &&
        typeof s.importedStyle.color === 'string' &&
        /^#[a-f0-9]{6}$/i.test(s.importedStyle.color) &&
        Number.isFinite(s.importedStyle.width) &&
        s.importedStyle.width > 0 &&
        s.importedStyle.width <= 1000 &&
        Number.isFinite(s.importedStyle.opacity) &&
        s.importedStyle.opacity >= 0 &&
        s.importedStyle.opacity <= 1)) &&
    Array.isArray(s.points) &&
    s.points.length >= 2 &&
    s.points.length <= MAX_POINTS * 2 &&
    s.points.length % 2 === 0 &&
    s.points.every((v) => Number.isInteger(v) && v >= 0 && v <= UNIT)
  );
}
export const inkOrder = (a: Stroke, b: Stroke) =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

// Use one uniform SVG coordinate system so round nibs stay round on landscape pages.
export function inkPath(points: number[], aspect: number) {
  const y = (i: number) => Math.round(points[i] * aspect);
  let path = 'M' + points[0] + ' ' + y(1);
  for (let i = 2; i < points.length - 2; i += 2) {
    path +=
      'Q' +
      points[i] +
      ' ' +
      y(i + 1) +
      ' ' +
      Math.round((points[i] + points[i + 2]) / 2) +
      ' ' +
      Math.round((y(i + 1) + y(i + 3)) / 2);
  }
  return path + 'L' + points[points.length - 2] + ' ' + y(points.length - 1);
}
