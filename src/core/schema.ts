import { z } from 'zod';

export const DOCUMENT_TYPES = ['medical_bill', 'lease', 'insurance_letter', 'visa_letter', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const RED_FLAG_TYPES = [
  'duplicate_charge',
  'altered_or_crossed_out',
  'unreadable_text',
  'deadline',
  'late_fee',
  'auto_renewal',
  'denial_reason',
  'missing_information',
  'inconsistent_figures',
  'other',
] as const;
export type RedFlagType = (typeof RED_FLAG_TYPES)[number];

export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  medical_bill: 'Medical bill',
  lease: 'Lease',
  insurance_letter: 'Insurance letter',
  visa_letter: 'Visa or immigration letter',
  other: 'Other document',
};

export const RED_FLAG_LABEL: Record<RedFlagType, string> = {
  duplicate_charge: 'Possible duplicate charge',
  altered_or_crossed_out: 'Crossed out or altered',
  unreadable_text: 'Hard to read',
  deadline: 'Deadline',
  late_fee: 'Late fee',
  auto_renewal: 'Automatic renewal',
  denial_reason: 'Reason for denial',
  missing_information: 'Missing information',
  inconsistent_figures: 'Figures do not add up',
  other: 'Other concern',
};

/** Hard caps. Anything longer is cut, never rejected: a long string is not worth failing a page. */
export const LIMITS = {
  label: 120,
  evidence: 300,
  text: 400,
  summary: 1200,
  party: 120,
  items: 40,
} as const;

const cut = (n: number) => (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, n) : v);

const numeric = z.preprocess((v) => {
  if (typeof v === 'string') {
    const cleaned = v.replace(/[^0-9.,-]/g, '');
    if (!/\d/.test(cleaned)) return v; // "abc" must fail, not become 0
    // "1,240.50" and "1.240,50" both appear in the wild; whichever separator comes last is the decimal one.
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const normalized = lastComma > lastDot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : v;
  }
  return v;
}, z.number().finite().min(-1e9).max(1e9));

export const AmountSchema = z.object({
  label: z.preprocess(cut(LIMITS.label), z.string().min(1)),
  value: numeric,
  currency: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 8) : ''), z.string()),
  evidence: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, LIMITS.evidence) : ''), z.string()),
});

export const DateItemSchema = z.object({
  label: z.preprocess(cut(LIMITS.label), z.string().min(1)),
  isoDate: z.preprocess(cut(32), z.string().min(1)),
  evidence: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, LIMITS.evidence) : ''), z.string()),
});

export const RedFlagSchema = z.object({
  type: z.preprocess((v) => (RED_FLAG_TYPES.includes(v as RedFlagType) ? v : 'other'), z.enum(RED_FLAG_TYPES)),
  evidence: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, LIMITS.evidence) : ''), z.string()),
});

export const TextItemSchema = z.preprocess(cut(LIMITS.text), z.string().min(1));
export const PartySchema = z.preprocess(cut(LIMITS.party), z.string().min(1));

export type Amount = z.infer<typeof AmountSchema>;
export type DateItem = z.infer<typeof DateItemSchema>;
export type RedFlag = z.infer<typeof RedFlagSchema>;

export interface Extraction {
  documentType: DocumentType;
  parties: string[];
  amounts: Amount[];
  dates: DateItem[];
  obligations: string[];
  redFlags: RedFlag[];
  plainSummary: string;
}

export type ParseResult = { ok: true; value: Extraction; dropped: number } | { ok: false; error: string };

/** Models sometimes wrap JSON in a code fence even when asked not to. */
export function extractJson(text: string): unknown {
  const t = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  return JSON.parse(fenced ? fenced[1]! : t);
}

function items<T>(raw: unknown, parse: (x: unknown) => T | undefined): { out: T[]; dropped: number } {
  if (!Array.isArray(raw)) return { out: [], dropped: raw === undefined ? 0 : 1 };
  const out: T[] = [];
  let dropped = 0;
  for (const x of raw.slice(0, LIMITS.items * 2)) {
    const v = parse(x);
    if (v === undefined || out.length >= LIMITS.items) dropped += 1;
    else out.push(v);
  }
  return { out, dropped };
}

