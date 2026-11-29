export type ErrorKind =
  | 'offline'
  | 'rate'
  | 'server'
  | 'appcheck'
  | 'not-enabled'
  | 'device-unavailable'
  | 'safety'
  | 'bad-output'
  | 'killed'
  | 'input'
  | 'unknown';

/** An error this app raises itself, so the UI does not have to guess from message text. */
export class AppError extends Error {
  readonly kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = 'AppError';
    this.kind = kind;
  }
}

export interface Classified {
  kind: ErrorKind;
  retryable: boolean;
  title: string;
  hint: string;
}

const TEXT: Record<ErrorKind, Omit<Classified, 'kind'>> = {
  offline: {
    retryable: true,
    title: 'No internet connection.',
    hint: 'The on-device result is still here. The second opinion waits until you are back online.',
  },
  rate: {
    retryable: true,
    title: 'The cloud model is busy or over its quota.',
    hint: 'Trying again shortly. The on-device result is unaffected.',
  },
  server: {
    retryable: true,
    title: 'The cloud model had a temporary problem.',
    hint: 'Trying again shortly. The on-device result is unaffected.',
  },
  appcheck: {
    retryable: false,
    title: 'The request was rejected by App Check.',
    hint: 'In development, register the debug token printed in the browser console. In production, set VITE_RECAPTCHA_SITE_KEY.',
  },
  'not-enabled': {
    retryable: false,
    title: 'Firebase AI Logic is not enabled for this project.',
    hint: 'Open the Firebase console, go to AI Logic, choose Get started, then try again.',
  },
  'device-unavailable': {
    retryable: false,
    title: 'The on-device model is not ready.',
    hint: 'Use Prepare on-device AI first, or continue with the cloud model alone.',
  },
  safety: {
    retryable: false,
    title: 'The model declined to read this page.',
    hint: 'Try a clearer photo, or a different page.',
  },
  'bad-output': {
    retryable: false,
    title: 'The model answered in a form this app could not use.',
    hint: 'Run the page again. If it keeps happening, switch the prompt version in Remote Config.',
  },
  killed: {
    retryable: false,
    title: 'The cloud pass is switched off.',
    hint: 'The app owner has paused it with a Remote Config setting. Your on-device result is complete.',
  },
  input: {
    retryable: false,
    title: 'This file cannot be read.',
    hint: 'Use a JPEG, PNG or PDF.',
  },
  unknown: {
    retryable: false,
    title: 'Something went wrong.',
    hint: 'Try again.',
  },
};

export function classifyError(err: unknown): Classified {
  if (err instanceof AppError) {
    const base = TEXT[err.kind];
    return { kind: err.kind, ...base, hint: err.kind === 'unknown' ? err.message.slice(0, 200) || base.hint : base.hint };
  }
  const e = err as { code?: unknown; message?: unknown; status?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code.toLowerCase() : '';
  const msg = (typeof e?.message === 'string' ? e.message : String(err)).toLowerCase();
  const status = typeof e?.status === 'number' ? e.status : Number(/\b([45]\d{2})\b/.exec(msg)?.[1] ?? 0);
  const has = (...needles: string[]) => needles.some((n) => msg.includes(n) || code.includes(n));

  let kind: ErrorKind = 'unknown';
  if (has('api-not-enabled', 'has not been used', 'api has not been', 'service_disabled')) kind = 'not-enabled';
  else if (has('app check', 'appcheck', 'app-check') || status === 401 || status === 403 || has('permission-denied')) kind = 'appcheck';
  else if (has('only_on_device', 'languagemodel', 'prompt api', 'on-device model', 'on device model', 'model is not available', 'downloadable')) kind = 'device-unavailable';
  else if (has('safety', 'blocked', 'prohibited', 'recitation')) kind = 'safety';
  else if (status === 429 || has('quota', 'resource-exhausted', 'rate limit', 'too many requests')) kind = 'rate';
  else if (status >= 500 || has('unavailable', 'overloaded', 'deadline', 'internal')) kind = 'server';
  else if (has('failed to fetch', 'network', 'offline', 'fetch-error', 'load failed')) kind = 'offline';

  return { kind, ...TEXT[kind], hint: kind === 'unknown' && typeof e?.message === 'string' && e.message ? e.message.slice(0, 200) : TEXT[kind].hint };
}
