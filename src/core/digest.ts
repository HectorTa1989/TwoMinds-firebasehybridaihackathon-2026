import { AUDIENCE } from './prompts.js';
import type { FieldKind, FieldResult, DocumentReconciliation, Side } from './reconcile.js';
import type { Redactor } from './redact.js';
import type { DocumentType } from './schema.js';

export interface DigestItem {
  page: number;
  kind: FieldKind;
  what: string;
  status: FieldResult['status'];
  onDevice: string | null;
  onDeviceQuote: string | null;
  cloud: string | null;
  cloudQuote: string | null;
  note: string | null;
}

export interface Digest {
  documentType: DocumentType;
  items: DigestItem[];
  /** Items left out to keep the request small. */
  omitted: number;
}

export const MAX_DIGEST_ITEMS = 30;
const QUOTE = 200;

/**
 * What the second cloud call will see: only the fields that differ and the red flags, not the page
 * and not the agreeing fields. The consent sheet shows the finished JSON string, so what the person
 * approves is byte for byte what is sent.
 */
export function buildDigest(documentType: DocumentType, rec: DocumentReconciliation, redactor?: Redactor): Digest {
  const red = (s: string | null): string | null => {
    if (s === null) return null;
    const t = s.slice(0, QUOTE);
    return redactor ? redactor.apply(t) : t;
  };
  const side = (s: Side | null) => ({ value: red(s?.display ?? null), quote: red(s?.evidence ? s.evidence : null) });

  const items: DigestItem[] = [];
  rec.pages.forEach((p, i) => {
    if (!p) return;
    for (const f of p.fields) {
      if (f.status === 'agree' && f.kind !== 'redFlag') continue;
      const d = side(f.device);
      const c = side(f.cloud);
      items.push({
        page: i + 1,
        kind: f.kind,
        what: red(f.title) ?? '',
        status: f.status,
        onDevice: d.value,
        onDeviceQuote: d.quote,
        cloud: c.value,
        cloudQuote: c.quote,
        note: f.note,
      });
    }
  });
  const rank = (s: DigestItem['status']) => (s === 'disagree' ? 0 : s === 'agree' ? 2 : 1);
  items.sort((a, b) => rank(a.status) - rank(b.status) || a.page - b.page);
  return { documentType, items: items.slice(0, MAX_DIGEST_ITEMS), omitted: Math.max(0, items.length - MAX_DIGEST_ITEMS) };
}

export const digestJson = (d: Digest): string => JSON.stringify(d, null, 2);
export const audienceFor = (t: DocumentType): string => AUDIENCE[t];
