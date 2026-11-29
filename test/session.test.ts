import { describe, expect, it } from 'vitest';
import { createRouter, type ModelBackend, type Where } from '../src/ai/router.js';
import { resolveSettings } from '../src/core/rc.js';
import { Session, type PageInput } from '../src/state/session.js';

const instant = () => Promise.resolve();

const extraction = (total: number, extra: object = {}) =>
  JSON.stringify({
    documentType: 'medical_bill',
    parties: ['Jane Roe', 'Mercy General'],
    amounts: [
      { label: 'Patient responsibility', value: total, currency: 'USD', evidence: `Patient resp. ${total} for Jane Roe at Mercy General` },
      { label: 'Lab panel', value: 45, currency: 'USD', evidence: 'Lab panel 45.00' },
    ],
    dates: [{ label: 'Due date', isoDate: '2026-12-01', evidence: 'Due 12/01/2026' }],
    obligations: ['Pay by December 1'],
    redFlags: [],
    plainSummary: 'A bill for Jane Roe.',
    ...extra,
  });

interface Fakes {
  calls: Array<{ where: Where; schema: string; parts: unknown[] }>;
  failCloud?: () => Error | null;
  deviceTotal: number;
  cloudTotal: number;
  /** When set, the device answers extraction requests with exactly this text. */
  rawDevice?: string;
}

function make(over: { online?: boolean; ready?: boolean; settings?: Parameters<typeof resolveSettings>[0] } = {}) {
  const f: Fakes = { calls: [], deviceTotal: 1245, cloudTotal: 1215 };
  const backend: ModelBackend = {
    model: (where, schema) => ({
      async generate(parts) {
        f.calls.push({ where, schema, parts });
        if (where === 'cloud') {
          const err = f.failCloud?.();
          if (err) throw err;
        }
        if (schema === 'transcript') {
          return {
            text: JSON.stringify({ transcript: 'Jane Roe, 12 Oak Street. Account 0012345678. Total 1245.00', sensitive: [{ text: 'Jane Roe', kind: 'name' }] }),
            source: where,
          };
        }
        if (schema === 'questions') {
          return { text: JSON.stringify({ questions: [{ question: 'Please ask [PARTY 1] about the total.', why: 'It differs.' }], summary: 'Summary for [PARTY 2].' }), source: where };
        }
        if (where === 'device' && f.rawDevice !== undefined) return { text: f.rawDevice, source: where };
        return { text: extraction(where === 'device' ? f.deviceTotal : f.cloudTotal), source: where };
      },
    }),
    prepareDevice: async () => undefined,
  };
  let online = over.online ?? true;
  const router = createRouter({ backend, online: () => online, backoff: { sleep: instant } });
  const session = new Session({
    router,
    settings: () => resolveSettings(over.settings ?? {}),
    online: () => online,
    deviceReady: () => over.ready ?? true,
    cover: async (p) => ({ base64: 'COVERED'.padEnd(200, 'A'), mimeType: p.mime }),
  });
  return { session, router, f, setOnline: (v: boolean) => (online = v) };
}

const input = (n = 0): PageInput => ({ mime: 'image/png', width: 100, height: 100, base64: 'A'.repeat(4000 + n), previewUrl: 'data:,' });
async function load(session: Session, pages = 1) {
  session.begin('image', pages);
  for (let i = 0; i < pages; i += 1) await session.addPage(input(i));
  session.finishLoading();
}

