import type { PDFDocumentProxy } from './pdf';
export interface Match {
  page: number;
  start: number;
  end: number;
}
export const matchLimit = 10000;
export function literalPattern(query: string) {
  const parts = query
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[iİıI]/g, '[iİıI]'));
  return new RegExp(parts.join('\\s+'), 'giu');
}

// Keep only offsets. Never construct canvases or retain page text for search.
export async function findInPdf(
  pdf: PDFDocumentProxy,
  query: string,
  signal: AbortSignal,
  report: (page: number, results: Match[], failed: boolean) => void,
) {
  if (!query.trim()) return;
  const pattern = literalPattern(query);
  let remaining = matchLimit;
  for (let n = 1; n <= pdf.numPages && remaining > 0; n++) {
    if (signal.aborted) return;
    let failed = false;
    const results: Match[] = [];
    try {
      const page = await pdf.getPage(n);
      if (signal.aborted) return;
      const content = await page.getTextContent();
      if (signal.aborted) return;
      const text = content.items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
        .join('');
      for (const hit of text.matchAll(pattern)) {
        results.push({ page: n, start: hit.index, end: hit.index + hit[0].length });
        if (--remaining === 0) break;
      }
    } catch {
      if (signal.aborted) return;
      failed = true;
    }
    report(n, results, failed);
    // Yield to input periodically even when all PDF data is cached.
    if (n % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// PDF.js emits one text span per non-empty item and a BR per hasEOL.
export function rangeForMatch(layer: HTMLElement, hit: Match) {
  let offset = 0,
    started = false;
  const range = document.createRange();
  for (const el of layer.querySelectorAll('span:not(.markedContent),br')) {
    if (el.tagName === 'BR') {
      offset++;
      continue;
    }
    const node = el.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) continue;
    const end = offset + (node.textContent?.length ?? 0);
    if (!started && hit.start >= offset && hit.start < end) {
      range.setStart(node, hit.start - offset);
      started = true;
    }
    if (started && hit.end <= end) {
      range.setEnd(node, hit.end - offset);
      return range;
    }
    offset = end;
  }
}
