import { formatDate, formatMoney, isDayMonthSwap, isoKey, normalizeCurrency, parseIsoDate, roundMoney } from './normalize.js';
import { DOCUMENT_TYPE_LABEL, RED_FLAG_LABEL, type Amount, type DateItem, type Extraction, type RedFlag } from './schema.js';
import { labelSimilarity, sameParty, sentenceSimilarity } from './similarity.js';

export type FieldStatus = 'agree' | 'disagree' | 'only-device' | 'only-cloud';
export type FieldKind = 'documentType' | 'party' | 'amount' | 'date' | 'obligation' | 'redFlag';

export interface Side {
  label: string;
  display: string;
  evidence: string;
}

export interface FieldResult {
  id: string;
  kind: FieldKind;
  title: string;
  status: FieldStatus;
  device: Side | null;
  cloud: Side | null;
  /** One plain sentence about why a field was marked the way it was. Never says anyone is wrong. */
  note: string | null;
}

export interface Counts {
  agree: number;
  disagree: number;
  onlyDevice: number;
  onlyCloud: number;
}

export interface PageReconciliation {
  fields: FieldResult[];
  counts: Counts;
  /** agree / all compared fields, or null when there was nothing to compare. */
  score: number | null;
}

export interface ReconcileOptions {
  /** Absolute difference, in currency units, under which two amounts count as the same. */
  tolerance: number;
}

export const emptyCounts = (): Counts => ({ agree: 0, disagree: 0, onlyDevice: 0, onlyCloud: 0 });

export function agreementScore(c: Counts): number | null {
  const total = c.agree + c.disagree + c.onlyDevice + c.onlyCloud;
  return total === 0 ? null : c.agree / total;
}

export function addCounts(a: Counts, b: Counts): Counts {
  return {
    agree: a.agree + b.agree,
    disagree: a.disagree + b.disagree,
    onlyDevice: a.onlyDevice + b.onlyDevice,
    onlyCloud: a.onlyCloud + b.onlyCloud,
  };
}

/**
 * Greedy one-to-one matching, best score first. Ties break by position so results are deterministic.
 * One-to-one is the point: when one model lists a charge twice and the other once, the extra copy
 * must surface as "one model only" instead of being absorbed.
 */
export function pairGreedy<A, B>(
  as: readonly A[],
  bs: readonly B[],
  score: (a: A, b: B, i: number, j: number) => number,
  threshold: number,
): Array<{ i: number; j: number; score: number }> {
  const all: Array<{ i: number; j: number; score: number }> = [];
  as.forEach((a, i) => bs.forEach((b, j) => {
    const s = score(a, b, i, j);
    if (s >= threshold) all.push({ i, j, score: s });
  }));
  all.sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const out: Array<{ i: number; j: number; score: number }> = [];
  for (const p of all) {
    if (usedA.has(p.i) || usedB.has(p.j)) continue;
    usedA.add(p.i);
    usedB.add(p.j);
    out.push(p);
  }
  return out.sort((x, y) => x.i - y.i);
}

const sameMoney = (a: number, b: number, tol: number): boolean => Math.abs(roundMoney(a) - roundMoney(b)) <= tol + 1e-9;

function sideOnly(kind: FieldKind, ids: { n: number }, status: 'only-device' | 'only-cloud', title: string, side: Side): FieldResult {
  return {
    id: `${kind}:${ids.n++}`,
    kind,
    title,
    status,
    device: status === 'only-device' ? side : null,
    cloud: status === 'only-cloud' ? side : null,
    note: status === 'only-device' ? 'Only the on-device model reported this.' : 'Only the cloud model reported this.',
  };
}

// ---- amounts ----------------------------------------------------------------------------------

const amountSide = (a: Amount): Side => ({
  label: a.label,
  display: formatMoney(a.value, normalizeCurrency(a.currency)),
  evidence: a.evidence,
});

