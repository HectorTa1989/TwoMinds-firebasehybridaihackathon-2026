import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, isDayMonthSwap, normalizeCurrency, parseIsoDate, roundMoney } from '../src/core/normalize.js';

describe('normalize', () => {
  it('maps symbols and codes to ISO-like codes', () => {
    expect(normalizeCurrency('$')).toBe('USD');
    expect(normalizeCurrency('eur')).toBe('EUR');
    expect(normalizeCurrency('')).toBeNull();
    expect(normalizeCurrency('dollars')).toBeNull();
  });
  it('rounds to cents', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(10.004)).toBe(10);
  });
  it('formats money with and without a currency', () => {
    expect(formatMoney(1245, 'USD')).toBe('$1,245.00');
    expect(formatMoney(1245, null)).toBe('1,245.00');
    expect(formatMoney(5, 'ZZZ9')).toBe('5.00');
  });
  it('parses only real calendar dates', () => {
    expect(parseIsoDate('2026-12-01')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('12/01/2026')).toBeNull();
    expect(parseIsoDate('2026-1-1')).toBeNull();
  });
  it('spots a day and month swap', () => {
    expect(isDayMonthSwap({ y: 2026, m: 3, d: 4 }, { y: 2026, m: 4, d: 3 })).toBe(true);
    expect(isDayMonthSwap({ y: 2026, m: 3, d: 3 }, { y: 2026, m: 3, d: 3 })).toBe(false);
    expect(isDayMonthSwap({ y: 2026, m: 3, d: 4 }, { y: 2025, m: 4, d: 3 })).toBe(false);
  });
  it('formats dates', () => {
    expect(formatDate({ y: 2026, m: 12, d: 1 })).toBe('December 1, 2026');
  });
});
