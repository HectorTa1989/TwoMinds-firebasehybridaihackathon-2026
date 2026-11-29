import { PROMPT_VERSIONS, type PromptVersion } from './prompts.js';

/** Remote Config keys. The template in remoteconfig.template.json lists the same four. */
export const RC_KEYS = {
  tolerance: 'disagreement_tolerance',
  promptVersion: 'prompt_version',
  cloudModel: 'cloud_model',
  cloudEnabled: 'cloud_pass_enabled',
} as const;

export interface Settings {
  /** Absolute difference, in currency units, below which two amounts count as the same. */
  disagreementTolerance: number;
  promptVersion: PromptVersion;
  cloudModel: string;
  /** Kill switch. When false, nothing leaves the device and the cloud buttons explain why. */
  cloudPassEnabled: boolean;
}

export const TOLERANCE_MAX = 50;
export const DEFAULT_TOLERANCE = 0.01;
export const DEFAULT_CLOUD_MODEL = 'gemini-3.5-flash-lite';

export type RawSettings = Partial<Record<(typeof RC_KEYS)[keyof typeof RC_KEYS], string | number | boolean | null | undefined>>;

const MODEL_NAME = /^[a-z0-9][a-z0-9._-]{2,63}$/i;

/**
 * Remote Config values are strings from a server the app owner controls, but a typo in the console
 * should never reach the model call, so every value is checked and clamped.
 */
export function resolveSettings(raw: RawSettings, fallbackModel: string = DEFAULT_CLOUD_MODEL): Settings {
  const tol = Number(raw[RC_KEYS.tolerance]);
  const prompt = String(raw[RC_KEYS.promptVersion] ?? '').trim();
  const model = String(raw[RC_KEYS.cloudModel] ?? '').trim();
  const enabled = raw[RC_KEYS.cloudEnabled];
  const fb = MODEL_NAME.test(fallbackModel) ? fallbackModel : DEFAULT_CLOUD_MODEL;
  return {
    disagreementTolerance:
      raw[RC_KEYS.tolerance] === undefined || raw[RC_KEYS.tolerance] === null || raw[RC_KEYS.tolerance] === '' || !Number.isFinite(tol)
        ? DEFAULT_TOLERANCE
        : Math.min(TOLERANCE_MAX, Math.max(0, tol)),
    promptVersion: (PROMPT_VERSIONS as readonly string[]).includes(prompt) ? (prompt as PromptVersion) : 'v1',
    cloudModel: MODEL_NAME.test(model) ? model : fb,
    cloudPassEnabled: enabled === undefined || enabled === null || enabled === '' ? true : !(String(enabled).toLowerCase() === 'false' || enabled === false || enabled === 0 || String(enabled) === '0'),
  };
}

/** In-app defaults handed to Remote Config as its default values, as strings. */
export function rcDefaults(fallbackModel: string = DEFAULT_CLOUD_MODEL): Record<string, string> {
  return {
    [RC_KEYS.tolerance]: String(DEFAULT_TOLERANCE),
    [RC_KEYS.promptVersion]: 'v1',
    [RC_KEYS.cloudModel]: fallbackModel,
    [RC_KEYS.cloudEnabled]: 'true',
  };
}
