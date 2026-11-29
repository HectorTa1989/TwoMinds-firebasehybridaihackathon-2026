import { describe, expect, it } from 'vitest';
import { buildDigest, digestJson, MAX_DIGEST_ITEMS } from '../src/core/digest.js';
import { extractionPrompt, questionsPrompt, PROMPT_VERSIONS, TRANSCRIPT_PROMPT } from '../src/core/prompts.js';
import { reconcileDocument } from '../src/core/reconcile.js';
import { Redactor } from '../src/core/redact.js';
import { amt, ex } from './helpers.js';

const rec = (d = ex(), c = ex()) => reconcileDocument([{ device: d, cloud: c }], { tolerance: 0.01 });

describe('digest (what the second cloud call sees)', () => {
  it('leaves out agreeing fields and keeps disagreements, one-sided fields and red flags', () => {
    const d = ex({ amounts: [amt('Total', 100), amt('Copay', 20)], redFlags: [{ type: 'late_fee', evidence: '5% after 30 days' }] });
    const c = ex({ amounts: [amt('Total', 100), amt('Copay', 25)], redFlags: [{ type: 'late_fee', evidence: '5% after 30 days' }] });
    const dg = buildDigest('medical_bill', rec(d, c));
    expect(dg.items.map((i) => i.what)).toEqual(['Copay', 'Possible duplicate charge'].slice(0, 0).concat(['Copay', 'Late fee']));
    expect(dg.items[0]!.status).toBe('disagree');
    expect(dg.items.some((i) => i.what === 'Total')).toBe(false);
  });

  it('never contains the page summary or raw page content', () => {
    const d = ex({ plainSummary: 'SECRET SUMMARY', amounts: [amt('Copay', 20)] });
    const json = digestJson(buildDigest('medical_bill', rec(d, ex({ amounts: [amt('Copay', 30)] }))));
    expect(json).not.toContain('SECRET SUMMARY');
  });

  it('caps the item count and reports what was left out', () => {
    const many = Array.from({ length: 50 }, (_, i) => amt(`Item${i} thing${i}`, i + 1));
    const dg = buildDigest('other', rec(ex({ amounts: many }), ex()));
    expect(dg.items).toHaveLength(MAX_DIGEST_ITEMS);
    expect(dg.omitted).toBe(20);
  });

  it('applies redaction to every string, including quotes', () => {
    const d = ex({ amounts: [amt('Account 0012345678 balance', 90, 'USD', 'Acct 0012345678 owes $90.00')] });
    const json = digestJson(buildDigest('medical_bill', rec(d, ex()), new Redactor()));
    expect(json).not.toContain('0012345678');
    expect(json).toContain('[ID 1]');
  });

  it('numbers pages from 1', () => {
    const r = reconcileDocument(
      [
        { device: ex(), cloud: ex() },
        { device: ex({ amounts: [amt('Copay', 1)] }), cloud: ex() },
      ],
      { tolerance: 0.01 },
    );
    expect(buildDigest('other', r).items[0]!.page).toBe(2);
  });
});

describe('prompts', () => {
  it('has distinct wording per version and the same fields', () => {
    const v1 = extractionPrompt('v1', { mode: 'image', page: 1, pages: 1 });
    const v2 = extractionPrompt('v2', { mode: 'image', page: 1, pages: 1 });
    expect(v1).not.toBe(v2);
    for (const p of [v1, v2]) for (const k of ['documentType', 'parties', 'amounts', 'dates', 'obligations', 'redFlags', 'plainSummary']) expect(p).toContain(k);
    expect(PROMPT_VERSIONS).toContain('v1');
  });

  it('is identical for both models: it never says which model is reading', () => {
    const p = extractionPrompt('v1', { mode: 'image', page: 2, pages: 3 });
    expect(p).toMatch(/page 2 of 3/);
    expect(p).not.toMatch(/on-device|cloud|gemini|nano|second opinion/i);
  });

  it('embeds the transcript in text mode and tells the model to keep placeholders', () => {
    const p = extractionPrompt('v1', { mode: 'text', page: 1, pages: 1, transcript: 'Total due $5' });
    expect(p).toContain('Total due $5');
    expect(p).toMatch(/placeholder/);
  });

  it('the questions prompt forbids declaring anything wrong and asks for "worth double-checking"', () => {
    const p = questionsPrompt('v1', 'lease', '{"items":[]}');
    expect(p).toMatch(/worth double-checking/);
    expect(p).toMatch(/not proof/);
    expect(p).toMatch(/landlord/);
    expect(p).toContain('{"items":[]}');
  });

  it('the transcript prompt asks for the sensitive spans with the right kinds', () => {
    for (const k of ['name', 'address', 'id', 'phone', 'email', 'dob']) expect(TRANSCRIPT_PROMPT).toContain(k);
  });
});
