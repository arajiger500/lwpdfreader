import { PDFDocument } from 'pdf-lib';
import type { Notebook } from './types';

// This versioned recipe must produce identical bytes on backup restore, so exclude dates.
export async function notebookPdf({ paper, seed }: Notebook, count: number) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setSubject('LWPDFReader notebook v1 ' + seed);
  const lines = ['q', '0.72 0.79 0.83 RG', '0.55 w'];
  if (paper === 'Dotted') lines.push('1 J', '1.5 w', '[0.1 17.9] 0 d');
  if (paper !== 'Blank') {
    for (let y = 34; y < 816; y += paper === 'Lined' ? 27 : 18)
      lines.push('28 ' + y + ' m 569 ' + y + ' l S');
    if (paper === 'Grid')
      for (let x = 28; x <= 568; x += 18) lines.push(x + ' 34 m ' + x + ' 808 l S');
  }
  lines.push('Q');
  // Reference a single compressed background from every page.
  const template = pdf.context.register(pdf.context.flateStream(lines.join('\n') + '\n'));
  for (let i = 0; i < count; i++) pdf.addPage([596, 842]).node.addContentStream(template);
  return pdf.save();
}
