import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(n) ? [p] : [];
  });
}

describe('model output is never turned into markup', () => {
  const src = files(fileURLToPath(new URL('../src', import.meta.url)));

  it('finds the source files', () => {
    expect(src.length).toBeGreaterThan(30);
  });

  it('no source file assigns HTML, writes into the document, or evaluates strings', () => {
    const bad = /\.innerHTML\s*[+]?=|\.outerHTML\s*=|insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(|\beval\s*\(|new Function\s*\(/;
    const hits = src.filter((f) => bad.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
    expect(hits).toEqual([]);
  });
});
