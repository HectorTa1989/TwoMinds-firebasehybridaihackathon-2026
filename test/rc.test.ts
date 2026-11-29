import { describe, expect, it } from 'vitest';
import { rcDefaults, resolveSettings, RC_KEYS } from '../src/core/rc.js';

describe('resolveSettings', () => {
  it('uses defaults when Remote Config has nothing', () => {
    expect(resolveSettings({})).toEqual({ disagreementTolerance: 0.01, promptVersion: 'v1', cloudModel: 'gemini-3.5-flash-lite', cloudPassEnabled: true });
  });
  it('reads valid values', () => {
    const s = resolveSettings({ [RC_KEYS.tolerance]: '0.5', [RC_KEYS.promptVersion]: 'v2', [RC_KEYS.cloudModel]: 'gemini-3.5-flash', [RC_KEYS.cloudEnabled]: 'false' });
    expect(s).toEqual({ disagreementTolerance: 0.5, promptVersion: 'v2', cloudModel: 'gemini-3.5-flash', cloudPassEnabled: false });
  });
  it('clamps and rejects nonsense', () => {
    expect(resolveSettings({ [RC_KEYS.tolerance]: '-3' }).disagreementTolerance).toBe(0);
    expect(resolveSettings({ [RC_KEYS.tolerance]: '9999' }).disagreementTolerance).toBe(50);
    expect(resolveSettings({ [RC_KEYS.tolerance]: 'abc' }).disagreementTolerance).toBe(0.01);
    expect(resolveSettings({ [RC_KEYS.promptVersion]: 'v9' }).promptVersion).toBe('v1');
    expect(resolveSettings({ [RC_KEYS.cloudModel]: 'bad model name!' }).cloudModel).toBe('gemini-3.5-flash-lite');
    expect(resolveSettings({ [RC_KEYS.cloudModel]: '../../x' }, 'my-model').cloudModel).toBe('my-model');
  });
  it('treats only an explicit false as the kill switch', () => {
    expect(resolveSettings({ [RC_KEYS.cloudEnabled]: 'FALSE' }).cloudPassEnabled).toBe(false);
    expect(resolveSettings({ [RC_KEYS.cloudEnabled]: '0' }).cloudPassEnabled).toBe(false);
    expect(resolveSettings({ [RC_KEYS.cloudEnabled]: false }).cloudPassEnabled).toBe(false);
    expect(resolveSettings({ [RC_KEYS.cloudEnabled]: 'true' }).cloudPassEnabled).toBe(true);
    expect(resolveSettings({ [RC_KEYS.cloudEnabled]: '' }).cloudPassEnabled).toBe(true);
  });
  it('rcDefaults covers every key as a string', () => {
    const d = rcDefaults();
    for (const k of Object.values(RC_KEYS)) expect(typeof d[k]).toBe('string');
  });
});
