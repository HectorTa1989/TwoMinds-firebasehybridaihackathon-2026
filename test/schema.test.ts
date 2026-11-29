import { describe, expect, it } from 'vitest';
import { parseExtraction, parseQuestions, parseTranscript } from '../src/core/schema.js';

const good = {
  documentType: 'medical_bill',
  parties: ['Mercy General'],
  amounts: [{ label: 'Total due', value: 1245, currency: 'USD', evidence: 'Total due $1,245.00' }],
  dates: [{ label: 'Due date', isoDate: '2026-12-01', evidence: 'Due 12/01/2026' }],
  obligations: ['Pay by December 1'],
  redFlags: [{ type: 'duplicate_charge', evidence: 'Lab panel listed twice' }],
  plainSummary: 'A bill.',
};

describe('parseExtraction', () => {
  it('accepts a well-formed result', () => {
    const r = parseExtraction(JSON.stringify(good));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.dropped).toBe(0);
      expect(r.value.amounts[0]!.value).toBe(1245);
    }
  });

  it('strips a markdown code fence', () => {
    const r = parseExtraction('```json\n' + JSON.stringify(good) + '\n```');
    expect(r.ok).toBe(true);
  });

  it('rejects text that is not JSON, and JSON that is not an object', () => {
    expect(parseExtraction('hello').ok).toBe(false);
    expect(parseExtraction('[1,2]').ok).toBe(false);
    expect(parseExtraction('null').ok).toBe(false);
  });

  it('drops one bad item without losing the page, and counts it', () => {
    const r = parseExtraction(
      JSON.stringify({ ...good, amounts: [good.amounts[0], { label: 'Broken', value: 'abc' }, { value: 5 }], dates: 'nope' }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.amounts).toHaveLength(1);
      expect(r.dropped).toBe(3);
    }
  });

  it('reads numbers written as strings in either separator style', () => {
    const r = parseExtraction(
      JSON.stringify({
        ...good,
        amounts: [
          { label: 'a', value: '$1,240.50', currency: 'USD', evidence: '' },
          { label: 'b', value: '1.240,50', currency: 'EUR', evidence: '' },
        ],
      }),
    );
    expect(r.ok && r.value.amounts.map((a) => a.value)).toEqual([1240.5, 1240.5]);
  });

  it('falls back to safe values for unknown enums and missing fields', () => {
    const r = parseExtraction(JSON.stringify({ documentType: 'spaceship', redFlags: [{ type: 'weird', evidence: 'x' }] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.documentType).toBe('other');
      expect(r.value.redFlags[0]!.type).toBe('other');
      expect(r.value.amounts).toEqual([]);
      expect(r.value.plainSummary).toBe('');
    }
  });

  it('cuts overlong strings instead of rejecting them', () => {
    const r = parseExtraction(JSON.stringify({ ...good, plainSummary: 'x'.repeat(5000), obligations: ['y'.repeat(2000)] }));
    expect(r.ok && r.value.plainSummary.length).toBe(1200);
    expect(r.ok && r.value.obligations[0]!.length).toBe(400);
  });

  it('caps the number of items', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ label: `L${i}`, value: i, currency: 'USD', evidence: '' }));
    const r = parseExtraction(JSON.stringify({ ...good, amounts: many }));
    expect(r.ok && r.value.amounts.length).toBe(40);
    expect(r.ok && r.dropped).toBeGreaterThan(0);
  });

  it('treats markup in model text as plain text (it is never rendered as HTML)', () => {
    const r = parseExtraction(JSON.stringify({ ...good, plainSummary: '<img src=x onerror=alert(1)>' }));
    expect(r.ok && r.value.plainSummary).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('parseTranscript', () => {
  it('keeps valid sensitive spans and ignores malformed ones', () => {
    const r = parseTranscript(
      JSON.stringify({ transcript: 'Jane Roe, 12 Oak Street', sensitive: [{ text: 'Jane Roe', kind: 'name' }, { text: 'x', kind: 'name' }, { text: 'Oak', kind: 'planet' }] }),
    );
    expect(r.ok && r.value.sensitive).toEqual([{ text: 'Jane Roe', kind: 'name' }]);
  });
  it('fails on an empty transcript', () => {
    expect(parseTranscript(JSON.stringify({ transcript: '  ', sensitive: [] })).ok).toBe(false);
  });
});

describe('parseQuestions', () => {
  it('parses questions and a summary', () => {
    const r = parseQuestions(JSON.stringify({ questions: [{ question: 'Why was the lab panel billed twice?', why: 'It appears twice.' }], summary: 'Short.' }));
    expect(r.ok && r.value.questions).toHaveLength(1);
  });
  it('fails when there is nothing usable', () => {
    expect(parseQuestions(JSON.stringify({ questions: [], summary: '' })).ok).toBe(false);
  });
});
