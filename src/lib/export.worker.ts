/// <reference lib="webworker" />
import { annotatedPdf } from './annotatedPdf';
import { notebookPdf } from './notebook';
import type { PdfJob } from './exportPdf';

self.onmessage = async ({ data }: MessageEvent<PdfJob>) => {
  try {
    const bytes =
      'notebook' in data
        ? await notebookPdf(data.notebook, data.count)
        : await annotatedPdf(data.file, data.backup);
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage({
      error:
        'notebook' in data
          ? 'Could not generate notebook pages.'
          : 'Could not export this PDF. The original and local annotations are unchanged. You can still export a JSON backup.',
    });
  }
};