function reconcileAmounts(d: Amount[], c: Amount[], tol: number): FieldResult[] {
  const ids = { n: 0 };
  const out: FieldResult[] = [];
  const score = (x: Amount, y: Amount) => 0.65 * labelSimilarity(x.label, y.label) + 0.35 * (sameMoney(x.value, y.value, tol) ? 1 : 0);
  const pairs = pairGreedy(d, c, score, 0.3);
  const usedC = new Set(pairs.map((p) => p.j));
  const pairByI = new Map(pairs.map((p) => [p.i, p.j] as const));

  d.forEach((x, i) => {
    const j = pairByI.get(i);
    if (j === undefined) {
      out.push(sideOnly('amount', ids, 'only-device', x.label, amountSide(x)));
      return;
    }
    const y = c[j]!;
    const cx = normalizeCurrency(x.currency);
    const cy = normalizeCurrency(y.currency);
    const currencyClash = cx !== null && cy !== null && cx !== cy;
    const valueSame = sameMoney(x.value, y.value, tol);
    let status: FieldStatus = 'agree';
    let note: string | null = null;
    if (currencyClash) {
      status = 'disagree';
      note = `The two readings use different currencies (${cx} and ${cy}). Worth double-checking.`;
    } else if (!valueSame) {
      status = 'disagree';
      const diff = formatMoney(Math.abs(roundMoney(x.value) - roundMoney(y.value)), cx ?? cy);
      note = `The amounts differ by ${diff}. Worth double-checking against the original.`;
    } else if (labelSimilarity(x.label, y.label) < 0.34) {
      note = 'Same amount, described with different words.';
    }
    out.push({ id: `amount:${ids.n++}`, kind: 'amount', title: x.label, status, device: amountSide(x), cloud: amountSide(y), note });
  });
  c.forEach((y, j) => {
    if (!usedC.has(j)) out.push(sideOnly('amount', ids, 'only-cloud', y.label, amountSide(y)));
  });
  return out;
}

// ---- dates ------------------------------------------------------------------------------------

const dateSide = (x: DateItem): Side => {
  const p = parseIsoDate(x.isoDate);
  return { label: x.label, display: p ? formatDate(p) : x.isoDate, evidence: x.evidence };
};

function reconcileDates(d: DateItem[], c: DateItem[]): FieldResult[] {
  const ids = { n: 0 };
  const out: FieldResult[] = [];
  const key = (x: DateItem) => {
    const p = parseIsoDate(x.isoDate);
    return p ? isoKey(p) : null;
  };
  const score = (x: DateItem, y: DateItem) => {
    const kx = key(x);
    const same = kx !== null && kx === key(y);
    return 0.65 * labelSimilarity(x.label, y.label) + 0.35 * (same ? 1 : 0);
  };
  const pairs = pairGreedy(d, c, score, 0.3);
  const usedC = new Set(pairs.map((p) => p.j));
  const pairByI = new Map(pairs.map((p) => [p.i, p.j] as const));

  d.forEach((x, i) => {
    const j = pairByI.get(i);
    if (j === undefined) {
      out.push(sideOnly('date', ids, 'only-device', x.label, dateSide(x)));
      return;
    }
    const y = c[j]!;
    const px = parseIsoDate(x.isoDate);
    const py = parseIsoDate(y.isoDate);
    let status: FieldStatus = 'agree';
    let note: string | null = null;
    if (!px || !py) {
      if (x.isoDate.trim() !== y.isoDate.trim()) {
        status = 'disagree';
        note = 'At least one reading could not be turned into a calendar date. Worth double-checking.';
      }
    } else if (isoKey(px) !== isoKey(py)) {
      status = 'disagree';
      note = isDayMonthSwap(px, py)
        ? 'The dates differ only in day and month order (like 03/04 and 04/03). Check which order this document uses.'
        : 'The two readings give different dates. Worth double-checking.';
    }
    out.push({ id: `date:${ids.n++}`, kind: 'date', title: x.label, status, device: dateSide(x), cloud: dateSide(y), note });
  });
  c.forEach((y, j) => {
    if (!usedC.has(j)) out.push(sideOnly('date', ids, 'only-cloud', y.label, dateSide(y)));
  });
  return out;
}

// ---- parties, obligations, red flags, document type -------------------------------------------

function reconcileSimple(
  kind: 'party' | 'obligation',
  title: string,
  d: string[],
  c: string[],
  score: (a: string, b: string) => number,
  threshold: number,
): FieldResult[] {
  const ids = { n: 0 };
  const side = (s: string): Side => ({ label: title, display: s, evidence: '' });
  const pairs = pairGreedy(d, c, score, threshold);
  const usedC = new Set(pairs.map((p) => p.j));
  const pairByI = new Map(pairs.map((p) => [p.i, p.j] as const));
  const out: FieldResult[] = [];
  d.forEach((x, i) => {
    const j = pairByI.get(i);
    if (j === undefined) out.push(sideOnly(kind, ids, 'only-device', title, side(x)));
    else out.push({ id: `${kind}:${ids.n++}`, kind, title, status: 'agree', device: side(x), cloud: side(c[j]!), note: null });
  });
  c.forEach((y, j) => {
    if (!usedC.has(j)) out.push(sideOnly(kind, ids, 'only-cloud', title, side(y)));
  });
  return out;
}

const flagSide = (f: RedFlag): Side => ({ label: RED_FLAG_LABEL[f.type], display: RED_FLAG_LABEL[f.type], evidence: f.evidence });