describe('Pass A (acceptance: Wi-Fi off)', () => {
  it('produces a full on-device result with 0 bytes sent while offline, and marks the second opinion pending', async () => {
    const { session, router, f } = make({ online: false });
    await load(session);
    const page = session.store.get().pages[0]!;
    expect(page.a.status).toBe('done');
    expect(f.calls.every((c) => c.where === 'device')).toBe(true);
    expect(router.totals()).toEqual({ device: 1, cloud: 0, failed: 0, bytesOut: 0 });
    expect(router.calls[0]).toMatchObject({ source: 'device', bytesOut: 0 });
    expect(page.b.status).toBe('pending');
    expect(session.store.get().phase).toBe('ready');
  });

  it('reads pages one at a time and shows each result as it lands', async () => {
    const { session, f } = make();
    await load(session, 3);
    expect(f.calls.filter((c) => c.schema === 'extraction')).toHaveLength(3);
    expect(session.store.get().pages.map((p) => p.a.status)).toEqual(['done', 'done', 'done']);
  });

  it('keeps going when one page fails, and the page can be re-read', async () => {
    const { session, f } = make();
    let n = 0;
    const orig = f.calls.push.bind(f.calls);
    f.calls.push = (...x) => {
      if (++n === 2) throw new Error('The on-device model is not available');
      return orig(...x);
    };
    await load(session, 3);
    const s = session.store.get().pages.map((p) => p.a.status);
    expect(s).toEqual(['done', 'error', 'done']);
    f.calls.push = orig;
    await session.readPage(1);
    expect(session.store.get().pages[1]!.a.status).toBe('done');
  });

  it('does not read on device when the model is not ready, and offers cloud-only', async () => {
    const { session, f } = make({ ready: false });
    await load(session, 2);
    expect(f.calls).toHaveLength(0);
    expect(session.store.get().pages.map((p) => p.a.status)).toEqual(['idle', 'idle']);
    session.chooseCloudOnly();
    expect(session.store.get().pages.map((p) => p.a.status)).toEqual(['skipped', 'skipped']);
    expect(session.store.get().cloudOnly).toBe(true);
  });

  it('drops one invalid item and keeps the rest of the page', async () => {
    const { session, f } = make();
    f.deviceTotal = Number.NaN; // JSON.stringify(NaN) is null, so the amount fails validation
    await load(session);
    const a = session.store.get().pages[0]!.a;
    expect(a.status).toBe('done');
    expect(a.status === 'done' && a.dropped).toBe(1);
    expect(a.status === 'done' && a.value.amounts.map((x) => x.label)).toEqual(['Lab panel']);
  });

  it('an answer that is not JSON becomes a readable error on that page, not a crash', async () => {
    const { session, f } = make();
    f.rawDevice = 'Sorry, I cannot read this image.';
    await load(session);
    const a = session.store.get().pages[0]!.a;
    expect(a.status).toBe('error');
    expect(a.status === 'error' && a.error.kind).toBe('bad-output');
    f.rawDevice = undefined;
    await session.readPage(0);
    expect(session.store.get().pages[0]!.a.status).toBe('done');
  });

  it('reads each page once even when something else starts reading as soon as the page appears', async () => {
    // main.ts starts readAll() from a store subscription, which fires inside addPage.
    const { session, f } = make();
    let busy = false; // set before the call, exactly as main.ts does, because readAll updates the store too
    const runs: Array<Promise<void>> = [];
    session.store.subscribe(() => {
      if (busy || !session.store.get().pages.some((p) => p.a.status === 'idle')) return;
      busy = true;
      runs.push(session.readAll().finally(() => (busy = false)));
    });
    await load(session, 2);
    await Promise.all(runs);
    expect(f.calls.filter((c) => c.schema === 'extraction')).toHaveLength(2);
    expect(session.store.get().pages.map((p) => p.a.status)).toEqual(['done', 'done']);
  });
});

