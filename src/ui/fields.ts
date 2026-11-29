import type { FieldKind, FieldResult, FieldStatus, PageReconciliation, Side } from '../core/reconcile.js';
import { RED_FLAG_LABEL, type Extraction } from '../core/schema.js';
import { formatMoney, formatDate, normalizeCurrency, parseIsoDate } from '../core/normalize.js';
import { append, h, svg, plural } from './dom.js';
import type { AppContext } from './context.js';

const KIND_LABEL: Record<FieldKind, string> = {
  documentType: 'Document type',
  party: 'Party',
  amount: 'Amount',
  date: 'Date',
  obligation: 'Obligation',
  redFlag: 'Red flag',
};

export const STATUS_LABEL: Record<FieldStatus, string> = {
  agree: 'Agree',
  disagree: 'Disagree',
  'only-device': 'One model only',
  'only-cloud': 'One model only',
};

const statusClass = (s: FieldStatus): 'agree' | 'disagree' | 'only' => (s === 'agree' ? 'agree' : s === 'disagree' ? 'disagree' : 'only');

/** Status is shown by icon and words as well as colour, so it never depends on colour alone. */
export function statusIcon(s: FieldStatus): SVGSVGElement {
  const kind = statusClass(s);
  const root = svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true', class: 'icon' });
  if (kind === 'agree') root.append(svg('path', { d: 'M3 8.5l3.2 3L13 4.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  else if (kind === 'disagree') root.append(svg('path', { d: 'M3 5.5h10M3 10.5h10M10 2.5l-4 11', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
  else
    root.append(
      svg('circle', { cx: 8, cy: 8, r: 5.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }),
      svg('path', { d: 'M8 2.8a5.2 5.2 0 0 1 0 10.4z', fill: 'currentColor' }),
    );
  return root;
}

export function statusChip(s: FieldStatus): HTMLElement {
  return h('span', { class: `chip chip-${statusClass(s)}` }, statusIcon(s), STATUS_LABEL[s]);
}

function sideBlock(title: string, side: Side | null, missing: string): HTMLElement {
  if (!side) {
    return h('section', { class: 'side side-missing' }, h('h5', {}, title), h('p', { class: 'value muted' }, missing));
  }
  return h(
    'section',
    { class: 'side' },
    h('h5', {}, title),
    h('p', { class: 'value' }, side.display),
    side.label && side.label !== side.display ? h('p', { class: 'side-label' }, side.label) : null,
    side.evidence ? h('blockquote', { class: 'evidence' }, side.evidence) : h('p', { class: 'evidence none' }, 'No quote given'),
  );
}

function fieldCard(f: FieldResult): HTMLElement {
  const kind = statusClass(f.status);
  return h(
    'article',
    { class: `field field-${kind}`, 'data-field': f.id },
    h('header', {}, statusChip(f.status), h('h4', {}, f.title), h('span', { class: 'kind' }, KIND_LABEL[f.kind])),
    h(
      'div',
      { class: 'sides' },
      sideBlock('On this device', f.device, 'Not reported'),
      sideBlock('Cloud', f.cloud, 'Not reported'),
    ),
    f.note ? h('p', { class: 'note' }, f.note) : null,
  );
}

function agreeRow(f: FieldResult): HTMLElement {
  const v = f.device ?? f.cloud;
  const differentWords = f.device && f.cloud && f.device.display !== f.cloud.display;
  return h(
    'li',
    { class: 'agree-row', 'data-field': f.id },
    statusChip('agree'),
    h('span', { class: 'agree-title' }, f.title),
    h('span', { class: 'agree-value' }, v?.display ?? ''),
    differentWords || f.note ? h('span', { class: 'agree-note' }, f.note ?? '') : null,
  );
}

/** Groups a page's fields by what the person should do next, most important first. */
export function renderFieldList(ctx: AppContext, rec: PageReconciliation, key: string): HTMLElement {
  const disagree = rec.fields.filter((f) => f.status === 'disagree');
  const only = rec.fields.filter((f) => f.status === 'only-device' || f.status === 'only-cloud');
  const agree = rec.fields.filter((f) => f.status === 'agree');
  const root = h('div', { class: 'fieldlist' });

  if (disagree.length) {
    root.append(
      h(
        'section',
        { class: 'group group-disagree' },
        h('h3', {}, `Worth double-checking (${disagree.length})`),
        h('p', { class: 'group-help' }, 'The two readings differ here. That does not mean either one is wrong. Compare both quotes with your original.'),
        ...disagree.map(fieldCard),
      ),
    );
  }
  if (only.length) {
    root.append(
      h(
        'section',
        { class: 'group group-only' },
        h('h3', {}, `Reported by one model only (${only.length})`),
        h('p', { class: 'group-help' }, 'One reading found this and the other did not mention it. Look for it on the page.'),
        ...only.map(fieldCard),
      ),
    );
  }
  if (agree.length) {
    const id = `${key}:agree`;
    const d = h('details', { class: 'group group-agree', open: ctx.open.has(id) }, h('summary', {}, `Both readings match (${agree.length})`), h('ul', { class: 'agree-list' }, ...agree.map(agreeRow)));
    d.addEventListener('toggle', () => (d.open ? ctx.open.add(id) : ctx.open.delete(id)));
    root.append(d);
  }
  if (!disagree.length && !only.length) {
    root.prepend(h('p', { class: 'all-agree' }, 'The two readings agree on every field they compared. That is a good sign, not a guarantee. Check anything important against the original.'));
  }
  return root;
}

// ---- a single reading (before the second opinion, or in cloud-only mode) -----------------------

const money = (a: Extraction['amounts'][number]) => formatMoney(a.value, normalizeCurrency(a.currency));
const dateText = (d: Extraction['dates'][number]) => {
  const p = parseIsoDate(d.isoDate);
  return p ? formatDate(p) : d.isoDate;
};

export function renderSingle(e: Extraction, who: 'On this device' | 'Cloud'): HTMLElement {
  const root = h('div', { class: 'single' });
  if (e.plainSummary) root.append(h('p', { class: 'plain-summary' }, e.plainSummary));
  const block = (title: string, rows: HTMLElement[]) =>
    rows.length ? h('section', { class: 'single-block' }, h('h4', {}, `${title} (${rows.length})`), h('ul', { class: 'single-list' }, ...rows)) : null;

  append(root, [
    block(
      'Amounts',
      e.amounts.map((a) => h('li', {}, h('span', { class: 'single-label' }, a.label), h('span', { class: 'single-value' }, money(a)), a.evidence ? h('blockquote', { class: 'evidence' }, a.evidence) : null)),
    ),
    block(
      'Dates',
      e.dates.map((d) => h('li', {}, h('span', { class: 'single-label' }, d.label), h('span', { class: 'single-value' }, dateText(d)), d.evidence ? h('blockquote', { class: 'evidence' }, d.evidence) : null)),
    ),
    block('What you need to do', e.obligations.map((o) => h('li', {}, h('span', { class: 'single-label' }, o)))),
    block(
      'Worth a second look',
      e.redFlags.map((f) => h('li', {}, h('span', { class: 'single-label' }, RED_FLAG_LABEL[f.type]), f.evidence ? h('blockquote', { class: 'evidence' }, f.evidence) : null)),
    ),
    block('Named on this page', e.parties.map((p) => h('li', {}, h('span', { class: 'single-label' }, p)))),
  ]);
  if (!e.amounts.length && !e.dates.length && !e.obligations.length && !e.redFlags.length) {
    root.append(h('p', { class: 'muted' }, `${who} did not find any amounts, dates or obligations on this page.`));
  }
  return root;
}

export const countText = (c: { agree: number; disagree: number; onlyDevice: number; onlyCloud: number }): string =>
  `${c.agree} agree, ${c.disagree} to double-check, ${plural(c.onlyDevice + c.onlyCloud, 'field')} from one model only`;
