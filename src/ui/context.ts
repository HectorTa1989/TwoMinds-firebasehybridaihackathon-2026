import { checkDevice, type DeviceAvailability } from '../ai/device.js';
import type { Router } from '../ai/router.js';
import type { AppConfig } from '../config.js';
import { classifyError } from '../core/errors.js';
import type { Settings } from '../core/rc.js';
import type { Services } from '../firebase.js';
import type { Session } from '../state/session.js';
import type { HistoryItem } from '../data.js';

export interface DeviceState {
  availability: DeviceAvailability;
  /** 0..1 while a download that this page started is running. */
  progress: number | null;
  error: string | null;
}

export interface MockControls {
  /** Everything the mock can pretend, so every degraded screen can be reached without real failures. */
  failCloud: 'none' | 'quota' | 'server' | 'appcheck';
  device: DeviceAvailability;
}

export type View = 'home' | 'judge' | 'history';

export interface AccountState {
  signedIn: boolean;
  anonymous: boolean;
  email: string | null;
  busy: boolean;
  message: string | null;
}

export interface HistoryState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  items: HistoryItem[];
  message: string | null;
  openId: string | null;
}

/** Everything the UI needs, in one place, with one change signal. */
export interface AppContext {
  config: AppConfig;
  services: Services | null;
  router: Router;
  session: Session;
  settings: () => Settings;
  device: DeviceState;
  online: boolean;
  view: View;
  account: AccountState;
  history: HistoryState;
  /** Remembers which field cards the person opened, across re-renders. */
  open: Set<string>;
  mock: MockControls | null;
  /** Notes about steps that degraded at startup. */
  notes: string[];
  /** Development only: draws the mock controls. Null in production builds. */
  mockPanel: (() => HTMLElement) | null;
  changed(): void;
  subscribe(fn: () => void): () => void;
  refreshDevice(): Promise<void>;
  prepareDevice(): Promise<void>;
}

export interface ContextInit {
  config: AppConfig;
  services: Services | null;
  router: Router;
  session: Session;
  settings: () => Settings;
  mock: MockControls | null;
  notes: string[];
  prepare: (onProgress: (fraction: number) => void) => Promise<void>;
  /** Overrides the browser check. The mock uses this. */
  checkDevice?: () => Promise<DeviceAvailability>;
}

export function createContext(init: ContextInit): AppContext {
  const listeners = new Set<() => void>();
  const ctx: AppContext = {
    config: init.config,
    services: init.services,
    router: init.router,
    session: init.session,
    settings: init.settings,
    device: { availability: 'unknown', progress: null, error: null },
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    view: 'home',
    account: { signedIn: false, anonymous: true, email: null, busy: false, message: null },
    history: { status: 'idle', items: [], message: null, openId: null },
    open: new Set(),
    mock: init.mock,
    notes: init.notes,
    mockPanel: null,
    changed() {
      for (const l of [...listeners]) l();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    async refreshDevice() {
      ctx.device.availability = await (init.checkDevice ?? checkDevice)();
      ctx.changed();
    },
    async prepareDevice() {
      ctx.device.error = null;
      ctx.device.progress = 0;
      ctx.changed();
      try {
        await init.prepare((p) => {
          ctx.device.progress = Math.max(0, Math.min(1, p));
          ctx.changed();
        });
      } catch (e) {
        const c = classifyError(e);
        ctx.device.error = `${c.title} ${c.hint}`;
      } finally {
        ctx.device.progress = null;
        await ctx.refreshDevice();
      }
    },
  };

  init.session.store.subscribe(() => ctx.changed());
  init.router.subscribe(() => ctx.changed());
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      ctx.online = true;
      init.session.markPendingIfOffline();
      ctx.changed();
    });
    window.addEventListener('offline', () => {
      ctx.online = false;
      ctx.changed();
    });
  }
  return ctx;
}
