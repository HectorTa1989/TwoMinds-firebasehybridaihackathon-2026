const SYMBOL_TO_CODE: Record<string, string> = { $: 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', 'C$': 'CAD', 'A$': 'AUD' };

/** A 3-letter ISO-like code, or null when the model gave nothing usable. */
export function normalizeCurrency(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (SYMBOL_TO_CODE[t]) return SYMBOL_TO_CODE[t]!;
  const up = t.toUpperCase();
  return /^[A-Z]{3}$/.test(up) ? up : null;
}

/** Rounds half away from zero to cents, without the 1.005 -> 1.00 floating-point trap. */
export const roundMoney = (n: number): number => {
  const a = Math.abs(n);
  const s = String(a);
  const r = s.includes('e') ? Math.round(a * 100) / 100 : Math.round(Number(`${s}e2`)) / 100;
  return n < 0 ? -r : r;
};

export function formatMoney(value: number, currency: string | null): string {
  const v = roundMoney(value);
  if (currency) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(v);
    } catch {
      /* unknown code: fall through to a plain number */
    }
  }
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

export interface IsoDate {
  y: number;
  m: number;
  d: number;
}

/** Strict YYYY-MM-DD with a real calendar check; anything else is null. */
export function parseIsoDate(raw: string): IsoDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export const isoKey = (d: IsoDate): string => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;

/** True when swapping day and month turns one date into the other, the classic 03/04 versus 04/03 trap. */
export function isDayMonthSwap(a: IsoDate, b: IsoDate): boolean {
  return a.y === b.y && a.m === b.d && a.d === b.m && a.m !== a.d;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatDate(d: IsoDate): string {
  return `${MONTHS[d.m - 1]} ${d.d}, ${d.y}`;
}
