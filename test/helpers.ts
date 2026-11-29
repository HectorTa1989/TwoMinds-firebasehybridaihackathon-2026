import type { Extraction } from '../src/core/schema.js';

export const ex = (over: Partial<Extraction> = {}): Extraction => ({
  documentType: 'medical_bill',
  parties: [],
  amounts: [],
  dates: [],
  obligations: [],
  redFlags: [],
  plainSummary: '',
  ...over,
});

export const amt = (label: string, value: number, currency = 'USD', evidence = `${label} ${value}`) => ({ label, value, currency, evidence });
export const dt = (label: string, isoDate: string, evidence = `${label} ${isoDate}`) => ({ label, isoDate, evidence });
