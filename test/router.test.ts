import { describe, expect, it, vi } from 'vitest';
import { createRouter, type ModelBackend, type ModelHandle, type ModelReply, type RunRequest, type Where } from '../src/ai/router.js';

const instant = () => Promise.resolve();

function backend(impl: (where: Where, parts: unknown[]) => Promise<ModelReply>): ModelBackend & { built: Array<[Where, string, boolean, string]> } {
  const built: Array<[Where, string, boolean, string]> = [];
  return {
    built,
    model(where, schema, withImage, cloudModel): ModelHandle {
      built.push([where, schema, withImage, cloudModel]);
      return { generate: (parts) => impl(where, parts) };
    },
    prepareDevice: vi.fn().mockResolvedValue(undefined),
  };
}

const base = (over: Partial<RunRequest> = {}): RunRequest => ({
  kind: 'pass-a',
  where: 'device',
  label: 'Pass A · page 1',
  schema: 'extraction',
  prompt: 'read this',
  cloudModel: 'gemini-test',
  cloudEnabled: true,
  ...over,
});
const img = { base64: 'A'.repeat(1000), mimeType: 'image/jpeg' as const };

describe('router: on-device calls', () => {
  it('records source, latency and exactly 0 bytes out', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'device' })), online: () => false });
    const out = await r.run(base({ image: img }));
    expect(out.record).toMatchObject({ expected: 'device', source: 'device', bytesOut: 0, state: 'ok', fellBack: false, violation: false, attempts: 1 });
    expect(r.totals()).toEqual({ device: 1, cloud: 0, failed: 0, bytesOut: 0 });
  });

  it('works with the network off and never touches the cloud kill switch', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'device' })), online: () => false });
    await expect(r.run(base({ cloudEnabled: false }))).resolves.toBeTruthy();
  });

  it('does not retry a device failure and keeps the error readable', async () => {
    const impl = vi.fn().mockRejectedValue(new Error('The on-device model is not available'));
    const r = createRouter({ backend: backend(impl) });
    await expect(r.run(base())).rejects.toThrow();
    expect(impl).toHaveBeenCalledTimes(1);
    expect(r.calls[0]).toMatchObject({ state: 'failed', bytesOut: 0, error: 'The on-device model is not ready.' });
  });

  it('flags a device-only call that the SDK says ran in the cloud, and counts the bytes', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'cloud' })) });
    await expect(r.run(base({ image: img }))).rejects.toThrow(/ran cloud/);
    const rec = r.calls[0]!;
    expect(rec).toMatchObject({ violation: true, fellBack: true, state: 'failed' });
    expect(rec.bytesOut).toBeGreaterThan(1000);
  });

  it('assumes the requested side when the SDK does not report one, and says so', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: null })) });
    const out = await r.run(base());
    expect(out.record).toMatchObject({ source: 'device', sourceReported: false, violation: false });
  });
});

describe('router: cloud calls', () => {
  it('counts the prompt and the base64 image as bytes out', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'cloud' })), online: () => true });
    const out = await r.run(base({ where: 'cloud', kind: 'pass-b', image: img }));
    expect(out.record.bytesOut).toBe('read this'.length + 1000);
    expect(out.record).toMatchObject({ source: 'cloud', state: 'ok' });
  });

  it('refuses at once, with 0 bytes, when the kill switch is off', async () => {
    const impl = vi.fn();
    const r = createRouter({ backend: backend(impl), online: () => true });
    await expect(r.run(base({ where: 'cloud', cloudEnabled: false }))).rejects.toMatchObject({ kind: 'killed' });
    expect(impl).not.toHaveBeenCalled();
    expect(r.calls[0]).toMatchObject({ bytesOut: 0, state: 'failed' });
  });

  it('does not attempt a request while offline', async () => {
    const impl = vi.fn();
    const r = createRouter({ backend: backend(impl), online: () => false });
    await expect(r.run(base({ where: 'cloud' }))).rejects.toMatchObject({ kind: 'offline' });
    expect(impl).not.toHaveBeenCalled();
    expect(r.calls[0]!.bytesOut).toBe(0);
  });

  it('retries with backoff, reports each retry, and counts bytes only for attempts that reached the server', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce({ message: '[503 ] overloaded' })
      .mockResolvedValue({ text: '{}', source: 'cloud' });
    const retries = vi.fn();
    const r = createRouter({ backend: backend(impl), online: () => true, backoff: { sleep: instant, random: () => 0.5 } });
    const out = await r.run(base({ where: 'cloud', kind: 'pass-b', image: img, onRetry: retries }));
    expect(out.record.attempts).toBe(3);
    expect(retries).toHaveBeenCalledTimes(2);
    // attempt 1: fetch failure (not counted); attempt 2: server 503 (counted); attempt 3: ok (counted)
    expect(out.record.bytesOut).toBe(2 * ('read this'.length + 1000));
  });

  it('gives up after four attempts and leaves the record failed', async () => {
    const impl = vi.fn().mockRejectedValue({ message: '429 quota' });
    const r = createRouter({ backend: backend(impl), online: () => true, backoff: { sleep: instant } });
    await expect(r.run(base({ where: 'cloud' }))).rejects.toBeTruthy();
    expect(impl).toHaveBeenCalledTimes(4);
    expect(r.calls[0]).toMatchObject({ state: 'failed', attempts: 4 });
  });

  it('passes the cloud model name and the right schema to the backend', async () => {
    const b = backend(async () => ({ text: '{}', source: 'cloud' }));
    const r = createRouter({ backend: b, online: () => true });
    await r.run(base({ where: 'cloud', schema: 'questions', cloudModel: 'my-model' }));
    expect(b.built[0]).toEqual(['cloud', 'questions', false, 'my-model']);
  });
});

describe('router: HUD feed', () => {
  it('notifies subscribers while a call runs and when it ends, and can unsubscribe', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'device' })) });
    const l = vi.fn();
    const off = r.subscribe(l);
    await r.run(base());
    const n = l.mock.calls.length;
    expect(n).toBeGreaterThanOrEqual(2);
    off();
    await r.run(base());
    expect(l.mock.calls.length).toBe(n);
  });

  it('keeps only the most recent records', async () => {
    const r = createRouter({ backend: backend(async () => ({ text: '{}', source: 'device' })), maxRecords: 3 });
    for (let i = 0; i < 5; i += 1) await r.run(base({ label: `c${i}` }));
    expect(r.calls.map((c) => c.label)).toEqual(['c2', 'c3', 'c4']);
  });

  it('totals count successes by side and failures separately', async () => {
    let n = 0;
    const r = createRouter({
      backend: backend(async (w) => {
        if (++n === 3) throw new Error('boom');
        return { text: '{}', source: w };
      }),
      online: () => true,
      backoff: { sleep: instant },
    });
    await r.run(base());
    await r.run(base({ where: 'cloud', image: img }));
    await r.run(base()).catch(() => undefined);
    const t = r.totals();
    expect(t).toMatchObject({ device: 1, cloud: 1, failed: 1 });
    expect(t.bytesOut).toBe('read this'.length + 1000);
  });
});
