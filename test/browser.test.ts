import { describe, expect, it } from 'vitest';
import { detectBrowser } from '../src/core/browser.js';

const CHROME = (v: number, os = 'X11; Linux x86_64') => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;

describe('detectBrowser', () => {
  it('accepts desktop Chrome 139 and newer', () => {
    expect(detectBrowser(CHROME(139)).meetsChromeRequirement).toBe(true);
    expect(detectBrowser(CHROME(157)).meetsChromeRequirement).toBe(true);
  });
  it('rejects older Chrome, mobile Chrome and other browsers', () => {
    expect(detectBrowser(CHROME(138)).meetsChromeRequirement).toBe(false);
    expect(detectBrowser(CHROME(150, 'Linux; Android 14; Pixel 8') + ' Mobile').meetsChromeRequirement).toBe(false);
    expect(detectBrowser(CHROME(150) + ' Edg/150.0.0.0')).toMatchObject({ name: 'Edge', meetsChromeRequirement: false });
    expect(detectBrowser('Mozilla/5.0 (Macintosh) Gecko/20100101 Firefox/130.0')).toMatchObject({ name: 'Firefox', major: 130 });
    expect(detectBrowser('Mozilla/5.0 (Macintosh) AppleWebKit/605 Version/17.4 Safari/605')).toMatchObject({ name: 'Safari' });
  });
});
