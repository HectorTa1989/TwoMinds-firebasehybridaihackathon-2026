import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AppError } from '../core/errors.js';
import { MAX_SIDE, newPageCanvas, type Bitmap } from './image.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Fetches the PDF worker ahead of time so a PDF can still be opened if the network drops later. */
export function warmWorker(): void {
  fetch(workerUrl).catch(() => undefined);
}

export interface PdfHandle {
  numPages: number;
  /** Renders one page to a bitmap. Call for one page at a time and release it before the next. */
  render(pageNumber: number): Promise<Bitmap>;
  destroy(): Promise<void>;
}

/**
 * Opens a PDF for page-by-page rasterization. Pages are rendered to PNG one at a time on request,
 * never all at once, because the on-device model's context is small and a long PDF would otherwise
 * hold every page bitmap in memory.
 */
export async function openPdf(file: Blob): Promise<PdfHandle> {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  let doc: pdfjs.PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy().catch(() => undefined);
    const name = (e as { name?: string } | null)?.name ?? '';
    if (name === 'PasswordException') throw new AppError('input', 'This PDF is password protected. Remove the password and try again.');
    throw new AppError('input', 'This PDF could not be opened. It may be damaged.');
  }
  return {
    numPages: doc.numPages,
    async render(pageNumber) {
      const page = await doc.getPage(pageNumber);
      try {
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(4, Math.max(0.5, MAX_SIDE / Math.max(base.width, base.height)));
        const viewport = page.getViewport({ scale });
        const { canvas, ctx } = newPageCanvas(viewport.width, viewport.height);
        await page.render({ canvasContext: ctx, canvas, viewport }).promise;
        return { canvas, mime: 'image/png' };
      } finally {
        page.cleanup();
      }
    },
    destroy: () => task.destroy(),
  };
}
