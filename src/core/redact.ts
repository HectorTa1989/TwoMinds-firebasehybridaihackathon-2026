import type { SensitiveKind } from './schema.js';

export type RedactKind = SensitiveKind | 'party';

const LABEL: Record<RedactKind, string> = {
  name: 'NAME',
  address: 'ADDRESS',
  id: 'ID',
  phone: 'PHONE',
  email: 'EMAIL',
  dob: 'BIRTHDATE',
  party: 'PARTY',
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STREET =
  'Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Ter|Parkway|Pkwy|Circle|Cir|Highway|Hwy';

export interface Replacement {
  placeholder: string;
  original: string;
  kind: RedactKind;
}

export interface RedactSpan {
  text: string;
  kind: RedactKind;
}

/**
 * Replaces personal details with numbered placeholders and can swap them back on the way home, so
 * the person reads real names in the answer while the cloud only ever saw "[NAME 1]".
 *
 * Two sources feed it: patterns that work without any model (emails, phone numbers, ID-like
 * numbers, street addresses, birthdates after a label) and spans tagged by the on-device model or
 * taken from Pass A's parties. Names cannot be found by pattern, so they are only caught when the
 * on-device model tags them. The consent sheet says so and shows the result before anything is sent.
 */
export class Redactor {
  private readonly spans: RedactSpan[];
  private readonly byKey = new Map<string, string>();
  private readonly counters = new Map<RedactKind, number>();
  private readonly table = new Map<string, Replacement>();

  constructor(spans: RedactSpan[] = []) {
    const seen = new Set<string>();
    this.spans = spans
      .map((s) => ({ text: s.text.trim(), kind: s.kind }))
      .filter((s) => s.text.length >= 3 && s.text.length <= 120)
      .filter((s) => {
        const k = s.text.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => b.text.length - a.text.length);
  }

  private placeholder(original: string, kind: RedactKind): string {
    const key = `${kind}|${original.toLowerCase()}`;
    const known = this.byKey.get(key);
    if (known) return known;
    const n = (this.counters.get(kind) ?? 0) + 1;
    this.counters.set(kind, n);
    const ph = `[${LABEL[kind]} ${n}]`;
    this.byKey.set(key, ph);
    this.table.set(ph, { placeholder: ph, original, kind });
    return ph;
  }

  apply(input: string): string {
    let t = input;

    for (const s of this.spans) {
      const start = /^\w/.test(s.text) ? '\\b' : '';
      const end = /\w$/.test(s.text) ? '\\b' : '';
      t = t.replace(new RegExp(`${start}${escapeRe(s.text)}${end}`, 'gi'), (m) => this.placeholder(m, s.kind));
    }

    const rule = (re: RegExp, kind: RedactKind) => {
      t = t.replace(re, (m) => this.placeholder(m, kind));
    };

    rule(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 'email');
    rule(/(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g, 'id');

    // Before the long-digit rule, which would otherwise take a ZIP+4 on its own and leave the city.
    // "Springfield, IL 62704": the city goes with the state and ZIP, so it is not left behind.
    rule(/\b(?:[A-Z][a-z.']+(?:\s[A-Z][a-z.']+){0,2},\s*)?[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/g, 'address');

    // "Policy # AB-1234", "Claim number 889012": keep the label, hide the value. The value must contain a digit.
    t = t.replace(
      /\b((?:account|acct|policy|member|claim|case|patient|invoice|reference|ref|receipt|confirmation|file|mrn|group|subscriber|a-?number)\s*(?:no\.?|number|num|#|id)?\s*[:#]?\s*)((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{3,})/gi,
      (_m, label: string, value: string) => `${label}${this.placeholder(value, 'id')}`,
    );

    // A birthdate is only redacted when a label says it is one; ordinary dates in a bill are needed to read it.
    t = t.replace(
      /\b((?:DOB|D\.O\.B\.?|date of birth|birth ?date|born)\s*[:-]?\s*)(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}|\d{4}-\d{2}-\d{2})/gi,
      (_m, label: string, value: string) => `${label}${this.placeholder(value, 'dob')}`,
    );

    rule(/(?<![\w.])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\w)/g, 'phone');
    // Seven or more digits in a row (spaces or dashes allowed between them), unless it is part of an amount or a date.
    rule(/(?<![\d$€£.,-])(?!\d{4}-\d{2}-\d{2}\b|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b)(?:\d[ -]?){6,}\d(?!\d|[.,]\d)/g, 'id');
    // Mixed letter-and-digit codes with at least four digits, such as POL-883921.
    rule(/\b(?=(?:[A-Z-]*\d){4})(?=[A-Z0-9-]*[A-Z])[A-Z0-9-]{6,}\b/g, 'id');

    rule(new RegExp(`\\b\\d{1,6}\\s+(?:[A-Z][A-Za-z.']*\\s+){0,4}(?:${STREET})\\b\\.?(?:,?\\s*(?:Apt|Unit|Suite|Ste|#)\\.?\\s*\\w+)?`, 'g'), 'address');
    rule(/\bP\.?\s?O\.?\s+Box\s+\d+\b/gi, 'address');

    return t;
  }

  /** Puts the original text back wherever a placeholder survived in the model's answer. */
  restore(input: string): string {
    let t = input;
    for (const r of this.table.values()) t = t.split(r.placeholder).join(r.original);
    return t;
  }

  get replacements(): Replacement[] {
    return [...this.table.values()];
  }

  /** How many different things were hidden, by kind. */
  get counts(): Partial<Record<RedactKind, number>> {
    const out: Partial<Record<RedactKind, number>> = {};
    for (const r of this.table.values()) out[r.kind] = (out[r.kind] ?? 0) + 1;
    return out;
  }

  get total(): number {
    return this.table.size;
  }
}

export function describeRedactions(counts: Partial<Record<RedactKind, number>>): string {
  const names: Record<RedactKind, [string, string]> = {
    name: ['name', 'names'],
    party: ['organization or person', 'organizations or people'],
    address: ['address', 'addresses'],
    id: ['ID-like number', 'ID-like numbers'],
    phone: ['phone number', 'phone numbers'],
    email: ['email address', 'email addresses'],
    dob: ['birthdate', 'birthdates'],
  };
  const parts = (Object.keys(counts) as RedactKind[])
    .filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${names[k][counts[k] === 1 ? 0 : 1]}`);
  return parts.length ? parts.join(', ') : 'nothing';
}
