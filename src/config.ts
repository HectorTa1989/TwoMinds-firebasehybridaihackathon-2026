import { DEFAULT_CLOUD_MODEL } from './core/rc.js';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  appId: string;
  messagingSenderId?: string;
  storageBucket?: string;
}

export interface AppConfig {
  firebase: FirebaseWebConfig | null;
  /** Names missing from the Firebase config, for the setup screen. */
  missing: string[];
  /** Fallback when Remote Config has no `cloud_model`. */
  cloudModel: string;
  recaptchaSiteKey: string | null;
  /** Development only. Read from the environment, never committed. */
  appCheckDebugToken: string | null;
  rcMinFetchMs: number;
}

type Env = Record<string, string | undefined>;

const clean = (v: string | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};

/** Reads Vite env vars (or any plain object, for tests). Never throws. */
export function readConfig(env: Env): AppConfig {
  const required: Array<[string, string | null]> = [
    ['VITE_FIREBASE_API_KEY', clean(env.VITE_FIREBASE_API_KEY)],
    ['VITE_FIREBASE_PROJECT_ID', clean(env.VITE_FIREBASE_PROJECT_ID)],
    ['VITE_FIREBASE_APP_ID', clean(env.VITE_FIREBASE_APP_ID)],
  ];
  const missing = required.filter(([, v]) => v === null).map(([k]) => k);
  const minFetch = Number(env.VITE_RC_MIN_FETCH_MS);
  return {
    firebase:
      missing.length === 0
        ? {
            apiKey: required[0]![1]!,
            projectId: required[1]![1]!,
            appId: required[2]![1]!,
            authDomain: clean(env.VITE_FIREBASE_AUTH_DOMAIN) ?? undefined,
            messagingSenderId: clean(env.VITE_FIREBASE_MESSAGING_SENDER_ID) ?? undefined,
            storageBucket: clean(env.VITE_FIREBASE_STORAGE_BUCKET) ?? undefined,
          }
        : null,
    missing,
    cloudModel: clean(env.VITE_CLOUD_MODEL) ?? DEFAULT_CLOUD_MODEL,
    recaptchaSiteKey: clean(env.VITE_RECAPTCHA_SITE_KEY),
    appCheckDebugToken: clean(env.VITE_APPCHECK_DEBUG_TOKEN),
    rcMinFetchMs: Number.isFinite(minFetch) && minFetch >= 0 ? minFetch : 60_000,
  };
}
