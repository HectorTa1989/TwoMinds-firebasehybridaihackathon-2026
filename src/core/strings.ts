import type { Extraction, QuestionsResult } from './schema.js';

/** Applies `fn` to every free-text string in an extraction. Enums and numbers are left alone. */
export function mapExtractionText(e: Extraction, fn: (s: string) => string): Extraction {
  return {
    documentType: e.documentType,
    parties: e.parties.map(fn),
    amounts: e.amounts.map((a) => ({ ...a, label: fn(a.label), evidence: fn(a.evidence) })),
    dates: e.dates.map((d) => ({ ...d, label: fn(d.label), evidence: fn(d.evidence) })),
    obligations: e.obligations.map(fn),
    redFlags: e.redFlags.map((f) => ({ ...f, evidence: fn(f.evidence) })),
    plainSummary: fn(e.plainSummary),
  };
}

export function mapQuestionsText(q: QuestionsResult, fn: (s: string) => string): QuestionsResult {
  return { questions: q.questions.map((x) => ({ question: fn(x.question), why: fn(x.why) })), summary: fn(q.summary) };
}
