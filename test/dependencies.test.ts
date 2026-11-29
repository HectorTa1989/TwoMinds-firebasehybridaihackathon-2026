import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const installed = (name: string): string => JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;

/** True when version a is at least version b (plain x.y.z comparison). */
function atLeast(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10));
  const pb = b.split('.').map((n) => parseInt(n, 10));
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return true;
}

// This app opens PDFs that strangers made and validates JSON that a model made.
// Both libraries had advisories fixed in the versions below. Do not go back under them.
describe('security floors for libraries that handle untrusted input', () => {
  it('pdf.js is 6.2.108 or newer (a malicious PDF could run script in older versions)', () => {
    expect(atLeast(installed('pdfjs-dist'), '6.2.108')).toBe(true);
  });

  it('zod is 4.6.6 or newer (older versions can exhaust memory on oversized collections)', () => {
    expect(atLeast(installed('zod'), '4.6.6')).toBe(true);
  });
});
