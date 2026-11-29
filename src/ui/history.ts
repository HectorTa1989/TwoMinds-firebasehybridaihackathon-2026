import { reconcileDocument } from '../core/reconcile.js';
import { DOCUMENT_TYPE_LABEL } from '../core/schema.js';
import type { HistoryItem } from '../data.js';
import type { Actions } from './actions.js';
import type { AppContext } from './context.js';
import { append, h, pct, plural } from './dom.js';
import { renderFieldList, renderSingle } from './fields.js';
import { lens } from './lens.js';

export interface HistoryActions {
  reload(): void;
  open(id: string | null): void;
  remove(id: string): void;
  removeAll(): void;
}

const when = (ms: number | null) => (ms === null ? 'just now' : new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));

function detail(ctx: AppContext, item: HistoryItem): HTMLElement {
  const a = item.analysis;
  const rec = reconcileDocument(a.pages, { tolerance: a.tolerance });
  const root = h('div', { class: 'history-detail' });
  append(root, [
    h('p', { class: 'muted' }, `Saved ${when(item.createdAtMs)}. This view is rebuilt from the saved facts. The original page images were never stored.`),
    a.redacted ? h('p', { class: 'badge badge-neutral' }, 'Names, addresses and ID-like numbers were left out when this was saved.') : null,
  ]);
  a.pages.forEach((p, i) => {
    const pr = rec.pages[i];
    root.append(
      h(
        'section',
        { class: 'card page' },
        h('header', { class: 'page-head' }, h('div', {}, h('h2', {}, `Page ${i + 1}`), h('p', { class: 'muted' }, pr && pr.score !== null ? `${pct(pr.score)} of compared fields agree` : 'Read on this device only'))),
        pr ? renderFieldList(ctx, pr, `h${item.id}:${i}`) : renderSingle(p.device, 'On this device'),
      ),
    );
  });
  if (a.questions) {
    root.append(
      h(
        'section',
        { class: 'card questions' },
        h('h2', {}, 'Questions and summary'),
        h('ol', { class: 'qlist' }, ...a.questions.questions.map((q) => h('li', {}, h('p', { class: 'q' }, q.question), q.why ? h('p', { class: 'why' }, q.why) : null))),
        a.questions.summary ? h('div', { class: 'prose' }, ...a.questions.summary.split(/\n{2,}/).map((para) => h('p', {}, para))) : null,
      ),
    );
  }
  return root;
}

export function renderHistory(ctx: AppContext, _actions: Actions, ha: HistoryActions): HTMLElement {
  const hs = ctx.history;
  const root = h('div', { class: 'history' }, h('h1', {}, 'Saved results'));
  if (!ctx.services) return (root.append(h('p', { class: 'muted' }, 'History needs a Firebase project.')), root);

  if (hs.openId) {
    const item = hs.items.find((i) => i.id === hs.openId);
    root.append(h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ha.open(null) }, 'Back to the list')));
    if (item) root.append(detail(ctx, item));
    return root;
  }

  root.append(h('p', { class: 'muted' }, 'Only structured results are stored, under your account. Your photos and PDFs never are.'));
  if (hs.status === 'loading') root.append(h('p', { role: 'status' }, 'Loading…'));
  if (hs.status === 'error') root.append(h('div', { class: 'state state-error', role: 'alert' }, h('strong', {}, 'Could not load your saved results.'), h('p', {}, hs.message ?? ''), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ha.reload() }, 'Try again'))));
  if (hs.status === 'ready' && !hs.items.length) root.append(h('div', { class: 'state' }, h('strong', {}, 'Nothing saved yet.'), h('p', {}, 'After you read a document, choose Save results to keep it here.')));

  if (hs.items.length) {
    const list = h('ul', { class: 'history-list' });
    for (const it of hs.items) {
      const a = it.analysis;
      list.append(
        h(
          'li',
          { class: 'history-item' },
          lens({ score: a.agreement.score, size: 72 }),
          h('div', { class: 'history-meta' }, h('strong', {}, DOCUMENT_TYPE_LABEL[a.documentType]), h('span', { class: 'muted' }, `${when(it.createdAtMs)} · ${plural(a.pageCount, 'page')} · ${a.agreement.score === null ? 'device only' : `${pct(a.agreement.score)} agree`}`)),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ha.open(it.id) }, 'Open'), h('button', { class: 'btn', type: 'button', onclick: () => ha.remove(it.id) }, 'Delete')),
        ),
      );
    }
    root.append(list, h('div', { class: 'row' }, h('button', { class: 'btn btn-danger', type: 'button', onclick: () => ha.removeAll() }, 'Delete everything I have saved')));
  }
  if (hs.message) root.append(h('p', { class: 'hint', role: 'status' }, hs.message));
  return root;
}
