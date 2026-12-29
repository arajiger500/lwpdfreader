import { expect, it, vi } from 'vitest';
import { findInPdf, literalPattern, matchLimit } from '../src/lib/find';
import type { PDFDocumentProxy } from '../src/lib/pdf';
it('matches literal punctuation, Turkish case and PDF line breaks', () => {
  expect('İSTANBUL\n  (2026) + 1'.match(literalPattern('istanbul (2026) + 1'))).toHaveLength(1);
  expect('not a wildcard'.match(literalPattern('.*'))).toBeNull();
});
it('cancels a stale search without requesting more pages or emitting stale matches', async () => {
  const abort = new AbortController();
  const getPage = vi.fn(async () => ({
    getTextContent: async () => {
      abort.abort();
      return { items: [{ str: 'ink' }] };
    },
  }));
  const report = vi.fn();
  await findInPdf(
    { numPages: 500, getPage } as unknown as PDFDocumentProxy,
    'ink',
    abort.signal,
    report,
  );
  expect(getPage).toHaveBeenCalledTimes(1);
  expect(report).not.toHaveBeenCalled();
});
it('bounds search results and continues past unreadable pages', async () => {
  const getPage = vi.fn(async (n: number) => {
    if (n === 1) throw new Error('missing page');
    return { getTextContent: async () => ({ items: [{ str: 'x'.repeat(matchLimit + 100) }] }) };
  });
  const report = vi.fn();
  await findInPdf(
    { numPages: 500, getPage } as unknown as PDFDocumentProxy,
    'x',
    new AbortController().signal,
    report,
  );
  expect(getPage).toHaveBeenCalledTimes(2);
  expect(report.mock.calls[0]).toEqual([1, [], true]);
  expect(report.mock.calls[1][1]).toHaveLength(matchLimit);
});
