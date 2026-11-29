import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RC_KEYS, resolveSettings } from '../src/core/rc.js';
import { SAVED_KEYS, MAX_SAVED_PAGES, SAVE_VERSION } from '../src/core/save.js';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('firestore.rules', () => {
  const rules = read('firestore.rules');
  const list = (re: RegExp) => [...(re.exec(rules)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]!);

  it('allows exactly the keys the app writes, and requires all of them', () => {
    const only = list(/hasOnly\(\[([^\]]*)\]\)/);
    const all = list(/hasAll\(\[([^\]]*)\]\)/);
    expect([...only].sort()).toEqual([...SAVED_KEYS].sort());
    expect([...all].sort()).toEqual([...SAVED_KEYS].sort());
  });

  it('matches the save format version and page cap', () => {
    expect(rules).toContain(`d.v == ${SAVE_VERSION}`);
    expect(rules).toContain(`d.pageCount <= ${MAX_SAVED_PAGES}`);
  });

  it('scopes reads and writes to the owner and denies everything else', () => {
    expect(rules).toMatch(/match \/users\/\{uid\}\/analyses\/\{id\}/);
    expect(rules).toMatch(/request\.auth\.uid == uid/);
    expect(rules).toMatch(/allow update: if false/);
    expect(rules).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false/);
  });

  it('pins the creation time to the server clock', () => {
    expect(rules).toContain('d.createdAt == request.time');
  });
});

describe('remoteconfig.template.json', () => {
  const t = JSON.parse(read('remoteconfig.template.json')) as { parameters: Record<string, { defaultValue: { value: string }; valueType: string }> };

  it('declares exactly the four parameters the app reads', () => {
    expect(Object.keys(t.parameters).sort()).toEqual(Object.values(RC_KEYS).sort());
  });

  it('its defaults resolve to the in-app defaults', () => {
    const raw = Object.fromEntries(Object.entries(t.parameters).map(([k, v]) => [k, v.defaultValue.value]));
    const fromTemplate = resolveSettings(raw, 'unused-fallback');
    const builtIn = resolveSettings({}, fromTemplate.cloudModel);
    expect(fromTemplate).toEqual(builtIn);
  });
});

describe('firebase.json', () => {
  const cfg = JSON.parse(read('firebase.json')) as { hosting: { public: string; headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> } };

  it('hosts the Vite build output', () => {
    expect(cfg.hosting.public).toBe('dist');
  });

  it('sets the basic security headers on every page', () => {
    const all = cfg.hosting.headers.find((h) => h.source === '**')!.headers.map((h) => h.key);
    expect(all).toEqual(expect.arrayContaining(['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']));
  });

  it('never allows framing of the app', () => {
    const csp = cfg.hosting.headers.flatMap((h) => h.headers).find((h) => h.key.startsWith('Content-Security-Policy'))!;
    expect(csp.value).toContain("frame-ancestors 'none'");
    expect(csp.value).toContain("object-src 'none'");
  });
});

describe('environment variables', () => {
  const keys = (text: string) => new Set([...text.matchAll(/VITE_[A-Z][A-Z0-9_]+/g)].map((m) => m[0]));
  const inConfig = keys(read('src/config.ts'));
  const inMain = keys(read('src/main.ts'));
  const inExample = keys(read('.env.example'));

  it('main.ts names every variable config.ts reads (it must not pass all of import.meta.env to the bundle)', () => {
    expect([...inConfig].filter((k) => !inMain.has(k))).toEqual([]);
    expect(read('src/main.ts')).not.toMatch(/readConfig\(\s*import\.meta\.env\b/);
  });

  it('.env.example lists only variables the app reads', () => {
    expect([...inExample].filter((k) => !inConfig.has(k))).toEqual([]);
  });

  it('the debug token is read in development builds only', () => {
    expect(read('src/main.ts')).toMatch(/VITE_APPCHECK_DEBUG_TOKEN:\s*import\.meta\.env\.DEV\s*\?/);
  });
});
