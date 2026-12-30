import { it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { notebookPdf } from '../src/lib/notebook';
import { papers } from '../src/lib/types';

it.each(papers)(
  'reconstructs the same %s notebook bytes and keeps separate notebooks independent',
  async (paper) => {
    const template = { version: 1 as const, paper, seed: crypto.randomUUID() };
    const bytes = await notebookPdf(template, 3);
    expect(await notebookPdf(template, 3)).toEqual(bytes);
    expect(await notebookPdf({ ...template, seed: crypto.randomUUID() }, 3)).not.toEqual(bytes);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(3);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 596, height: 842 });
  },
);
