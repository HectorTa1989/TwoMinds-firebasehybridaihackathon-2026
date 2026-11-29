import { describe, expect, it } from 'vitest';
import { agreementScore, pairGreedy, reconcileDocument, reconcilePage } from '../src/core/reconcile.js';
import { amt, dt, ex } from './helpers.js';

const opts = { tolerance: 0.01 };
const find = (r: ReturnType<typeof reconcilePage>, kind: string) => r.fields.filter((f) => f.kind === kind);

describe('amounts', () => {
  it('agrees when label and value match', () => {
    const r = reconcilePage(ex({ amounts: [amt('Total due', 1245)] }), ex({ amounts: [amt('Total due', 1245)] }), opts);
    expect(find(r, 'amount')[0]!.status).toBe('agree');
  });

  it('flags a smudged-digit difference as disagree and keeps both values and both quotes', () => {
    const r = reconcilePage(
      ex({ amounts: [amt('Patient responsibility', 1245, 'USD', 'Patient resp. $1,245.00')] }),
      ex({ amounts: [amt('Patient responsibility', 1215, 'USD', 'Patient resp. $1,215.00')] }),
      opts,
    );
    const f = find(r, 'amount')[0]!;
    expect(f.status).toBe('disagree');
    expect(f.device).toMatchObject({ display: '$1,245.00', evidence: 'Patient resp. $1,245.00' });
    expect(f.cloud).toMatchObject({ display: '$1,215.00', evidence: 'Patient resp. $1,215.00' });
    expect(f.note).toMatch(/\$30\.00/);
    expect(f.note).toMatch(/double-checking/);
  });

  it('respects the tolerance', () => {
    const d = ex({ amounts: [amt('Copay', 20)] });
    const c = ex({ amounts: [amt('Copay', 20.4)] });
    expect(find(reconcilePage(d, c, { tolerance: 0.01 }), 'amount')[0]!.status).toBe('disagree');
    expect(find(reconcilePage(d, c, { tolerance: 0.5 }), 'amount')[0]!.status).toBe('agree');
  });

  it('a currency mismatch is a disagreement; a missing currency is not', () => {
    const usdEur = reconcilePage(ex({ amounts: [amt('Total', 10, 'USD')] }), ex({ amounts: [amt('Total', 10, 'EUR')] }), opts);
    expect(find(usdEur, 'amount')[0]!.status).toBe('disagree');
    const blank = reconcilePage(ex({ amounts: [amt('Total', 10, 'USD')] }), ex({ amounts: [amt('Total', 10, '')] }), opts);
    expect(find(blank, 'amount')[0]!.status).toBe('agree');
  });

  it('pairs duplicate line items one to one: the extra copy is reported as one-model-only', () => {
    const r = reconcilePage(
      ex({ amounts: [amt('Lab panel', 45), amt('Lab panel', 45), amt('Total due', 90)] }),
      ex({ amounts: [amt('Lab panel', 45), amt('Total due', 90)] }),
      opts,
    );
    const a = find(r, 'amount');
    expect(a.filter((f) => f.status === 'agree')).toHaveLength(2);
    expect(a.filter((f) => f.status === 'only-device')).toHaveLength(1);
    expect(a.filter((f) => f.status === 'only-cloud')).toHaveLength(0);
  });

  it('reports amounts only the cloud saw', () => {
    const r = reconcilePage(ex(), ex({ amounts: [amt('Late fee', 25)] }), opts);
    expect(find(r, 'amount')[0]!.status).toBe('only-cloud');
    expect(find(r, 'amount')[0]!.device).toBeNull();
  });

  it('pairs the same value under different wording and says so', () => {
    const r = reconcilePage(ex({ amounts: [amt('Balance', 300)] }), ex({ amounts: [amt('Total', 300)] }), opts);
    const f = find(r, 'amount')[0]!;
    expect(f.status).toBe('agree');
    expect(f.note).toMatch(/different words/);
  });

  it('does not pair unrelated labels with unrelated values', () => {
    const r = reconcilePage(ex({ amounts: [amt('Lab panel', 45)] }), ex({ amounts: [amt('Security deposit', 1800)] }), opts);
    expect(find(r, 'amount').map((f) => f.status).sort()).toEqual(['only-cloud', 'only-device']);
  });
});

describe('dates', () => {
  it('agrees on the same ISO date', () => {
    const r = reconcilePage(ex({ dates: [dt('Due date', '2026-12-01')] }), ex({ dates: [dt('Payment due', '2026-12-01')] }), opts);
    expect(find(r, 'date')[0]!.status).toBe('agree');
  });
  it('explains a day/month swap', () => {
    const r = reconcilePage(ex({ dates: [dt('Lease start', '2026-03-04')] }), ex({ dates: [dt('Lease start', '2026-04-03')] }), opts);
    const f = find(r, 'date')[0]!;
    expect(f.status).toBe('disagree');
    expect(f.note).toMatch(/day and month/);
  });
  it('an unreadable date on one side is a disagreement, not a crash', () => {
    const r = reconcilePage(ex({ dates: [dt('Due date', 'December first')] }), ex({ dates: [dt('Due date', '2026-12-01')] }), opts);
    expect(find(r, 'date')[0]!.status).toBe('disagree');
  });
});

