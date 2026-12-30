/// <reference lib="webworker" />
import { annotatedPdf } from './annotatedPdf';
import { notebookPdf } from './notebook';
import { convertLegacy } from './legacyBackup';
import type { WorkerJob } from './exportPdf';

self.onmessage = async ({ data }: MessageEvent<WorkerJob>) => {
  try {
    if ('legacy' in data) {
      self.postMessage({ backup: await convertLegacy(data.legacy) });
      return;
    }
    const bytes =
      'notebook' in data
        ? await notebookPdf(data.notebook, data.count)
        : await annotatedPdf(data.file, data.backup);
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage({
      error:
        'legacy' in data
          ? 'Invalid drawing or whiteboard backup. No changes were made.'
          : 'notebook' in data
            ? 'Could not generate notebook pages.'
            : 'Could not export this PDF. The original and local annotations are unchanged. You can still export a JSON backup.',
    });
  }
};