describe('Pass B (acceptance: after reconnecting and consenting)', () => {
  it('runs only from a plan, sends the image, and renders a Disagree on the differing amount', async () => {
    const { session, router, f, setOnline } = make({ online: false });
    await load(session);
    setOnline(true);
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    expect(f.calls.filter((c) => c.where === 'cloud')).toHaveLength(0); // building the plan sends nothing
    expect(plan.pages[0]!.image).not.toBeNull();
    await session.runPassB(plan);
    const page = session.store.get().pages[0]!;
    expect(page.b.status).toBe('done');
    const rec = session.reconciliation()!;
    const disagree = rec.pages[0]!.fields.filter((x) => x.status === 'disagree');
    expect(disagree).toHaveLength(1);
    expect(disagree[0]).toMatchObject({ kind: 'amount', title: 'Patient responsibility' });
    expect(disagree[0]!.device!.display).toBe('$1,245.00');
    expect(disagree[0]!.cloud!.display).toBe('$1,215.00');
    expect(router.totals().cloud).toBe(1);
    expect(router.totals().bytesOut).toBe(plan.totalBytes);
  });

  it('refuses a plan it did not build', async () => {
    const { session, f } = make();
    await load(session);
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await expect(session.runPassB({ ...plan })).rejects.toThrow(/Nothing was sent/);
    expect(f.calls.filter((c) => c.where === 'cloud')).toHaveLength(0);
  });

  it('the kill switch stops the cloud pass before anything is sent', async () => {
    const { session, f } = make({ settings: { cloud_pass_enabled: 'false' } });
    await load(session);
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await session.runPassB(plan);
    expect(session.store.get().pages[0]!.b.status).toBe('off');
    expect(f.calls.filter((c) => c.where === 'cloud')).toHaveLength(0);
  });

  it('keeps Pass A visible on a cloud error, then retries with the same approved payload', async () => {
    const { session, f } = make();
    await load(session);
    f.failCloud = () => ({ message: 'App Check token invalid' }) as Error;
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await session.runPassB(plan);
    let page = session.store.get().pages[0]!;
    expect(page.a.status).toBe('done');
    expect(page.b.status).toBe('error');
    f.failCloud = undefined;
    await session.retryPassB();
    page = session.store.get().pages[0]!;
    expect(page.b.status).toBe('done');
    const cloudCalls = f.calls.filter((c) => c.where === 'cloud');
    expect(cloudCalls).toHaveLength(2);
    expect(cloudCalls[0]!.parts).toEqual(cloudCalls[1]!.parts);
  });

  it('shows retry notices during backoff and succeeds on a later attempt', async () => {
    const { session, f } = make();
    await load(session);
    let n = 0;
    f.failCloud = () => (++n <= 2 ? ({ message: '[503 ] overloaded' } as Error) : null);
    const seen: Array<number | null> = [];
    session.store.subscribe(() => {
      const b = session.store.get().pages[0]!.b;
      if (b.status === 'running') seen.push(b.retry?.attempt ?? null);
    });
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await session.runPassB(plan);
    expect(session.store.get().pages[0]!.b.status).toBe('done');
    expect(seen).toContain(1);
    expect(seen).toContain(2);
  });

  it('going offline mid-send leaves the page pending, not failed', async () => {
    const { session, f } = make();
    await load(session, 2);
    f.failCloud = () => new Error('Failed to fetch');
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await session.runPassB(plan);
    expect(session.store.get().pages.map((p) => p.b.status)).toEqual(['pending', 'pending']);
  });

  it('stops after a hard failure instead of hammering every page', async () => {
    const { session, f } = make();
    await load(session, 3);
    f.failCloud = () => ({ message: '403 Forbidden' }) as Error;
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false });
    await session.runPassB(plan);
    expect(f.calls.filter((c) => c.where === 'cloud')).toHaveLength(1);
    expect(session.store.get().pages.map((p) => p.b.status)).toEqual(['error', 'error', 'error']);
  });

  it('image mode with cover boxes sends the covered bitmap, not the original', async () => {
    const { session, f } = make();
    await load(session);
    const plan = await session.buildPassBPlan({ mode: 'image', redact: false, covers: { 0: [{ x: 0, y: 0, w: 0.5, h: 0.1 }] } });
    expect(plan.pages[0]!.image!.base64.startsWith('COVERED')).toBe(true);
    await session.runPassB(plan);
    const sent = f.calls.find((c) => c.where === 'cloud')!.parts[1] as { base64: string };
    expect(sent.base64.startsWith('COVERED')).toBe(true);
  });
});

