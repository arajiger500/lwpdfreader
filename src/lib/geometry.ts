import type { PageViewport } from 'pdfjs-dist';
import type { Rect } from './types';
export function screenToNormalized(
  rect: { left: number; top: number; right: number; bottom: number },
  viewport: PageViewport,
  box: number[],
): Rect {
  const [ax, ay] = viewport.convertToPdfPoint(rect.left, rect.top);
  const [bx, by] = viewport.convertToPdfPoint(rect.right, rect.bottom);
  const x = Math.max(0, Math.min(1, (Math.min(ax, bx) - box[0]) / (box[2] - box[0])));
  const y = Math.max(0, Math.min(1, (Math.min(ay, by) - box[1]) / (box[3] - box[1])));
  return {
    x,
    y,
    w: Math.max(0, Math.min(1 - x, Math.abs(ax - bx) / (box[2] - box[0]))),
    h: Math.max(0, Math.min(1 - y, Math.abs(ay - by) / (box[3] - box[1]))),
  };
}
export function normalizedToScreen(r: Rect, viewport: PageViewport, box: number[]) {
  const [x0, y0, x1, y1] = box;
  const points = [
    ...viewport.convertToViewportPoint(x0 + r.x * (x1 - x0), y0 + r.y * (y1 - y0)),
    ...viewport.convertToViewportPoint(x0 + (r.x + r.w) * (x1 - x0), y0 + (r.y + r.h) * (y1 - y0)),
  ];
  return {
    left: Math.min(points[0], points[2]),
    top: Math.min(points[1], points[3]),
    width: Math.abs(points[2] - points[0]),
    height: Math.abs(points[3] - points[1]),
  };
}
// WebKit can include font leading outside the PDF.js line box in a Range.
// Use the actual span for full runs and clip partial selections to that same box.
// Walking text nodes also avoids duplicate parent/child rectangles and pairwise filtering.
export function textRects(range: Range) {
  const result: DOMRect[] = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null =
    range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer : walker.nextNode();
  if (node) walker.currentNode = node;
  const part = document.createRange();
  while (node) {
    if (range.intersectsNode(node) && node.parentElement?.matches('span')) {
      const length = node.textContent?.length ?? 0;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : length;
      if (end > start) {
        const span = node.parentElement.getBoundingClientRect();
        if (start === 0 && end === length && node.parentElement.childNodes.length === 1)
          result.push(span);
        else {
          part.setStart(node, start);
          part.setEnd(node, end);
          for (const rect of part.getClientRects()) {
            const x = Math.max(span.left, rect.left),
              y = Math.max(span.top, rect.top);
            const w = Math.min(span.right, rect.right) - x,
              h = Math.min(span.bottom, rect.bottom) - y;
            if (w > 0 && h > 0) result.push(new DOMRect(x, y, w, h));
          }
        }
      }
    }
    if (node === range.endContainer) break;
    node = walker.nextNode();
  }
  return result;
}
export function selectionRects(
  range: Range,
  bounds: DOMRect,
  viewport: PageViewport,
  box: number[],
): Rect[] {
  const rects = textRects(range)
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .map((r) => ({
      left: Math.max(0, r.left - bounds.left),
      top: Math.max(0, r.top - bounds.top),
      right: Math.min(bounds.width, r.right - bounds.left),
      bottom: Math.min(bounds.height, r.bottom - bounds.top),
    }))
    .filter((r) => r.right > r.left && r.bottom > r.top);
  return rects.map((r) => screenToNormalized(r, viewport, box)).filter((r) => r.w > 0 && r.h > 0);
}
