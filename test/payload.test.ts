import { describe, expect, it } from 'vitest';
import { decodedSize, estimateBytesOut, formatBytes, utf8Bytes } from '../src/core/payload.js';

describe('payload accounting', () => {
  it('counts UTF-8 bytes, not characters', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('é€')).toBe(5);
  });
  it('adds text bytes and base64 length', () => {
    expect(estimateBytesOut(['abc'], ['AAAA', 'BB=='])).toBe(3 + 4 + 4);
    expect(estimateBytesOut([], [])).toBe(0);
  });
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(212 * 1024)).toBe('212 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
  it('computes decoded size', () => {
    expect(decodedSize(btoa('hello'))).toBe(5);
    expect(decodedSize(btoa('hello!'))).toBe(6);
  });
});
