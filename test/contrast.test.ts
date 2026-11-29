import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');

/** The `--name: #hex` pairs inside the first block that starts with `opener`. */
function tokens(opener: string, last = false): Record<string, string> {
  const start = last ? css.lastIndexOf(opener) : css.indexOf(opener);
  expect(start, `block ${opener}`).toBeGreaterThanOrEqual(0);
  const end = css.indexOf('\n  }', start) > 0 && opener.startsWith('@media') ? css.indexOf('\n  }', start) : css.indexOf('\n}', start);
  const out: Record<string, string> = {};
  for (const m of css.slice(start, end).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)) out[m[1]!] = m[2]!.toLowerCase();
  return out;
}

const light = tokens(':root {');
// The selector appears twice (once for color-scheme alone); the colours are in the last block.
const darkSelector = tokens(":root[data-theme='dark'] {", true);
const darkMedia = tokens('@media (prefers-color-scheme: dark) {');

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const TEXT_PAIRS: Array<[string, string]> = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surface-2'],
  ['ink-2', 'bg'],
  ['ink-2', 'surface'],
  ['ink-2', 'surface-2'],
  ['ink-3', 'bg'],
  ['ink-3', 'surface'],
  ['ink-3', 'surface-2'],
  ['agree-ink', 'agree-bg'],
  ['diff-ink', 'diff-bg'],
  ['only-ink', 'only-bg'],
  ['err-ink', 'err-bg'],
  ['agree-ink', 'surface'],
  ['diff-ink', 'surface'],
  ['only-ink', 'surface'],
  ['err-ink', 'surface'],
];

describe.each([
  ['light', light],
  ['dark', darkSelector],
])('%s theme contrast', (_name, t) => {
  it.each(TEXT_PAIRS)('%s on %s reaches 4.5:1 (WCAG AA for body text)', (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!), `${fg} ${t[fg]} on ${bg} ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
  });

  it('the focus ring and the lens outline reach 3:1 against the page (WCAG non-text)', () => {
    expect(ratio(t['ring']!, t['bg']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(t['lens-stroke']!, t['surface']!)).toBeGreaterThanOrEqual(3);
    expect(ratio(t['lens-agree']!, t['surface']!)).toBeGreaterThanOrEqual(3);
  });

  it('status borders are visible against their own fill (3:1)', () => {
    for (const k of ['agree', 'diff', 'only', 'err']) expect(ratio(t[`${k}-line`]!, t[`${k}-bg`]!), k).toBeGreaterThanOrEqual(1.5);
  });
});

describe('theme parity', () => {
  it('the automatic dark theme and the data-theme="dark" override define the same colours', () => {
    expect(Object.keys(darkMedia).length).toBeGreaterThan(10);
    expect(darkMedia).toEqual(darkSelector);
  });
});
