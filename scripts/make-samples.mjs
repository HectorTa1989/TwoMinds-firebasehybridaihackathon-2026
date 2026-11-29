#!/usr/bin/env node
/**
 * Regenerates the three synthetic sample documents in public/samples/.
 *
 * You only need this if you change a template: the PNGs are committed. It needs Playwright and a
 * Chromium build, which are not project dependencies:
 *
 *   npm i --no-save playwright && npx playwright install chromium && node scripts/make-samples.mjs
 *
 * The documents are invented. Each says so twice on the page. They carry hard-to-read details on
 * purpose (a smudged digit, a pen-corrected amount, a coffee-stained figure, a repeated line).
 * Nothing here records or assumes what any model will make of them.
 */
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const font = async (rel) => `data:font/woff2;base64,${(await readFile(join(root, 'node_modules', rel))).toString('base64')}`;
const vars = {
  SERIF: await font('@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2'),
  SERIF_ITALIC: await font('@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-italic.woff2'),
  HAND: await font('@fontsource/caveat/files/caveat-latin-700-normal.woff2'),
};

const common = await readFile(join(root, 'scripts/samples/_common.css'), 'utf8');
const names = ['medical-bill', 'lease', 'insurance-denial'];
const out = join(root, 'public/samples');
await mkdir(out, { recursive: true });
const tmp = await mkdtemp(join(tmpdir(), 'twominds-samples-'));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 1040 }, deviceScaleFactor: 1.35 });
for (const name of names) {
  let html = await readFile(join(root, `scripts/samples/${name}.html`), 'utf8');
  html = html.replace('{{COMMON}}', common);
  for (const [k, v] of Object.entries(vars)) html = html.split(`{{${k}}}`).join(v);
  const file = join(tmp, `${name}.html`);
  await writeFile(file, html);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, `${name}.png`), clip: { x: 0, y: 0, width: 800, height: 1040 } });
  console.log('wrote', `public/samples/${name}.png`);
}
await browser.close();
