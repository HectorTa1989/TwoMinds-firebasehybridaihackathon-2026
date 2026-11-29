import { AppError } from './errors.js';
import { addCounts, agreementScore, emptyCounts, reconcilePage } from './reconcile.js';
import { Redactor } from './redact.js';
import { coerceExtraction, DOCUMENT_TYPES, type DocumentType, type Extraction, type QuestionsResult } from './schema.js';

export const SAVE_VERSION = 1;
export const MAX_SAVED_PAGES = 12;
/** Firestore documents top out at 1 MiB; stay well under so a long document fails clearly instead of at the server. */
export const MAX_SAVED_BYTES = 700_000;

/** Every top-level key a saved document may have. firestore.rules lists the same keys; a test keeps them in step. */
export const SAVED_KEYS = [
  'v',
  'createdAt',
  'documentType',
  'pageCount',
  'promptVersion',
  'cloudModel',
  'tolerance',
  'redacted',
  'agreement',
  'pages',
  'questions',
] as const;

export interface SaveInput {
  pages: Array<{ device: Extraction; cloud: Extraction | null }>;
  promptVersion: string;
  cloudModel: string | null;
  tolerance: number;
  questions: QuestionsResult | null;
  /** Hide names, addresses and ID-like numbers in everything that is stored. */
  redact: boolean;
}

export interface SavedAnalysis {
  v: typeof SAVE_VERSION;
  documentType: DocumentType;
  pageCount: number;
  promptVersion: string;
  cloudModel: string | null;
  tolerance: number;
  redacted: boolean;
  agreement: { agree: number; disagree: number; onlyDevice: number; onlyCloud: number; score: number | null };
  pages: Array<{ device: Extraction; cloud: Extraction | null }>;
  questions: QuestionsResult | null;
}

function scrub(e: Extraction, r: Redactor): Extraction {
  return {
    documentType: e.documentType,
    parties: [],
    amounts: e.amounts.map((a) => ({ ...a, label: r.apply(a.label), evidence: r.apply(a.evidence) })),
    dates: e.dates.map((d) => ({ ...d, label: r.apply(d.label), evidence: r.apply(d.evidence) })),
    obligations: e.obligations.map((o) => r.apply(o)),
    redFlags: e.redFlags.map((f) => ({ ...f, evidence: r.apply(f.evidence) })),
    plainSummary: r.apply(e.plainSummary),
  };
}

/**
 * The only thing TwoMinds ever stores: structured results. The photo, the PDF and the page images
 * are never part of this object. Agreement counts are stored as a convenience for the history list;
 * the reconciliation itself is recomputed on load from the two extractions.
 */
export function serializeAnalysis(input: SaveInput): SavedAnalysis {
  if (input.pages.length === 0) throw new AppError('input', 'There is nothing to save yet.');
  if (input.pages.length > MAX_SAVED_PAGES) throw new AppError('input', `Only the first ${MAX_SAVED_PAGES} pages can be saved.`);

  let pages = input.pages;
  if (input.redact) {
    const names = new Set<string>();
    for (const p of pages) for (const e of [p.device, p.cloud]) for (const n of e?.parties ?? []) names.add(n);
    const r = new Redactor([...names].map((text) => ({ text, kind: 'party' as const })));
    pages = pages.map((p) => ({ device: scrub(p.device, r), cloud: p.cloud ? scrub(p.cloud, r) : null }));
  }

  let counts = emptyCounts();
  for (const p of input.pages) if (p.cloud) counts = addCounts(counts, reconcilePage(p.device, p.cloud, { tolerance: input.tolerance }).counts);

  const first = input.pages[0]!.device.documentType;
  const out: SavedAnalysis = {
    v: SAVE_VERSION,
    documentType: first,
    pageCount: input.pages.length,
    promptVersion: input.promptVersion.slice(0, 16),
    cloudModel: input.cloudModel ? input.cloudModel.slice(0, 64) : null,
    tolerance: input.tolerance,
    redacted: input.redact,
    agreement: { ...counts, score: agreementScore(counts) },
    pages,
    questions: input.questions
      ? {
          questions: input.questions.questions.map((q) => ({ question: input.redact ? new Redactor().apply(q.question) : q.question, why: q.why })),
          summary: input.questions.summary,
        }
      : null,
  };
  if (JSON.stringify(out).length > MAX_SAVED_BYTES) throw new AppError('input', 'This analysis is too large to save.');
  return out;
}

/** Reads a stored document back, trusting nothing: every extraction goes through the same validation as model output. */
export function parseSaved(data: unknown): SavedAnalysis | null {
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.v !== SAVE_VERSION || !Array.isArray(o.pages)) return null;
  const pages: SavedAnalysis['pages'] = [];
  for (const p of o.pages.slice(0, MAX_SAVED_PAGES)) {
    const rec = p as { device?: unknown; cloud?: unknown } | null;
    const d = coerceExtraction(rec?.device);
    if (!d.ok) return null;
    const c = rec?.cloud ? coerceExtraction(rec.cloud) : null;
    pages.push({ device: d.value, cloud: c && c.ok ? c.value : null });
  }
  if (!pages.length) return null;
  const a = (o.agreement ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const q = o.questions as { questions?: unknown; summary?: unknown } | null;
  return {
    v: SAVE_VERSION,
    documentType: DOCUMENT_TYPES.includes(o.documentType as DocumentType) ? (o.documentType as DocumentType) : 'other',
    pageCount: pages.length,
    promptVersion: typeof o.promptVersion === 'string' ? o.promptVersion.slice(0, 16) : 'v1',
    cloudModel: typeof o.cloudModel === 'string' ? o.cloudModel.slice(0, 64) : null,
    tolerance: typeof o.tolerance === 'number' && Number.isFinite(o.tolerance) ? Math.min(50, Math.max(0, o.tolerance)) : 0.01,
    redacted: o.redacted === true,
    agreement: { agree: n(a.agree), disagree: n(a.disagree), onlyDevice: n(a.onlyDevice), onlyCloud: n(a.onlyCloud), score: typeof a.score === 'number' ? a.score : null },
    pages,
    questions:
      q && Array.isArray(q.questions)
        ? {
            questions: q.questions
              .filter((x): x is { question: string; why?: string } => typeof (x as { question?: unknown })?.question === 'string')
              .slice(0, 12)
              .map((x) => ({ question: x.question.slice(0, 300), why: typeof x.why === 'string' ? x.why.slice(0, 300) : '' })),
            summary: typeof q.summary === 'string' ? q.summary.slice(0, 4000) : '',
          }
        : null,
  };
}
