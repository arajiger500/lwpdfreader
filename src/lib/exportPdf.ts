import type { Backup, Notebook } from './types';

export type PdfJob = { file: Blob; backup: Backup } | { notebook: Notebook; count: number };
export type WorkerJob = PdfJob | { legacy: unknown };
export function generatePdf(job: PdfJob, signal?: AbortSignal) {
  return runJob(job, (data) => new Blob([data.bytes], { type: 'application/pdf' }), signal);
}
export function migrateBackup(legacy: unknown) {
  return runJob({ legacy }, (data) => data.backup);
}
function runJob<T>(
  job: WorkerJob,
  read: (data: { bytes: Uint8Array<ArrayBuffer>; backup: Backup }) => T,
  signal?: AbortSignal,
) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' });
    function cancel() {
      worker.terminate();
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', cancel, { once: true });
    function finish() {
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
    }
    worker.onmessage = ({ data }) => {
      finish();
      if (data.error) return reject(new Error(data.error));
      try {
        resolve(read(data));
      } catch (e) {
        reject(e);
      }
    };
    worker.onerror = () => {
      finish();
      reject(new Error('PDF generation failed. Check available memory and try again.'));
    };
    try {
      worker.postMessage(job);
    } catch (e) {
      finish();
      reject(e);
    }
  });
}

export async function exportPdf(file: Blob, backup: Backup, name: string, signal: AbortSignal) {
  const blob = await generatePdf({ file, backup }, signal);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/\.pdf$/i, '') + '-annotated.pdf';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