const ok = <S extends z.ZodTypeAny>(schema: S) => (x: unknown): z.infer<S> | undefined => {
  const r = schema.safeParse(x);
  return r.success ? r.data : undefined;
};

/**
 * Model output is untrusted. Each list item is validated on its own, so one malformed amount costs
 * one amount instead of the whole page. `dropped` says how many items were unusable, and the UI
 * tells the person.
 */
export function parseExtraction(text: string): ParseResult {
  let json: unknown;
  try {
    json = extractJson(text);
  } catch {
    return { ok: false, error: 'The model did not return valid JSON.' };
  }
  return coerceExtraction(json);
}

/** Same validation for an already-parsed value, such as a document read back from Firestore. */
export function coerceExtraction(json: unknown): ParseResult {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The model returned something other than an object.' };
  }
  const o = json as Record<string, unknown>;
  const amounts = items(o.amounts, ok(AmountSchema));
  const dates = items(o.dates, ok(DateItemSchema));
  const flags = items(o.redFlags, ok(RedFlagSchema));
  const parties = items(o.parties, ok(PartySchema));
  const obligations = items(o.obligations, ok(TextItemSchema));
  const summary = typeof o.plainSummary === 'string' ? o.plainSummary.trim().slice(0, LIMITS.summary) : '';
  const documentType = DOCUMENT_TYPES.includes(o.documentType as DocumentType) ? (o.documentType as DocumentType) : 'other';
  return {
    ok: true,
    value: {
      documentType,
      parties: parties.out,
      amounts: amounts.out,
      dates: dates.out,
      obligations: obligations.out,
      redFlags: flags.out,
      plainSummary: summary,
    },
    dropped: amounts.dropped + dates.dropped + flags.dropped + parties.dropped + obligations.dropped,
  };
}

// ---- Transcript pass (used only when the person chooses to send redacted text) -------------

export const SENSITIVE_KINDS = ['name', 'address', 'id', 'phone', 'email', 'dob'] as const;
export type SensitiveKind = (typeof SENSITIVE_KINDS)[number];

export interface Transcript {
  text: string;
  sensitive: Array<{ text: string; kind: SensitiveKind }>;
}

export function parseTranscript(raw: string): { ok: true; value: Transcript } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = extractJson(raw);
  } catch {
    return { ok: false, error: 'The model did not return valid JSON.' };
  }
  if (typeof json !== 'object' || json === null) return { ok: false, error: 'Unexpected transcript shape.' };
  const o = json as Record<string, unknown>;
  const text = typeof o.transcript === 'string' ? o.transcript.slice(0, 20_000) : '';
  if (!text.trim()) return { ok: false, error: 'The transcript was empty.' };
  const sensitive: Transcript['sensitive'] = [];
  if (Array.isArray(o.sensitive)) {
    for (const s of o.sensitive.slice(0, 200)) {
      const r = z
        .object({ text: z.string().trim().min(2).max(200), kind: z.enum(SENSITIVE_KINDS) })
        .safeParse(s);
      if (r.success) sensitive.push(r.data);
    }
  }
  return { ok: true, value: { text, sensitive } };
}

// ---- Questions pass ---------------------------------------------------------------------------

export interface Question {
  question: string;
  why: string;
}
export interface QuestionsResult {
  questions: Question[];
  summary: string;
}

export function parseQuestions(raw: string): { ok: true; value: QuestionsResult } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = extractJson(raw);
  } catch {
    return { ok: false, error: 'The model did not return valid JSON.' };
  }
  if (typeof json !== 'object' || json === null) return { ok: false, error: 'Unexpected questions shape.' };
  const o = json as Record<string, unknown>;
  const questions = items(o.questions, ok(z.object({ question: z.preprocess(cut(300), z.string().min(3)), why: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 300) : ''), z.string()) }))).out;
  const summary = typeof o.summary === 'string' ? o.summary.trim().slice(0, 4000) : '';
  if (!questions.length && !summary) return { ok: false, error: 'The model returned no questions and no summary.' };
  return { ok: true, value: { questions: questions.slice(0, 12), summary } };
}
