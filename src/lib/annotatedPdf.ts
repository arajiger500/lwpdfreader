import {
  PDFDocument,
  PDFHexString,
  LineCapStyle,
  LineJoinStyle,
  BlendMode,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  setStrokingRgbColor,
  setLineWidth,
  setLineCap,
  setLineJoin,
  setGraphicsState,
  moveTo,
  lineTo,
  appendBezierCurve,
  stroke,
  type PDFPage,
  type PDFName,
} from 'pdf-lib';
import { UNIT, inkOrder, type Stroke } from './ink';
import type { Backup } from './types';

const colors = { yellow: '#f2d564', green: '#92cda0', blue: '#8fbfe1', pink: '#e7a3b7' };
function channels(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
// PDF.js displays the intersection of CropBox and MediaBox, before rotation.
function bounds(page: PDFPage) {
  const m = page.getMediaBox(),
    c = page.getCropBox();
  const x = Math.max(m.x, c.x),
    y = Math.max(m.y, c.y);
  const width = Math.min(m.x + m.width, c.x + c.width) - x;
  const height = Math.min(m.y + m.height, c.y + c.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : m;
}
function draw(page: PDFPage, s: Stroke, marker: PDFName | undefined) {
  const b = bounds(page);
  const x = (i: number) => b.x + (s.points[i] * b.width) / UNIT;
  const y = (i: number) => b.y + (s.points[i + 1] * b.height) / UNIT;
  let ax = x(0),
    ay = y(0);
  page.pushOperators(pushGraphicsState());
  if (marker) page.pushOperators(setGraphicsState(marker));
  page.pushOperators(
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setStrokingRgbColor(...channels(s.importedStyle?.color ?? s.color)),
    setLineWidth(((s.importedStyle?.width ?? s.width) * b.width) / 1000),
    moveTo(ax, ay),
  );
  // Convert each midpoint-smoothed quadratic to an equivalent PDF cubic.
  for (let i = 2; i < s.points.length - 2; i += 2) {
    const cx = x(i),
      cy = y(i),
      bx = (cx + x(i + 2)) / 2,
      by = (cy + y(i + 2)) / 2;
    page.pushOperators(
      appendBezierCurve(
        (ax + 2 * cx) / 3,
        (ay + 2 * cy) / 3,
        (bx + 2 * cx) / 3,
        (by + 2 * cy) / 3,
        bx,
        by,
      ),
    );
    ax = bx;
    ay = by;
  }
  const end = s.points.length - 2;
  page.pushOperators(lineTo(x(end), y(end)), stroke(), popGraphicsState());
}

export async function annotatedPdf(file: Blob, backup: Backup) {
  const pdf = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  const notes = new Map<number, string[]>();
  for (const a of backup.annotations) {
    const page = pdf.getPage(a.page - 1);
    const b = bounds(page);
    for (const r of a.rects)
      page.drawRectangle({
        x: b.x + r.x * b.width,
        y: b.y + r.y * b.height,
        width: r.w * b.width,
        height: r.h * b.height,
        color: rgb(...channels(colors[a.color])),
        opacity: 0.42,
        blendMode: BlendMode.Multiply,
      });
    if (a.note.trim()) {
      const list = notes.get(a.page) ?? [];
      list.push(a.text ? '“' + a.text + '”\n' + a.note : a.note);
      notes.set(a.page, list);
    }
  }
  // One native PDF comment per page keeps Unicode notes selectable in supporting readers.
  for (const [number, list] of notes) {
    const page = pdf.getPage(number - 1);
    const b = bounds(page);
    const top = b.y + b.height;
    const comment = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Name: 'Comment',
      Rect: [b.x + 5, top - 23, b.x + 23, top - 5],
      Contents: PDFHexString.fromText(list.join('\n\n')),
      T: PDFHexString.fromText('LWPDFReader'),
      C: [1, 0.82, 0.2],
      Open: false,
    });
    page.node.addAnnot(pdf.context.register(comment));
  }
  const markers = new Map<string, PDFName>();
  for (const s of (backup.ink ?? []).slice().sort(inkOrder)) {
    const page = pdf.getPage(s.page - 1);
    const opacity = s.importedStyle?.opacity ?? (s.brush === 'marker' ? 0.43 : 1);
    const key = s.page + '-' + opacity;
    if (opacity < 1 && !markers.has(key)) {
      markers.set(
        key,
        page.node.newExtGState('Marker', pdf.context.obj({ Type: 'ExtGState', CA: opacity })),
      );
    }
    draw(page, s, markers.get(key));
  }
  return pdf.save({ updateFieldAppearances: false });
}
