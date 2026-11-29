import { describe, expect, it } from 'vitest';
import { AppError } from '../src/core/errors.js';
import { parseSaved, SAVED_KEYS, serializeAnalysis, MAX_SAVED_PAGES } from '../src/core/save.js';
import { amt, dt, ex } from './helpers.js';

const base = {
  promptVersion: 'v1',
  cloudModel: 'gemini-3.5-flash-lite',
  tolerance: 0.01,
  questions: null,
  redact: false,
};
const page = () => ({
  device: ex({ parties: ['Jane Roe'], amounts: [amt('Total', 100)], dates: [dt('Due', '2026-12-01')], plainSummary: 'Bill for Jane Roe.' }),
  cloud: ex({ parties: ['Jane Roe'], amounts: [amt('Total', 110)], dates: [dt('Due', '2026-12-01')] }),
});

describe('serializeAnalysis', () => {
  it('stores structured results only: no file, image or base64 field anywhere', () => {
    const s = serializeAnalysis({ ...base, pages: [page()] });
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/base64|data:image|inlineData|dataUrl|"blob"/i);
    expect(Object.keys(s).every((k) => (SAVED_KEYS as readonly string[]).includes(k))).toBe(true);
  });

  it('records agreement counts and the tolerance it used', () => {
    const s = serializeAnalysis({ ...base, pages: [page()] });
    expect(s.agreement).toMatchObject({ agree: 3, disagree: 1 });
    expect(s.tolerance).toBe(0.01);
    expect(s.pageCount).toBe(1);
  });

  it('with redaction on, removes party names and hides names found elsewhere', () => {
    const s = serializeAnalysis({ ...base, redact: true, pages: [page()] });
    const json = JSON.stringify(s);
    expect(json).not.toContain('Jane Roe');
    expect(s.pages[0]!.device.parties).toEqual([]);
    expect(s.redacted).toBe(true);
    expect(s.pages[0]!.device.plainSummary).toBe('Bill for [PARTY 1].');
  });

  it('with no cloud result, stores null and a null score', () => {
    const s = serializeAnalysis({ ...base, pages: [{ device: ex(), cloud: null }] });
    expect(s.pages[0]!.cloud).toBeNull();
    expect(s.agreement.score).toBeNull();
    expect(s.cloudModel).toBe('gemini-3.5-flash-lite');
  });

  it('refuses empty and oversized analyses with a plain error', () => {
    expect(() => serializeAnalysis({ ...base, pages: [] })).toThrow(AppError);
    const many = Array.from({ length: MAX_SAVED_PAGES + 1 }, page);
    expect(() => serializeAnalysis({ ...base, pages: many })).toThrow(/first 12 pages/);
    const n = (k: number) => Array.from({ length: 40 }, (_, i) => `${i}`.padEnd(k, 'x'));
    const full = ex({
      parties: n(120),
      amounts: n(120).map((l, i) => amt(l, i, 'USD', 'y'.repeat(300))),
      dates: n(120).map((l) => dt(l, '2026-12-01', 'y'.repeat(300))),
      obligations: n(400),
      redFlags: n(300).map((e) => ({ type: 'other' as const, evidence: e })),
      plainSummary: 'z'.repeat(1200),
    });
    expect(() => serializeAnalysis({ ...base, pages: Array.from({ length: 12 }, () => ({ device: full, cloud: full })) })).toThrow(/too large/);
  });
});

describe('parseSaved', () => {
  it('round-trips', () => {
    const s = serializeAnalysis({ ...base, pages: [page()], questions: { questions: [{ question: 'Why $110?', why: 'Differs.' }], summary: 'S' } });
    const back = parseSaved(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual(s);
  });
  it('rejects wrong versions and junk', () => {
    expect(parseSaved(null)).toBeNull();
    expect(parseSaved({ v: 2, pages: [] })).toBeNull();
    expect(parseSaved({ v: 1, pages: [] })).toBeNull();
    expect(parseSaved({ v: 1, pages: [{ device: 'nope' }] })).toBeNull();
  });
  it('drops a malformed cloud result instead of failing the whole document', () => {
    const s = serializeAnalysis({ ...base, pages: [page()] });
    const raw = JSON.parse(JSON.stringify(s));
    raw.pages[0].cloud = 'garbage';
    expect(parseSaved(raw)!.pages[0]!.cloud).toBeNull();
  });
  it('clamps a hostile tolerance', () => {
    const s = JSON.parse(JSON.stringify(serializeAnalysis({ ...base, pages: [page()] })));
    s.tolerance = 1e9;
    expect(parseSaved(s)!.tolerance).toBe(50);
  });
});