describe('Pass B in text mode', () => {
  it('transcribes on the device, redacts, and sends no raw name, address or account number', async () => {
    const { session, f } = make();
    await load(session);
    const plan = await session.buildPassBPlan({ mode: 'text', redact: true });
    expect(f.calls.filter((c) => c.schema === 'transcript').every((c) => c.where === 'device')).toBe(true);
    const sent = plan.pages[0]!.prompt;
    expect(sent).not.toMatch(/Jane Roe|0012345678|12 Oak Street/);
    expect(sent).toMatch(/\[NAME 1\]|\[PARTY 1\]/);
    expect(plan.pages[0]!.image).toBeNull();
    expect(plan.redactions).toMatch(/ID-like number/);
    await session.runPassB(plan);
    const cloud = f.calls.find((c) => c.where === 'cloud')!;
    expect(cloud.parts).toHaveLength(1);
    expect(String(cloud.parts[0])).not.toMatch(/Jane Roe|0012345678/);
  });

  it('with redaction off, the payload is the transcript as read', async () => {
    const { session } = make();
    await load(session);
    const plan = await session.buildPassBPlan({ mode: 'text', redact: false });
    expect(plan.pages[0]!.text).toContain('Jane Roe');
    expect(plan.redactions).toBeNull();
  });
});

describe('call 2: questions and summary', () => {
  async function ready() {
    const m = make();
    await load(m.session);
    const plan = await m.session.buildPassBPlan({ mode: 'image', redact: false });
    await m.session.runPassB(plan);
    return m;
  }

  it('needs both readings first', async () => {
    const { session } = make();
    await load(session);
    expect(() => session.planQuestions({ redact: true, where: 'cloud' })).toThrow();
  });

  it('shows the exact request, redacts it, and restores placeholders in the answer', async () => {
    const { session, f } = await ready();
    const plan = session.planQuestions({ redact: true, where: 'cloud' });
    expect(plan.prompt).not.toMatch(/Jane Roe|Mercy General/);
    expect(plan.prompt).toContain('Patient responsibility');
    expect(plan.bytesOut).toBeGreaterThan(100);
    await session.runQuestions(plan, 'cloud');
    const q = session.store.get().questions;
    expect(q.status).toBe('done');
    if (q.status === 'done') {
      expect(q.value.questions[0]!.question).toContain('Mercy General');
      expect(q.value.summary).toContain('Jane Roe');
    }
    expect(f.calls.filter((c) => c.schema === 'questions')).toHaveLength(1);
  });

  it('can be written on this device with 0 bytes out', async () => {
    const { session, router } = await ready();
    const before = router.totals().bytesOut;
    const plan = session.planQuestions({ redact: true, where: 'device' });
    expect(plan.bytesOut).toBe(0);
    await session.runQuestions(plan, 'device');
    expect(router.totals().bytesOut).toBe(before);
    expect(router.calls.at(-1)).toMatchObject({ kind: 'questions', source: 'device' });
  });

  it('will not run a request that was not shown', async () => {
    const { session, f } = await ready();
    const plan = session.planQuestions({ redact: true, where: 'cloud' });
    await expect(session.runQuestions({ ...plan }, 'cloud')).rejects.toThrow(/Nothing was sent/);
    await expect(session.runQuestions(plan, 'device')).rejects.toThrow(/Nothing was sent/);
    expect(f.calls.filter((c) => c.schema === 'questions')).toHaveLength(0);
  });
});

describe('documents', () => {
  it('a new document invalidates work still running for the old one', async () => {
    const { session } = make();
    session.begin('image', 1);
    const p = session.addPage(input());
    session.begin('image', 1);
    await p;
    expect(session.store.get().pages).toHaveLength(0);
  });

  it('limits pages and says how many were left out', () => {
    const { session } = make();
    session.begin('pdf', 20);
    expect(session.store.get().skippedPages).toBe(8);
  });

  it('save is allowed only when every page was read on the device, and stores no image data', async () => {
    const { session } = make({ ready: false });
    await load(session);
    expect(session.canSave().ok).toBe(false);
    const ok = make();
    await load(ok.session);
    expect(ok.session.canSave()).toEqual({ ok: true });
    expect(JSON.stringify(ok.session.saveInput(false))).not.toMatch(/AAAA/);
  });
});
