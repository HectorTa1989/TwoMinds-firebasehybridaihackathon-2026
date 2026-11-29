const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'for', 'to', 'in', 'on', 'at', 'by', 'with', 'is', 'are', 'be', 'your', 'you', 'this', 'that', 'will', 'shall', 'may']);

// Words that mean the same thing on bills and leases. Deliberately short: a wrong merge hides a real disagreement.
const CANON: Record<string, string> = {
  balance: 'due',
  owed: 'due',
  owe: 'due',
  outstanding: 'due',
  payable: 'due',
  fee: 'charge',
  fees: 'charge',
  charges: 'charge',
  payment: 'pay',
  payments: 'pay',
};

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .map((t) => CANON[t] ?? (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

/** Overlap coefficient: how much of the shorter label is contained in the longer one. */
export function labelSimilarity(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (A.size === 0 || B.size === 0) return A.size === B.size ? 1 : 0;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit += 1;
  return hit / Math.min(A.size, B.size);
}

/** Jaccard on content words, for whole sentences where containment would be too forgiving. */
export function sentenceSimilarity(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (A.size === 0 && B.size === 0) return 1;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit += 1;
  return hit / (A.size + B.size - hit || 1);
}

const TITLE = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'inc', 'llc', 'ltd', 'co', 'corp', 'the', 'of', 'and', 'md', 'pa']);

function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t && !TITLE.has(t)),
  );
}

/** Same party if the token sets are equal, or one contains the other and they share a real word. */
export function sameParty(a: string, b: string): boolean {
  const A = nameTokens(a);
  const B = nameTokens(b);
  if (A.size === 0 || B.size === 0) return false;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  for (const t of small) if (!big.has(t)) return false;
  return [...small].some((t) => t.length >= 3);
}
