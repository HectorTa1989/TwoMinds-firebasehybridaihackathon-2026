import { DOCUMENT_TYPES, RED_FLAG_TYPES, type DocumentType } from './schema.js';

/** Selected by Remote Config (`prompt_version`) so the wording can change without a redeploy. */
export const PROMPT_VERSIONS = ['v1', 'v2'] as const;
export type PromptVersion = (typeof PROMPT_VERSIONS)[number];

export const DISCLAIMER = 'TwoMinds helps you read a document. It is not legal, medical or financial advice.';

export interface ExtractionContext {
  mode: 'image' | 'text';
  page: number;
  pages: number;
  /** Required when mode is 'text': the (possibly redacted) transcript of the page. */
  transcript?: string;
}

const FIELD_RULES = `Fields:
- documentType: one of ${DOCUMENT_TYPES.join(', ')}.
- parties: the people and organizations named on this page, as written.
- amounts: every money figure on this page. label says what the amount is for. value is a plain number with no currency symbol and no thousands separators. currency is a 3-letter code such as USD, or an empty string if the page does not show one. evidence is the exact text as printed.
- dates: every date. label says what the date is for. isoDate is YYYY-MM-DD. If the order of day and month is unclear, choose the reading that fits the other dates on the page and put the raw text in evidence.
- obligations: things the reader must do or pay, one short sentence each.
- redFlags: anything the reader should look at twice. type is one of ${RED_FLAG_TYPES.join(', ')}. evidence is the exact text that caused the flag.
- plainSummary: two or three plain sentences for a reader with no specialist knowledge. No advice.`;

const SAFETY_RULES = `Rules:
- Report only what is on this page. Do not guess, calculate, correct or fill in anything.
- If a figure is smudged, covered or hard to read, give your best reading and add a redFlag of type unreadable_text that quotes it.
- If a figure is crossed out or written over, report the figure that appears to be current and add a redFlag of type altered_or_crossed_out that quotes both.
- If the same line item appears more than once, list every copy in amounts and add a redFlag of type duplicate_charge.
- Return JSON that matches the schema and nothing else.`;

function source(ctx: ExtractionContext): string {
  const where = ctx.pages > 1 ? ` (page ${ctx.page} of ${ctx.pages})` : '';
  return ctx.mode === 'image'
    ? `The attached image is one page${where} of a document a person is trying to understand.`
    : `The text below is a transcript of one page${where} of a document a person is trying to understand. Parts may have been replaced by placeholders such as [NAME 1]; leave placeholders as they are.\n\n--- transcript ---\n${ctx.transcript ?? ''}\n--- end of transcript ---`;
}

/**
 * The same prompt goes to both models. Only the reader differs. That is the point of the app, so
 * nothing here is tuned to make the two models agree or disagree.
 */
export function extractionPrompt(version: PromptVersion, ctx: ExtractionContext): string {
  if (version === 'v2') {
    return `${source(ctx)}

Read it twice before answering: first list everything you can see, then decide what belongs in each field. Quote evidence exactly and keep each quote under 200 characters.

${FIELD_RULES}

${SAFETY_RULES}`;
  }
  return `${source(ctx)}

Extract the facts a person would need to understand it.

${FIELD_RULES}

${SAFETY_RULES}`;
}

export const TRANSCRIPT_PROMPT = `The attached image is one page of a document. Transcribe all of its text in reading order, keeping line breaks. Then list the personal details you saw: people's names, street addresses, ID-like numbers (account, policy, member, claim, case, passport), phone numbers, email addresses and birthdates. Do not include organization names unless they are also a person's name. Copy each detail exactly as it appears in the transcript. kind is one of name, address, id, phone, email, dob. Return JSON that matches the schema and nothing else.`;

export const AUDIENCE: Record<DocumentType, string> = {
  medical_bill: 'the billing office or the insurer',
  lease: 'the landlord or property manager',
  insurance_letter: 'the insurer',
  visa_letter: 'the immigration office or a qualified adviser',
  other: 'the sender of the document',
};

export function questionsPrompt(version: PromptVersion, documentType: DocumentType, digestJson: string): string {
  const audience = AUDIENCE[documentType];
  const tone =
    version === 'v2'
      ? 'Keep every question under 25 words.'
      : 'Write each question so it could be read out loud on the phone.';
  return `A person is trying to understand a document. Two separate readers, one on the person's device and one in the cloud, extracted its details. The JSON below lists where their readings differ, where only one of them reported something, and every red flag either of them raised.

${digestJson}

Write two things for the person:
1. questions: up to 8 questions to ask ${audience}. Each has a question and a short why. Put the items marked "disagree" first. ${tone}
2. summary: a plain-language summary of the document of at most 300 words, written for someone with no specialist background, with a short closing list of what to double-check.

Rules:
- A disagreement between the two readers is not proof that anything is wrong. Use the words "worth double-checking" and never say the document or the sender is wrong, unfair or cheating.
- Do not give legal, medical or financial advice and do not tell the person what to decide.
- Use only the information in the JSON. Leave placeholders such as [NAME 1] exactly as they are.
- Return JSON that matches the schema and nothing else.`;
}