describe('parties, obligations, document type', () => {
  it('matches parties regardless of order and suffix', () => {
    const r = reconcilePage(
      ex({ parties: ['Mercy General Hospital', 'Jane Roe'] }),
      ex({ parties: ['Jane Roe', 'Mercy General Hospital, Inc.', 'Acme Billing'] }),
      opts,
    );
    const p = find(r, 'party');
    expect(p.filter((f) => f.status === 'agree')).toHaveLength(2);
    expect(p.filter((f) => f.status === 'only-cloud')).toHaveLength(1);
  });
  it('matches obligations worded differently', () => {
    const r = reconcilePage(ex({ obligations: ['Pay within 30 days of the statement date'] }), ex({ obligations: ['Payment due in 30 days'] }), opts);
    expect(find(r, 'obligation')[0]!.status).toBe('agree');
  });
  it('document type is compared as an enum', () => {
    const r = reconcilePage(ex({ documentType: 'lease' }), ex({ documentType: 'other' }), opts);
    expect(find(r, 'documentType')[0]!.status).toBe('disagree');
  });
});

describe('red flags', () => {
  it('agrees on the same type and similar text', () => {
    const r = reconcilePage(
      ex({ redFlags: [{ type: 'duplicate_charge', evidence: 'Lab panel listed twice' }] }),
      ex({ redFlags: [{ type: 'duplicate_charge', evidence: 'The lab panel line appears twice' }] }),
      opts,
    );
    expect(find(r, 'redFlag')[0]!.status).toBe('agree');
  });
  it('same text under a different type is a disagreement, not two one-sided flags', () => {
    const r = reconcilePage(
      ex({ redFlags: [{ type: 'unreadable_text', evidence: 'amount smudged 1,2?5.00' }] }),
      ex({ redFlags: [{ type: 'inconsistent_figures', evidence: 'amount smudged 1,2?5.00' }] }),
      opts,
    );
    const f = find(r, 'redFlag');
    expect(f).toHaveLength(1);
    expect(f[0]!.status).toBe('disagree');
  });
  it('same type with different text pairs up as a disagreement', () => {
    const r = reconcilePage(
      ex({ redFlags: [{ type: 'deadline', evidence: 'Respond within 30 days' }] }),
      ex({ redFlags: [{ type: 'deadline', evidence: 'Appeal by March 3' }] }),
      opts,
    );
    expect(find(r, 'redFlag')[0]!.status).toBe('disagree');
  });
  it('leaves a flag only one model raised as one-model-only', () => {
    const r = reconcilePage(ex({ redFlags: [{ type: 'late_fee', evidence: '5% late fee' }] }), ex(), opts);
    expect(find(r, 'redFlag')[0]!.status).toBe('only-device');
  });
});

describe('scores', () => {
  it('two empty pages agree on document type only', () => {
    const r = reconcilePage(ex(), ex(), opts);
    expect(r.counts).toEqual({ agree: 1, disagree: 0, onlyDevice: 0, onlyCloud: 0 });
    expect(r.score).toBe(1);
  });
  it('score is agree over everything compared', () => {
    const r = reconcilePage(
      ex({ amounts: [amt('Total', 100), amt('Copay', 20)] }),
      ex({ amounts: [amt('Total', 100), amt('Copay', 25)] }),
      opts,
    );
    // documentType agree, Total agree, Copay disagree
    expect(r.counts).toMatchObject({ agree: 2, disagree: 1 });
    expect(r.score).toBeCloseTo(2 / 3, 5);
  });
  it('agreementScore is null with nothing to compare', () => {
    expect(agreementScore({ agree: 0, disagree: 0, onlyDevice: 0, onlyCloud: 0 })).toBeNull();
  });
  it('a document sums its pages and skips pages without a cloud result', () => {
    const d = reconcileDocument(
      [
        { device: ex({ amounts: [amt('Total', 100)] }), cloud: ex({ amounts: [amt('Total', 100)] }) },
        { device: ex({ amounts: [amt('Total', 50)] }), cloud: null },
        { device: ex({ amounts: [amt('Total', 10)] }), cloud: ex({ amounts: [amt('Total', 11)] }) },
      ],
      opts,
    );
    expect(d.pages[1]).toBeNull();
    expect(d.counts).toMatchObject({ agree: 3, disagree: 1 });
    expect(d.score).toBeCloseTo(0.75, 5);
  });
  it('a document with no cloud results has no score', () => {
    const d = reconcileDocument([{ device: ex(), cloud: null }], opts);
    expect(d.score).toBeNull();
  });
});

describe('determinism and matching', () => {
  it('gives the same answer for the same input', () => {
    const d = ex({ amounts: [amt('A', 1), amt('B', 2), amt('A', 1)] });
    const c = ex({ amounts: [amt('A', 1), amt('B', 3)] });
    expect(reconcilePage(d, c, opts)).toEqual(reconcilePage(d, c, opts));
  });
  it('pairGreedy takes the best pair first and never reuses an item', () => {
    const pairs = pairGreedy([1, 2], [2, 3], (a, b) => (a === b ? 1 : 0.4), 0.3);
    expect(pairs.map((p) => [p.i, p.j])).toEqual([[0, 1], [1, 0]].sort((a, b) => a[0]! - b[0]!));
    expect(pairs).toHaveLength(2);
  });
  it('never marks a field as proof of error in its notes', () => {
    const r = reconcilePage(
      ex({ amounts: [amt('Total', 1)], dates: [dt('Due', '2026-03-04')], redFlags: [{ type: 'deadline', evidence: 'a' }] }),
      ex({ amounts: [amt('Total', 2, 'EUR')], dates: [dt('Due', '2026-04-03')], redFlags: [{ type: 'deadline', evidence: 'b' }], documentType: 'lease' }),
      opts,
    );
    for (const f of r.fields) if (f.note) expect(f.note).not.toMatch(/wrong|error|incorrect|mistake|fraud/i);
  });
});
