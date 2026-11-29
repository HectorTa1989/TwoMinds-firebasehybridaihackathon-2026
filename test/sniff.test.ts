import { describe, expect, it } from 'vitest';
import { fitSize } from '../src/pdf/image.js';
import { sniffBytes, sniffFile } from '../src/pdf/sniff.js';

describe('sniffBytes', () => {
  it('recognizes PDF, PNG and JPEG by content', () => {
    expect(sniffBytes(new TextEncoder().encode('%PDF-1.7\n'))).toBe('pdf');
    expect(sniffBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(sniffBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
  });
  it('rejects everything else, including files that only claim to be images', () => {
    expect(sniffBytes(new TextEncoder().encode('<html>'))).toBeNull();
    expect(sniffBytes(new TextEncoder().encode('GIF89a'))).toBeNull();
    expect(sniffBytes(new Uint8Array())).toBeNull();
  });
  it('accepts a PDF with leading junk bytes', async () => {
    const f = new Blob([new TextEncoder().encode('\n\n  %PDF-1.4\n')]);
    expect(await sniffFile(f)).toBe('pdf');
  });
  it('ignores the file name and the declared type', async () => {
    const f = new File([new TextEncoder().encode('MZ not an image')], 'bill.png', { type: 'image/png' });
    expect(await sniffFile(f)).toBeNull();
  });
});

describe('fitSize', () => {
  it('scales the longest side down to 1400 and never up', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: 1400, height: 1050 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(1, 5000).height).toBe(1400);
  });
});
