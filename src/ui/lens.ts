import { svg } from './dom.js';

/**
 * Two overlapping circles. The area where they overlap is exactly `score` of one circle's area, so
 * the picture is a true read-out of the agreement score instead of a decoration. It is also the logo.
 */

/** Overlap area of two equal circles of radius r at centre distance d, as a fraction of one circle's area. */
export function overlapFraction(d: number, r = 1): number {
  if (d <= 0) return 1;
  if (d >= 2 * r) return 0;
  const a = 2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d);
  return a / (Math.PI * r * r);
}

/** The centre distance, in units of r (0 to 2), that makes the overlap `score` of a circle. */
export function distanceForScore(score: number): number {
  const s = Math.min(1, Math.max(0, score));
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (overlapFraction(mid) > s) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

let uid = 0;

export interface LensOptions {
  /** Agreement score from 0 to 1, or null when there is no second reading yet. */
  score: number | null;
  size?: number;
  /** Draw "On this device" and "Cloud" under the circles. */
  labels?: boolean;
  title?: string;
}

export function lens({ score, size = 220, labels = false, title }: LensOptions): SVGSVGElement {
  const r = 46;
  const pad = 6;
  const gap = 14; // the circles sit this far apart when there is no second reading yet
  const W = 4 * r + gap + pad * 2; // room for two circles side by side, even at their widest
  const H = 2 * r + pad * 2 + (labels ? 22 : 0);
  const cy = pad + r;
  const id = `lens-clip-${(uid += 1)}`;

  // With no score the circles sit apart, the right one dashed: a second opinion that has not happened.
  const d = score === null ? 2 * r + gap : distanceForScore(score) * r;
  const ax = W / 2 - d / 2;
  const bx = W / 2 + d / 2;

  const root = svg('svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: size,
    height: Math.round((size * H) / W),
    role: 'img',
    'aria-label': title ?? (score === null ? 'No second reading yet' : `The two readings agree on ${Math.round(score * 100)} percent of fields`),
    class: 'lens',
  });
  root.append(
    svg('defs', {}, svg('clipPath', { id }, svg('circle', { cx: ax, cy, r }))),
    svg('circle', { cx: ax, cy, r, class: 'lens-a' }),
    svg('circle', { cx: bx, cy, r, class: score === null ? 'lens-b lens-b-empty' : 'lens-b' }),
  );
  if (score !== null && score > 0) root.append(svg('circle', { cx: bx, cy, r, class: 'lens-overlap', 'clip-path': `url(#${id})` }));
  if (labels) {
    const left = svg('text', { x: pad + r, y: cy + r + 17, 'text-anchor': 'middle', class: 'lens-label' });
    left.textContent = 'On this device';
    const right = svg('text', { x: W - pad - r, y: cy + r + 17, 'text-anchor': 'middle', class: 'lens-label' });
    right.textContent = 'Cloud';
    root.append(left, right);
  }
  return root;
}
