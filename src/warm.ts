import { prefetchSamples } from './samples.js';

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };

/**
 * Things the app needs later, fetched once the page is idle, so reading on this device keeps
 * working if the network drops after the page has loaded: the sample images, the two reading
 * fonts, and (unless the person asked the browser to save data) the PDF engine.
 */
export function warmUp(): void {
  const idle = (cb: () => void) => {
    const w = window as IdleWindow;
    if (w.requestIdleCallback) w.requestIdleCallback(cb, { timeout: 4000 });
    else setTimeout(cb, 1500);
  };
  idle(() => {
    prefetchSamples();
    void document.fonts?.load('1rem "Source Serif 4 Variable"').catch(() => undefined);
    void document.fonts?.load('italic 1rem "Source Serif 4 Variable"').catch(() => undefined);
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!saveData) {
      void import('./pdf/rasterize.js').then((m) => m.warmWorker()).catch(() => undefined);
    }
  });
}
