#!/usr/bin/env node
/**
 * Checks the production build in dist/ for things that must never ship:
 *   - the development-only mock (scripted model answers and its banner),
 *   - an App Check debug token (if VITE_APPCHECK_DEBUG_TOKEN is set in this shell, its value must not be in the bundle),
 *   - missing sample documents.
 * Run after `npm run build`. Exits 1 and prints every problem it finds.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const problems = [];

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

try {
  await stat(dist);
} catch {
  console.error('dist/ does not exist. Run `npm run build` first.');
  process.exit(1);
}

const MOCK_MARKERS = ['MOCK MODE', 'scripted test data', 'mock-banner', 'Riverside Medical Center'];
const token = process.env.VITE_APPCHECK_DEBUG_TOKEN?.trim();
const TEXT = /\.(js|mjs|css|html|json|map|txt|svg)$/i;
let scanned = 0;

for await (const file of walk(dist)) {
  if (!TEXT.test(file)) continue;
  scanned += 1;
  const text = await readFile(file, 'utf8');
  const rel = file.slice(dist.length + 1);
  for (const m of MOCK_MARKERS) if (text.includes(m)) problems.push(`${rel} contains the development mock ("${m}")`);
  if (token && token.length >= 8 && text.includes(token)) problems.push(`${rel} contains the App Check debug token from VITE_APPCHECK_DEBUG_TOKEN`);
  if (/\.map$/i.test(file)) problems.push(`${rel} is a source map; do not publish source maps with the demo`);
}

for (const name of ['medical-bill.png', 'lease.png', 'insurance-denial.png']) {
  try {
    const s = await stat(join(dist, 'samples', name));
    if (s.size < 10_000) problems.push(`samples/${name} looks empty`);
  } catch {
    problems.push(`samples/${name} is missing from the build`);
  }
}

if (problems.length) {
  console.error(`dist check failed (${problems.length}):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`dist check passed: ${scanned} text files scanned, no mock code, no debug token, samples present.`);
