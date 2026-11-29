import { describe, expect, it, vi } from 'vitest';
import { classifyError, AppError } from '../src/core/errors.js';
import { jitter, withBackoff } from '../src/core/backoff.js';

const instant = () => Promise.resolve();

describe('classifyError', () => {
  it.each([
    [new Error('Failed to fetch'), 'offline', true],
    [{ message: 'got status 429 Too Many Requests' }, 'rate', true],
    [{ message: 'quota exceeded for this project' }, 'rate', true],
    [{ message: '[503 ] The model is overloaded' }, 'server', true],
    [{ message: 'App Check token invalid' }, 'appcheck', false],
    [{ message: '403 Forbidden' }, 'appcheck', false],
    [{ message: 'AI Logic API has not been used in project' }, 'not-enabled', false],
    [{ message: 'Response was blocked due to SAFETY' }, 'safety', false],
    [{ message: 'The on-device model is not available' }, 'device-unavailable', false],
    [{ message: 'something odd' }, 'unknown', false],
  ])('%j -> %s', (err, kind, retryable) => {
    const c = classifyError(err);
    expect(c.kind).toBe(kind);
    expect(c.retryable).toBe(retryable);
  });

  it('trusts the kind of an AppError', () => {
    expect(classifyError(new AppError('killed', 'x')).kind).toBe('killed');
  });
});

describe('withBackoff', () => {
  it('returns at once on success', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(withBackoff(fn, { sleep: instant })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries retryable errors with 2s, 4s, 8s waits and then succeeds', async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(new Error('Failed to fetch')).mockRejectedValueOnce({ message: '503' }).mockResolvedValue('ok');
    const out = await withBackoff(fn, { sleep: (ms) => (delays.push(ms), instant()), random: () => 0.5 });
    expect(out).toBe('ok');
    expect(delays).toEqual([2000, 4000]);
  });

  it('gives up after four attempts and rethrows the last error', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const retries = vi.fn();
    await expect(withBackoff(fn, { sleep: instant, onRetry: retries })).rejects.toThrow('Failed to fetch');
    expect(fn).toHaveBeenCalledTimes(4);
    expect(retries).toHaveBeenCalledTimes(3);
    expect(retries.mock.calls[0]![0]).toMatchObject({ attempt: 1, maxAttempts: 4 });
  });

  it('does not retry an error that retrying cannot fix', async () => {
    const fn = vi.fn().mockRejectedValue({ message: 'App Check token invalid' });
    await expect(withBackoff(fn, { sleep: instant })).rejects.toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('stops when aborted', async () => {
    const ctl = new AbortController();
    const fn = vi.fn().mockImplementation(() => {
      ctl.abort();
      return Promise.reject(new Error('Failed to fetch'));
    });
    await expect(withBackoff(fn, { signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('jitter stays within 20%', () => {
    expect(jitter(1000, () => 0)).toBe(800);
    expect(jitter(1000, () => 1)).toBe(1200);
  });
});
