import { Schema } from 'firebase/ai';
import { DOCUMENT_TYPES, RED_FLAG_TYPES, SENSITIVE_KINDS } from '../core/schema.js';

const str = () => Schema.string();

/** One definition of the extraction shape. Pass A and Pass B use the very same schema. */
export function extractionSchema() {
  return Schema.object({
    properties: {
      documentType: Schema.enumString({ enum: [...DOCUMENT_TYPES] }),
      parties: Schema.array({ items: str() }),
      amounts: Schema.array({
        items: Schema.object({ properties: { label: str(), value: Schema.number(), currency: str(), evidence: str() } }),
      }),
      dates: Schema.array({
        items: Schema.object({ properties: { label: str(), isoDate: str(), evidence: str() } }),
      }),
      obligations: Schema.array({ items: str() }),
      redFlags: Schema.array({
        items: Schema.object({ properties: { type: Schema.enumString({ enum: [...RED_FLAG_TYPES] }), evidence: str() } }),
      }),
      plainSummary: str(),
    },
  });
}

export function transcriptSchema() {
  return Schema.object({
    properties: {
      transcript: str(),
      sensitive: Schema.array({
        items: Schema.object({ properties: { text: str(), kind: Schema.enumString({ enum: [...SENSITIVE_KINDS] }) } }),
      }),
    },
  });
}

export function questionsSchema() {
  return Schema.object({
    properties: {
      questions: Schema.array({ items: Schema.object({ properties: { question: str(), why: str() } }) }),
      summary: str(),
    },
  });
}

export type SchemaKey = 'extraction' | 'transcript' | 'questions';

export const SCHEMAS: Record<SchemaKey, () => ReturnType<typeof extractionSchema>> = {
  extraction: extractionSchema,
  transcript: transcriptSchema,
  questions: questionsSchema,
};

/**
 * The on-device model takes plain JSON Schema. The SDK's Schema helper serializes to it with
 * `JSON.stringify`, but it also writes `nullable: false` on every node, which is OpenAPI vocabulary rather
 * than JSON Schema. Strip it so the on-device constraint is clean JSON Schema.
 */
export function toConstraint(schema: object): object {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (k === 'nullable' && x === false) continue;
        out[k] = strip(x);
      }
      return out;
    }
    return v;
  };
  return strip(JSON.parse(JSON.stringify(schema))) as object;
}
