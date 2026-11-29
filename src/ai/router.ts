import { AppError, classifyError } from '../core/errors.js';
import { withBackoff, type BackoffOptions, type RetryInfo } from '../core/backoff.js';
import { estimateBytesOut } from '../core/payload.js';
import type { SchemaKey } from './schemas.js';

export type Where = 'device' | 'cloud';
export type CallKind = 'pass-a' | 'pass-b' | 'transcript' | 'questions';

/** One row of the Inference HUD. */
export interface CallRecord {
  id: number;
  at: number;
  kind: CallKind;
  label: string;
  /** Where the router asked for this call to run. */
  expected: Where;
  /** Where the SDK says it ran. Null until the call finishes. */
  source: Where | null;
  /** False when the SDK did not report a source and the requested side is assumed. */
  sourceReported: boolean;
  /** Time of the last attempt, in ms. */
  latencyMs: number;
  /** Wall time including retries and waits. */
  totalMs: number;
  /** Estimate of the AI request payload that left the device. Always 0 for on-device calls. */
  bytesOut: number;
  attempts: number;
  state: 'running' | 'ok' | 'failed';
  fellBack: boolean;
  /** A call that had to stay on the device was answered by the cloud, or the reverse. */
  violation: boolean;
  error: string | null;
}

export interface InlineImage {
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
}

/** What a model call hands back. `source` is null when the SDK did not say. */
export interface ModelReply {
  text: string;
  source: Where | null;
}

export interface ModelHandle {
  generate(parts: Array<string | InlineImage>): Promise<ModelReply>;
}

/** The seam between the router and the Firebase SDK. Tests plug in a fake; the app plugs in `firebaseBackend`. */
export interface ModelBackend {
  model(where: Where, schema: SchemaKey, withImage: boolean, cloudModel: string): ModelHandle;
  prepareDevice(cloudModel: string, onProgress?: (fraction: number) => void): Promise<void>;
}

export interface RunRequest {
  kind: CallKind;
  where: Where;
  label: string;
  schema: SchemaKey;
  prompt: string;
  image?: InlineImage;
  cloudModel: string;
  /** The Remote Config kill switch. */
  cloudEnabled: boolean;
  signal?: AbortSignal;
  onRetry?: (info: RetryInfo) => void;
}

export interface RunResult {
  text: string;
  record: CallRecord;
}

export interface Totals {
  device: number;
  cloud: number;
  failed: number;
  bytesOut: number;
}

export interface RouterOptions {
  backend: ModelBackend;
  now?: () => number;
  online?: () => boolean;
  backoff?: Pick<BackoffOptions, 'sleep' | 'delaysMs' | 'random'>;
  maxRecords?: number;
}

export interface Router {
  run(req: RunRequest): Promise<RunResult>;
  prepareDevice(cloudModel: string, onProgress?: (fraction: number) => void): Promise<void>;
  readonly calls: readonly CallRecord[];
  totals(): Totals;
  subscribe(listener: () => void): () => void;
}

const sideName = (w: Where) => (w === 'device' ? 'on-device' : 'cloud');

/**
 * The one place that decides where a call runs and the one place that records what happened.
 * Pass A is always `ONLY_ON_DEVICE` and Pass B always `ONLY_IN_CLOUD`: there is no automatic
 * fallback, because a quiet fallback of a private call to the cloud is exactly what this app must
 * never do. After each call the router checks the SDK's own `inferenceSource` against the side it
 * asked for and flags any mismatch.
 */
export function createRouter(opts: RouterOptions): Router {
  const now = opts.now ?? (() => performance.now());
  const online = opts.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const max = opts.maxRecords ?? 200;
  const calls: CallRecord[] = [];
  const listeners = new Set<() => void>();
  let seq = 0;
  const notify = () => {
    for (const l of [...listeners]) l();
  };

  async function run(req: RunRequest): Promise<RunResult> {
    const t0 = now();
    const rec: CallRecord = {
      id: ++seq,
      at: Date.now(),
      kind: req.kind,
      label: req.label,
      expected: req.where,
      source: null,
      sourceReported: true,
      latencyMs: 0,
      totalMs: 0,
      bytesOut: 0,
      attempts: 0,
      state: 'running',
      fellBack: false,
      violation: false,
      error: null,
    };
    calls.push(rec);
    if (calls.length > max) calls.splice(0, calls.length - max);
    notify();

    const wireBytes =
      req.where === 'cloud' ? estimateBytesOut([req.prompt], req.image ? [req.image.base64] : []) : 0;

    try {
      if (req.where === 'cloud') {
        if (!req.cloudEnabled) throw new AppError('killed', 'The cloud pass is switched off by Remote Config.');
        if (!online()) throw new AppError('offline', 'The device is offline.');
      }
      const handle = opts.backend.model(req.where, req.schema, Boolean(req.image), req.cloudModel);
      const parts: Array<string | InlineImage> = req.image ? [req.prompt, req.image] : [req.prompt];

      const attempt = async (n: number): Promise<ModelReply> => {
        rec.attempts = n;
        const a0 = now();
        try {
          const reply = await handle.generate(parts);
          rec.latencyMs = Math.round(now() - a0);
          rec.bytesOut += wireBytes;
          return reply;
        } catch (e) {
          rec.latencyMs = Math.round(now() - a0);
          // A refusal from the server means the request arrived. A failed fetch means it most likely did not.
          if (req.where === 'cloud' && classifyError(e).kind !== 'offline') rec.bytesOut += wireBytes;
          throw e;
        } finally {
          notify();
        }
      };

      const reply =
        req.where === 'cloud'
          ? await withBackoff(attempt, {
              ...opts.backoff,
              signal: req.signal,
              onRetry: (info) => {
                req.onRetry?.(info);
                notify();
              },
            })
          : await attempt(1);

      rec.sourceReported = reply.source !== null;
      rec.source = reply.source ?? req.where;
      rec.fellBack = rec.source !== req.where;
      rec.totalMs = Math.round(now() - t0);
      if (rec.fellBack) {
        rec.violation = true;
        rec.state = 'failed';
        // A device-only call answered by the cloud means the page was sent. Count it.
        if (req.where === 'device') rec.bytesOut = estimateBytesOut([req.prompt], req.image ? [req.image.base64] : []);
        rec.error = `Asked for ${sideName(req.where)}, but the SDK says it ran ${sideName(rec.source)}.`;
        throw new AppError('unknown', rec.error);
      }
      rec.state = 'ok';
      notify();
      return { text: reply.text, record: rec };
    } catch (e) {
      rec.totalMs = Math.round(now() - t0);
      if (rec.state === 'running') {
        rec.state = 'failed';
        rec.error = classifyError(e).title;
      }
      notify();
      throw e;
    }
  }

  return {
    run,
    prepareDevice: (cloudModel, onProgress) => opts.backend.prepareDevice(cloudModel, onProgress),
    get calls() {
      return calls;
    },
    totals() {
      const t: Totals = { device: 0, cloud: 0, failed: 0, bytesOut: 0 };
      for (const c of calls) {
        t.bytesOut += c.bytesOut;
        if (c.state === 'failed') t.failed += 1;
        else if (c.state === 'ok') t[c.source === 'cloud' ? 'cloud' : 'device'] += 1;
      }
      return t;
    },
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}
