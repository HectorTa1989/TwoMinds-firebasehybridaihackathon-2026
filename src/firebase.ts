import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import { fetchAndActivate, getRemoteConfig, getValue, type RemoteConfig } from 'firebase/remote-config';
import { rcDefaults, resolveSettings, RC_KEYS, type Settings } from './core/rc.js';
import type { AppConfig, FirebaseWebConfig } from './config.js';

export type StepStatus = 'ok' | 'skipped' | 'failed';

export interface FirebaseStatus {
  appCheck: StepStatus;
  auth: StepStatus;
  remoteConfig: StepStatus;
  /** Plain reasons for anything that degraded, shown in Judge Mode and the HUD. */
  notes: string[];
}

export interface Services {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  ai: AI;
  rc: RemoteConfig;
  settings: Settings;
  status: FirebaseStatus;
}

const withTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function setupAppCheck(app: FirebaseApp, config: AppConfig, status: FirebaseStatus): void {
  const isDev = import.meta.env.DEV;
  if (isDev) {
    // Debug provider for local development. With `true` the SDK mints a token and prints it to the
    // console once; register it under App Check -> Apps -> Manage debug tokens. A token you already
    // registered is read from the environment. Neither is ever written into source control.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      config.appCheckDebugToken ?? true;
  }
  if (!config.recaptchaSiteKey && !isDev) {
    status.appCheck = 'skipped';
    status.notes.push('App Check is off: set VITE_RECAPTCHA_SITE_KEY. If enforcement is on, requests will be rejected.');
    return;
  }
  try {
    initializeAppCheck(app, {
      // In development the debug token above replaces the reCAPTCHA exchange, so the key is a stand-in.
      provider: new ReCaptchaEnterpriseProvider(config.recaptchaSiteKey ?? 'debug-mode-placeholder'),
      isTokenAutoRefreshEnabled: true,
    });
    status.appCheck = 'ok';
  } catch (e) {
    status.appCheck = 'failed';
    status.notes.push(`App Check could not start: ${message(e)}`);
  }
}

export function readRemoteSettings(rc: RemoteConfig, fallbackModel: string): Settings {
  const get = (key: string) => getValue(rc, key).asString();
  return resolveSettings(
    {
      [RC_KEYS.tolerance]: get(RC_KEYS.tolerance),
      [RC_KEYS.promptVersion]: get(RC_KEYS.promptVersion),
      [RC_KEYS.cloudModel]: get(RC_KEYS.cloudModel),
      [RC_KEYS.cloudEnabled]: get(RC_KEYS.cloudEnabled),
    },
    fallbackModel,
  );
}

/**
 * Starts Firebase and everything the app needs before the first request. Every step may fail on
 * its own: the app still renders, and `status.notes` says what degraded and why.
 */
export async function initFirebase(fb: FirebaseWebConfig, config: AppConfig): Promise<Services> {
  const status: FirebaseStatus = { appCheck: 'skipped', auth: 'skipped', remoteConfig: 'skipped', notes: [] };
  const app = initializeApp(fb);
  setupAppCheck(app, config, status);

  const auth = getAuth(app);
  const db = getFirestore(app);
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const rc = getRemoteConfig(app);
  rc.settings.minimumFetchIntervalMillis = config.rcMinFetchMs;
  rc.defaultConfig = rcDefaults(config.cloudModel);

  const [authResult, rcResult] = await Promise.allSettled([
    auth.currentUser ? Promise.resolve(auth.currentUser) : withTimeout(signInAnonymously(auth).then((c) => c.user), 6000, 'Anonymous sign-in'),
    withTimeout(fetchAndActivate(rc), 4000, 'Remote Config fetch'),
  ]);

  if (authResult.status === 'fulfilled') status.auth = 'ok';
  else {
    status.auth = 'failed';
    const code = (authResult.reason as { code?: string } | null)?.code ?? '';
    status.notes.push(
      code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation'
        ? 'Saving is off: anonymous sign-in is turned off. Enable Anonymous in Firebase Authentication.'
        : code === 'auth/network-request-failed'
          ? 'Saving is off for now: Firebase Authentication could not be reached.'
          : `Saving is off: sign-in failed (${code || message(authResult.reason)}).`,
    );
  }
  if (rcResult.status === 'fulfilled') status.remoteConfig = 'ok';
  else {
    status.remoteConfig = 'failed';
    status.notes.push(`Using built-in settings: ${message(rcResult.reason)}`);
  }

  return { app, auth, db, ai, rc, settings: readRemoteSettings(rc, config.cloudModel), status };
}

/** Pulls fresh Remote Config values. Honors the minimum fetch interval, so calling it often is cheap. */
export async function refreshSettings(s: Services, fallbackModel: string): Promise<Settings> {
  try {
    await withTimeout(fetchAndActivate(s.rc), 4000, 'Remote Config fetch');
    s.status.remoteConfig = 'ok';
  } catch {
    /* keep the last known settings */
  }
  s.settings = readRemoteSettings(s.rc, fallbackModel);
  return s.settings;
}

// ---- accounts ---------------------------------------------------------------------------------

export type SignInOutcome = { user: User; merged: boolean; switchedAccount: boolean };

/**
 * Upgrades the anonymous session to a Google account so history follows the person. If that Google
 * account already exists in this project, the anonymous account cannot be merged into it: the
 * person is signed in to the existing account instead, and the anonymous history stays behind. The
 * outcome says which happened so the UI can tell them.
 */
export async function upgradeToGoogle(auth: Auth): Promise<SignInOutcome> {
  const provider = new GoogleAuthProvider();
  const current = auth.currentUser;
  try {
    if (current?.isAnonymous) {
      const r = await linkWithPopup(current, provider);
      return { user: r.user, merged: true, switchedAccount: false };
    }
    const r = await signInWithPopup(auth, provider);
    return { user: r.user, merged: false, switchedAccount: false };
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'auth/credential-already-in-use') {
      const credential = GoogleAuthProvider.credentialFromError(e as never);
      if (credential) {
        const r = await signInWithCredential(auth, credential);
        return { user: r.user, merged: false, switchedAccount: true };
      }
    }
    throw e;
  }
}

/** Signing out returns to a fresh anonymous session so the app keeps working. */
export async function signOutToAnonymous(auth: Auth): Promise<void> {
  await signOut(auth);
  await signInAnonymously(auth);
}

export function describeAuthError(e: unknown): string {
  const code = (e as { code?: string } | null)?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'Sign-in was cancelled.';
  if (code === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  if (code === 'auth/operation-not-allowed') return 'Google sign-in is not enabled for this project. Enable it in Firebase Authentication.';
  if (code === 'auth/unauthorized-domain') return 'This domain is not authorized for sign-in. Add it under Authentication, Settings, Authorized domains.';
  if (code === 'auth/network-request-failed') return 'Could not reach Google. Check your connection.';
  return `Sign-in failed${code ? ` (${code})` : ''}.`;
}
