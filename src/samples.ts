export interface SampleDoc {
  file: string;
  title: string;
  blurb: string;
}

/**
 * Three synthetic documents shipped in /samples. Each has details that are hard to read on
 * purpose. Nothing here says what the models will report: the outcome is whatever they do.
 */
export const SAMPLES: readonly SampleDoc[] = [
  { file: 'medical-bill.png', title: 'Medical bill', blurb: 'A hospital statement with a smudged digit and a line that appears twice.' },
  { file: 'lease.png', title: 'Apartment lease', blurb: 'A rent figure crossed out and rewritten by hand, and a date that can be read two ways.' },
  { file: 'insurance-denial.png', title: 'Insurance letter', blurb: 'A stained amount and a duplicated service line.' },
];

const blobs = new Map<string, Promise<Blob>>();

/**
 * One sample image, fetched once and kept. The samples are fetched ahead of time so the "Wi-Fi
 * off" check works: with the network off after the page has loaded, a sample still opens.
 */
export function sampleBlob(file: string): Promise<Blob> {
  let p = blobs.get(file);
  if (!p) {
    p = fetch(`/samples/${file}`).then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.blob();
    });
    p.catch(() => blobs.delete(file));
    blobs.set(file, p);
  }
  return p;
}

export function prefetchSamples(): void {
  for (const s of SAMPLES) sampleBlob(s.file).catch(() => undefined);
}
