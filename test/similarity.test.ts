import { describe, expect, it } from 'vitest';
import { labelSimilarity, sameParty, sentenceSimilarity } from '../src/core/similarity.js';

describe('similarity', () => {
  it('treats containment as a match', () => {
    expect(labelSimilarity('Total', 'Total amount due')).toBe(1);
  });
  it('knows a few bill synonyms', () => {
    expect(labelSimilarity('Balance due', 'Amount owed')).toBeGreaterThanOrEqual(0.5);
  });
  it('scores unrelated labels at zero', () => {
    expect(labelSimilarity('Lab panel', 'Security deposit')).toBe(0);
  });
  it('handles plurals', () => {
    expect(labelSimilarity('Late fee', 'Late fees')).toBe(1);
  });
  it('scores sentences by shared content words', () => {
    expect(sentenceSimilarity('Pay within 30 days of the statement date', 'Payment due in 30 days')).toBeGreaterThan(0.34);
    expect(sentenceSimilarity('Pay within 30 days', 'Renew the lease in June')).toBeLessThan(0.2);
  });
  it('matches parties across titles and legal suffixes', () => {
    expect(sameParty('Mercy General Hospital', 'Mercy General Hospital, Inc.')).toBe(true);
    expect(sameParty('Dr. Anna Lopez', 'Anna Lopez')).toBe(true);
    expect(sameParty('Mercy General', 'Riverbend Properties')).toBe(false);
  });
});
