import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import './ui/styles.css';
import { onAuthStateChanged } from 'firebase/auth';
import { firebaseBackend } from './ai/backend.js';
import { checkDevice } from './ai/device.js';
import { createRouter, type ModelBackend } from './ai/router.js';
import { readConfig } from './config.js';
import { AppError, classifyError } from './core/errors.js';
import { resolveSettings, type Settings } from './core/rc.js';
import { deleteAllAnalyses, deleteAnalysis, listAnalyses, saveAnalysis } from './data.js';
import { describeAuthError, initFirebase, refreshSettings, signOutToAnonymous, upgradeToGoogle, type Services } from './firebase.js';
import { coverPage } from './pdf/image.js';
import { loadFile } from './pdf/load.js';
import { Session } from './state/session.js';
import { sampleBlob } from './samples.js';
import { warmUp } from './warm.js';
import type { Actions } from './ui/actions.js';
import { mountApp } from './ui/app.js';
import { createContext, type MockControls, type View } from './ui/context.js';
import { openPassBConsent, openQuestionsConsent } from './ui/consent.js';
import type { HistoryActions } from './ui/history.js';
import type { DeviceAvailability } from './ai/device.js';

async function boot(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;
  // Each variable is named on purpose. Passing the whole `import.meta.env` would make Vite copy every
  // VITE_* value in the build environment into the bundle, including a debug token. The token is
  // read only in development builds, where `import.meta.env.DEV` lets the build drop it from production.
  const config = readConfig({
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_RECAPTCHA_SITE_KEY: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
    VITE_APPCHECK_DEBUG_TOKEN: import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined,
    VITE_CLOUD_MODEL: import.meta.env.VITE_CLOUD_MODEL,
    VITE_RC_MIN_FETCH_MS: import.meta.env.VITE_RC_MIN_FETCH_MS,
  });
  const notes: string[] = [];

  // ---- development-only mock (stripped from production builds) -----------------------------
  let backend: ModelBackend | null = null;
  let mockControls: MockControls | null = null;
  let mockPanel: ((ctx: import('./ui/context.js').AppContext) => HTMLElement) | null = null;
  let mockDevice: (() => Promise<DeviceAvailability>) | null = null;
  let mockPrepare: ((cb: (f: number) => void, set: (a: DeviceAvailability) => void) => Promise<void>) | null = null;
  if (import.meta.env.DEV) {
    if (new URLSearchParams(location.search).has('mock')) {
      const m = await import('./mock/mock.js');
      const mock = m.createMock();
      backend = mock.backend;
      mockControls = mock.controls;
      mockPanel = mock.panel;
      mockDevice = mock.checkDevice;
      mockPrepare = mock.prepare;
    }
  }

  // ---- Firebase --------------------------------------------------------------------------------
  let services: Services | null = null;
  if (!mockControls && config.firebase) {
    try {
      services = await initFirebase(config.firebase, config);
    } catch (e) {
      notes.push(`Firebase could not start: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (services) notes.push(...services.status.notes);

  let settings: Settings = services?.settings ?? resolveSettings({}, config.cloudModel);
  const getSettings = () => settings;

  const noBackend: ModelBackend = {
    model: () => ({ generate: () => Promise.reject(new AppError('not-enabled', 'No Firebase project is configured.')) }),
    prepareDevice: () => Promise.reject(new AppError('not-enabled', 'No Firebase project is configured.')),
  };
  const router = createRouter({ backend: backend ?? (services ? firebaseBackend(services.ai) : noBackend) });

  // The context exists before the session so the session can ask it about the network and the device.
  let ctxRef: ReturnType<typeof createContext> | null = null;
  const session = new Session({
    router,
    settings: getSettings,
    online: () => ctxRef?.online ?? navigator.onLine,
    deviceReady: () => ctxRef?.device.availability === 'available',
    cover: (page, boxes) => coverPage(page.base64, page.mime, boxes),
  });

  const ctx = createContext({
    config,
    services,
    router,
    session,
    settings: getSettings,
    mock: mockControls,
    notes,
    prepare: async (onProgress) => {
      if (mockPrepare) return mockPrepare(onProgress, (a) => ((ctxRef!.device.availability = a), ctxRef!.changed()));
      return router.prepareDevice(getSettings().cloudModel, onProgress);
    },
    checkDevice: mockDevice ?? checkDevice,
  });
  ctxRef = ctx;
  if (mockPanel) ctx.mockPanel = () => mockPanel!(ctx);

  // ---- accounts --------------------------------------------------------------------------------
  if (services) {
    onAuthStateChanged(services.auth, (u) => {
      ctx.account = { ...ctx.account, signedIn: !!u, anonymous: u?.isAnonymous ?? true, email: u?.email ?? null, busy: false };
      ctx.history = { ...ctx.history, status: 'idle', items: [], openId: null };
      if (ctx.view === 'history') void historyActions.reload();
      ctx.changed();
    });
  }

  // ---- history ---------------------------------------------------------------------------------
  const historyActions: HistoryActions & { reload(): Promise<void> } = {
    async reload() {
      if (!services) return;
      ctx.history.status = 'loading';
      ctx.history.message = null;
      ctx.changed();
      try {
        ctx.history.items = await listAnalyses(services);
        ctx.history.status = 'ready';
      } catch (e) {
        ctx.history.status = 'error';
        ctx.history.message = classifyError(e).hint;
      }
      ctx.changed();
    },
    open(id) {
      ctx.history.openId = id;
      ctx.changed();
    },
    async remove(id) {
      if (!services || !window.confirm('Delete this saved result?')) return;
      try {
        await deleteAnalysis(services, id);
        ctx.history.items = ctx.history.items.filter((i) => i.id !== id);
        ctx.history.message = 'Deleted.';
      } catch (e) {
        ctx.history.message = `Could not delete: ${classifyError(e).hint}`;
      }
      ctx.changed();
    },
    async removeAll() {
      if (!services || !window.confirm('Delete everything you have saved? This cannot be undone.')) return;
      try {
        const n = await deleteAllAnalyses(services);
        ctx.history.items = [];
        ctx.history.message = `Deleted ${n} saved result${n === 1 ? '' : 's'}.`;
      } catch (e) {
        ctx.history.message = `Could not delete: ${classifyError(e).hint}`;
      }
      ctx.changed();
    },
  };

  // ---- actions ---------------------------------------------------------------------------------
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,application/pdf';
  input.hidden = true;
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) void actions.loadFile(f);
  });
  document.body.append(input);

  const actions: Actions = {
    chooseFile: () => input.click(),
    async loadFile(file) {
      if (ctx.view !== 'home') location.hash = '#/';
      await loadFile(file, session);
    },
    async loadSample(name) {
      if (ctx.view !== 'home') location.hash = '#/';
      try {
        const blob = await sampleBlob(name);
        await loadFile(new File([blob], name, { type: blob.type }), session);
      } catch {
        session.begin('image', 0);
        session.fail(classifyError(new AppError('input', 'The sample file could not be loaded.')));
      }
    },
    startOver: () => session.reset(),
    openPassBConsent: () => openPassBConsent(ctx),
    openQuestionsConsent: () => openQuestionsConsent(ctx),
    retryPassA: (i) => void session.readPage(i),
    readOnDevice: () => void session.readAll(),
    useCloudOnly: () => session.chooseCloudOnly(),
    retryPassB: () => void session.retryPassB().catch(() => undefined),
    async save(redact) {
      if (!services) return;
      const inputData = session.saveInput(redact);
      if (!inputData) return;
      session.store.update((d) => {
        d.saved = { status: 'saving' };
      });
      try {
        const out = await saveAnalysis(services, inputData);
        session.store.update((d) => {
          d.saved =
            out.status === 'saved'
              ? { status: 'saved', id: out.id }
              : { status: 'error', message: 'The save was not confirmed yet. If you are offline it will complete when you reconnect, as long as you keep this tab open.' };
        });
        ctx.history.status = 'idle';
      } catch (e) {
        const c = classifyError(e);
        session.store.update((d) => {
          d.saved = { status: 'error', message: e instanceof AppError ? e.message : `${c.title} ${c.hint}` };
        });
      }
    },
    async copy(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    async signIn() {
      if (!services) return;
      ctx.account = { ...ctx.account, busy: true, message: null };
      ctx.changed();
      try {
        const r = await upgradeToGoogle(services.auth);
        ctx.account.message = r.switchedAccount
          ? 'You are signed in to an existing account. Results saved as a guest stay with the guest session and are not merged.'
          : null;
      } catch (e) {
        ctx.account.message = describeAuthError(e);
      } finally {
        ctx.account.busy = false;
        ctx.changed();
      }
    },
    async signOut() {
      if (!services) return;
      await signOutToAnonymous(services.auth);
    },
    navigate(view) {
      location.hash = view === 'home' ? '#/' : `#/${view}`;
    },
  };

  // ---- views and routing -----------------------------------------------------------------------
  const mounted = mountApp(root, ctx, actions, historyActions);
  const route = () => {
    const v = (location.hash.replace(/^#\/?/, '') || 'home') as string;
    ctx.view = (v === 'judge' || v === 'history' ? v : 'home') as View;
    if (ctx.view === 'judge') mounted.setHudOpen(true);
    if (ctx.view === 'history' && ctx.history.status === 'idle') void historyActions.reload();
    ctx.changed();
  };
  window.addEventListener('hashchange', route);
  route();

  // ---- the on-device model ---------------------------------------------------------------------
  let autoReading = false;
  ctx.subscribe(() => {
    // Reading on this device sends nothing, so it starts on its own as soon as the model is ready.
    if (autoReading || ctx.device.availability !== 'available') return;
    const d = session.store.get();
    if (d.cloudOnly || !d.pages.some((p) => p.a.status === 'idle')) return;
    autoReading = true;
    void session.readAll().finally(() => {
      autoReading = false;
    });
  });
  void ctx.refreshDevice();

  // Pick up Remote Config changes (including the kill switch) when the person comes back to the tab.
  if (services) {
    const sv = services;
    const pull = async () => {
      settings = await refreshSettings(sv, config.cloudModel);
      ctx.changed();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void pull();
    });
    setInterval(() => void pull(), 5 * 60 * 1000);
  }

  warmUp();

  if (import.meta.env.DEV) {
    (window as unknown as { __tm?: unknown }).__tm = { ctx, session, router };
  }
}

void boot();