function reconcileFlags(d: RedFlag[], c: RedFlag[]): FieldResult[] {
  const ids = { n: 0 };
  const out: FieldResult[] = [];
  const usedD = new Set<number>();
  const usedC = new Set<number>();
  const matched: Array<{ i: number; j: number; status: FieldStatus; note: string | null }> = [];

  const phase = (
    score: (x: RedFlag, y: RedFlag) => number,
    threshold: number,
    status: FieldStatus,
    note: string | null,
  ) => {
    const ad = d.map((x, i) => ({ x, i })).filter((p) => !usedD.has(p.i));
    const ac = c.map((y, j) => ({ y, j })).filter((p) => !usedC.has(p.j));
    for (const p of pairGreedy(ad, ac, (a, b) => score(a.x, b.y), threshold)) {
      const i = ad[p.i]!.i;
      const j = ac[p.j]!.j;
      usedD.add(i);
      usedC.add(j);
      matched.push({ i, j, status, note });
    }
  };
  // 1. Same kind of concern, same text.
  phase((x, y) => (x.type === y.type ? labelSimilarity(x.evidence, y.evidence) : -1), 0.3, 'agree', null);
  // 2. Same text flagged as a different kind of concern.
  phase((x, y) => (x.type !== y.type ? labelSimilarity(x.evidence, y.evidence) : -1), 0.6, 'disagree', 'Both readings point at the same text but describe the concern differently. Worth double-checking.');
  // 3. Same kind of concern, different text: probably two things of the same type, or one thing quoted differently.
  phase((x, y) => (x.type === y.type ? 0.5 : -1), 0.5, 'disagree', 'Both readings flagged this kind of concern but quoted different text. Worth double-checking.');

  const byI = new Map(matched.map((m) => [m.i, m] as const));
  d.forEach((x, i) => {
    const m = byI.get(i);
    if (!m) {
      out.push(sideOnly('redFlag', ids, 'only-device', RED_FLAG_LABEL[x.type], flagSide(x)));
      return;
    }
    out.push({ id: `redFlag:${ids.n++}`, kind: 'redFlag', title: RED_FLAG_LABEL[x.type], status: m.status, device: flagSide(x), cloud: flagSide(c[m.j]!), note: m.note });
  });
  c.forEach((y, j) => {
    if (!usedC.has(j)) out.push(sideOnly('redFlag', ids, 'only-cloud', RED_FLAG_LABEL[y.type], flagSide(y)));
  });
  return out;
}

function reconcileType(d: Extraction, c: Extraction): FieldResult {
  const side = (t: Extraction['documentType']): Side => ({ label: 'Document type', display: DOCUMENT_TYPE_LABEL[t], evidence: '' });
  const same = d.documentType === c.documentType;
  return {
    id: 'documentType:0',
    kind: 'documentType',
    title: 'Document type',
    status: same ? 'agree' : 'disagree',
    device: side(d.documentType),
    cloud: side(c.documentType),
    note: same ? null : 'The two readings classify this page differently. Worth double-checking.',
  };
}

// ---- entry points -----------------------------------------------------------------------------

export function countFields(fields: FieldResult[]): Counts {
  const c = emptyCounts();
  for (const f of fields) {
    if (f.status === 'agree') c.agree += 1;
    else if (f.status === 'disagree') c.disagree += 1;
    else if (f.status === 'only-device') c.onlyDevice += 1;
    else c.onlyCloud += 1;
  }
  return c;
}

export function reconcilePage(device: Extraction, cloud: Extraction, opts: ReconcileOptions): PageReconciliation {
  const tol = Math.max(0, opts.tolerance);
  const fields = [
    reconcileType(device, cloud),
    ...reconcileSimple('party', 'Party', device.parties, cloud.parties, (a, b) => (sameParty(a, b) ? 1 : 0), 1),
    ...reconcileAmounts(device.amounts, cloud.amounts, tol),
    ...reconcileDates(device.dates, cloud.dates),
    ...reconcileSimple('obligation', 'Obligation', device.obligations, cloud.obligations, sentenceSimilarity, 0.34),
    ...reconcileFlags(device.redFlags, cloud.redFlags),
  ];
  const counts = countFields(fields);
  return { fields, counts, score: agreementScore(counts) };
}

export interface DocumentReconciliation {
  pages: Array<PageReconciliation | null>;
  counts: Counts;
  score: number | null;
}

/** A page missing either reading yields a null entry and adds nothing to the score. */
export function reconcileDocument(
  pages: Array<{ device: Extraction | null; cloud: Extraction | null }>,
  opts: ReconcileOptions,
): DocumentReconciliation {
  const rec = pages.map((p) => (p.device && p.cloud ? reconcilePage(p.device, p.cloud, opts) : null));
  const counts = rec.reduce<Counts>((acc, r) => (r ? addCounts(acc, r.counts) : acc), emptyCounts());
  return { pages: rec, counts, score: agreementScore(counts) };
}
