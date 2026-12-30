export interface Size {
  width: number;
  height: number;
}
export function offsets(
  count: number,
  measured: Map<number, Size>,
  fallback: Size,
  scale: number | ((size: Size) => number),
  rotation: number,
): number[] {
  const span = (size: Size) =>
    (rotation % 180 ? size.width : size.height) *
      (typeof scale === 'number' ? scale : scale(size)) +
    20;
  const estimated = span(fallback);
  const result = new Array<number>(count + 1);
  result[0] = 0;
  for (let i = 1; i <= count; i++) {
    const size = measured.get(i);
    result[i] = result[i - 1] + (size ? span(size) : estimated);
  }
  return result;
}
export function pageAt(tops: number[], y: number): number {
  let lo = 0,
    hi = tops.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y + 0.75) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}
export function visiblePages(tops: number[], top: number, height: number, buffer = 1): number[] {
  const first = Math.max(1, pageAt(tops, top) - buffer);
  const last = Math.min(tops.length - 1, pageAt(tops, top + height) + buffer);
  // Limit live canvases even at tiny zoom or unusually tall viewports.
  return Array.from({ length: Math.min(9, last - first + 1) }, (_, i) => first + i);
}
