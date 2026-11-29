import { chromium } from 'file:///D:/Hackathon/Firebase%20Hybrid%20AI/Deadzone/node_modules/playwright/index.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.DEMO_URL || 'http://127.0.0.1:5176/';
const out = resolve('demo/video/capture-live');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await context.newPage();
page.on('pageerror', (err) => console.error('page:', err.message));
const frames = [];
async function snap(name, selector) {
  if (selector) await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, `${name}.png`) });
  frames.push({ name });
  console.log('captured', name);
}

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.hero h1').waitFor();
  await snap('01-home', '.hero h1');

  await page.getByRole('link', { name: 'Judge Mode' }).click();
  await page.getByRole('heading', { name: 'Judge Mode' }).waitFor();
  await page.getByText('LanguageModel.availability() says: unavailable').waitFor();
  await snap('02-judge', 'main');

  await page.getByRole('button', { name: 'Medical bill' }).click();
  await page.getByRole('button', { name: 'Continue with the cloud model only' }).waitFor();
  await page.getByRole('button', { name: 'Continue with the cloud model only' }).click();
  await page.getByRole('heading', { name: 'Read by the cloud model only' }).waitFor();
  await snap('03-cloud-only', '.summary');

  await page.getByRole('button', { name: 'Send to the cloud model (unverified)' }).click();
  await page.getByRole('heading', { name: 'Review what leaves this device' }).waitFor();
  const send = page.locator('.sheet-foot button.btn-primary');
  await send.waitFor({ state: 'visible' });
  await snap('04-consent', '.sheet-head');

  await send.click();
  await page.getByText('Second opinion in').waitFor({ timeout: 120_000 });
  await page.getByRole('heading', { name: 'Medical bill' }).waitFor();
  await snap('05-result', '.summary');
  await page.getByRole('heading', { name: 'Worth a second look' }).scrollIntoViewIfNeeded();
  await snap('06-details', '.card.page');
  await page.locator('.hud-bar').click();
  await snap('07-hud', '.hud');

  const visible = await page.locator('body').innerText();
  if (!visible.includes('1 cloud call') || !visible.includes('0 device calls')) throw new Error('Expected live cloud HUD counters missing');
  if (visible.includes('Mock Mode') || visible.includes('MOCK MODE')) throw new Error('Mock marker visible');
  await writeFile(resolve(out, 'manifest.json'), JSON.stringify({ frames, hud: visible.match(/0 device calls[^\n]*/)?.[0] || '', mode: 'live-cloud' }, null, 2));
  console.log('Verified live cloud result:', visible.match(/0 device calls[^\n]*/)?.[0] || '');
} finally {
  await browser.close();
}
