import { describe, expect, it } from 'vitest';
import { extractionSchema, questionsSchema, toConstraint, transcriptSchema } from '../src/ai/schemas.js';
import { DOCUMENT_TYPES, RED_FLAG_TYPES, SENSITIVE_KINDS } from '../src/core/schema.js';

const json = (s: object) => JSON.parse(JSON.stringify(s));

describe('response schemas', () => {
  it('extraction schema has exactly the fields the zod parser reads, all required', () => {
    const j = json(extractionSchema());
    expect(Object.keys(j.properties).sort()).toEqual(['amounts', 'dates', 'documentType', 'obligations', 'parties', 'plainSummary', 'redFlags']);
    expect(j.required.sort()).toEqual(Object.keys(j.properties).sort());
    expect(Object.keys(j.properties.amounts.items.properties).sort()).toEqual(['currency', 'evidence', 'label', 'value']);
    expect(Object.keys(j.properties.dates.items.properties).sort()).toEqual(['evidence', 'isoDate', 'label']);
    expect(Object.keys(j.properties.redFlags.items.properties).sort()).toEqual(['evidence', 'type']);
  });

  it('enums come from the same constants the parser validates against', () => {
    const j = json(extractionSchema());
    expect(j.properties.documentType.enum).toEqual([...DOCUMENT_TYPES]);
    expect(j.properties.redFlags.items.properties.type.enum).toEqual([...RED_FLAG_TYPES]);
    expect(json(transcriptSchema()).properties.sensitive.items.properties.kind.enum).toEqual([...SENSITIVE_KINDS]);
  });

  it('the questions schema matches parseQuestions', () => {
    const j = json(questionsSchema());
    expect(Object.keys(j.properties).sort()).toEqual(['questions', 'summary']);
  });

  it('the on-device constraint is plain JSON Schema: same shape, no nullable:false', () => {
    const schema = extractionSchema();
    const c = toConstraint(schema) as Record<string, unknown>;
    expect(JSON.stringify(c)).not.toContain('nullable');
    expect(JSON.stringify(json(schema))).toContain('nullable');
    expect(c.type).toBe('object');
    expect((json(schema) as { required: string[] }).required).toEqual((c as { required: string[] }).required);
  });
});
