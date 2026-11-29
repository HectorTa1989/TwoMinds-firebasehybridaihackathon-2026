import { classifyError, type Classified } from './errors.js';

/** Waits before retries 1, 2 and 3. Four attempts in total, then the person decides. */
export const DEFAULT_DELAYS_MS = [2000, 4000, 8000] as const;

export interface RetryInfo {
  /** The attempt that just failed, starting at 1. */
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  error: Classified;
}

export interface BackoffOptions {
  delaysMs?: readonly number[];
  onRetry?: (info: RetryInfo) => void;
  signal?: AbortSignal;
  /** Injectable for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

export const defaultSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** Adds up to +/-20% so many tabs do not retry in lockstep. */
export const jitter = (ms: number, random: () => number = Math.random): number => Math.round(ms * (0.8 + random() * 0.4));

/**
 * Runs `fn`, retrying only errors that are worth retrying. Anything else is thrown at once, so a
 * rejected App Check token does not sit through eight seconds of pointless waiting.
 */
export async function withBackoff<T>(fn: (attempt: number) => Promise<T>, opts: BackoffOptions = {}): Promise<T> {
  const delays = opts.delaysMs ?? DEFAULT_DELAYS_MS;
  const sleep = opts.sleep ?? defaultSleep;
  const maxAttempts = delays.length + 1;
  let last: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      return await fn(attempt);
    } catch (err) {
      last = err;
      if ((err as { name?: string } | null)?.name === 'AbortError') throw err;
      const info = classifyError(err);
      if (!info.retryable || attempt === maxAttempts) throw err;
      const delayMs = jitter(delays[attempt - 1]!, opts.random);
      opts.onRetry?.({ attempt, maxAttempts, delayMs, error: info });
      await sleep(delayMs, opts.signal);
    }
  }
  throw last;
}
