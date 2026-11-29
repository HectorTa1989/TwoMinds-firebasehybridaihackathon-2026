import { AppError, classifyError } from '../core/errors.js';
import { MAX_PAGES, type Session } from '../state/session.js';
import { encodePage, loadImage } from './image.js';
import { MAX_FILE_BYTES, sniffFile } from './sniff.js';

/**
 * Loads a dropped file into the session. A photo is one page. A PDF is rasterized one page at a
 * time, and each page is read on this device (Pass A) before the next one is rendered.
 */
export async function loadFile(file: File, session: Session): Promise<void> {
  if (file.size > MAX_FILE_BYTES) {
    session.begin('image', 0);
    session.fail(classifyError(new AppError('input', 'This file is larger than 25 MB.')));
    return;
  }
  const kind = await sniffFile(file);
  if (!kind) {
    session.begin('image', 0);
    session.fail(classifyError(new AppError('input', 'This is not a JPEG, PNG or PDF.')));
    return;
  }

  try {
    if (kind === 'pdf') {
      // Loaded lazily so the PDF engine is only downloaded when someone drops a PDF.
      const { openPdf } = await import('./rasterize.js');
      const pdf = await openPdf(file);
      try {
        session.begin('pdf', pdf.numPages);
        const epoch = session.epoch;
        const count = Math.min(pdf.numPages, MAX_PAGES);
        for (let n = 1; n <= count; n += 1) {
          if (session.epoch !== epoch) return;
          const enc = await encodePage(await pdf.render(n));
          if (session.epoch !== epoch) return;
          await session.addPage(enc);
        }
        session.finishLoading();
      } finally {
        await pdf.destroy();
      }
      return;
    }

    session.begin('image', 1);
    const epoch = session.epoch;
    const enc = await encodePage(await loadImage(file, kind));
    if (session.epoch !== epoch) return;
    await session.addPage(enc);
    session.finishLoading();
  } catch (e) {
    session.fail(classifyError(e instanceof AppError ? e : new AppError('input', 'This file could not be read.')));
  }
}
