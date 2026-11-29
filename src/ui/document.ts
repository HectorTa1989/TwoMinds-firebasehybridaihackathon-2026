import { deviceReady } from '../ai/device.js';
import { DISCLAIMER, AUDIENCE } from '../core/prompts.js';
import type { DocumentReconciliation } from '../core/reconcile.js';
import { DOCUMENT_TYPE_LABEL } from '../core/schema.js';
import { formatBytes } from '../core/payload.js';
import type { PageState, PassBState } from '../state/types.js';
import type { Actions } from './actions.js';
import { deviceBanner } from './banners.js';
import type { AppContext } from './context.js';
import { append, h, pct, plural } from './dom.js';
import { renderFieldList, renderSingle } from './fields.js';
import { lens } from './lens.js';

// ---- small pieces -------------------------------------------------------------------------------

const retryText = (r: { attempt: number; maxAttempts: number; delayMs: number; at: number }): HTMLElement => {
  const until = r.at + r.delayMs;
  const secs = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  return h(
    'p',
    { class: 'retry', role: 'status' },
    `Attempt ${r.attempt} of ${r.maxAttempts} did not go through. Trying again in `,
    h('span', { 'data-until': until }, secs > 0 ? `${secs} s` : 'a moment'),
    '.',
  );
};

function errorCard(title: string, hint: string, actions: Array<HTMLElement>): HTMLElement {
  return h('div', { class: 'state state-error', role: 'alert' }, h('strong', {}, title), h('p', {}, hint), actions.length ? h('div', { class: 'row' }, ...actions) : null);
}

const btn = (label: string, onclick: () => void, kind: 'primary' | 'plain' = 'plain', disabled = false) =>
  h('button', { class: kind === 'primary' ? 'btn btn-primary' : 'btn', type: 'button', disabled, onclick }, label);

// ---- Pass B card per page -----------------------------------------------------------------------

function passBState(b: PassBState, actions: Actions, ctx: AppContext): HTMLElement | null {
  switch (b.status) {
    case 'running':
      return h(
        'div',
        { class: 'state state-busy', role: 'status' },
        h('strong', {}, 'Asking the cloud model…'),
        b.retry ? retryText(b.retry) : h('p', {}, 'Your on-device result stays visible while this runs.'),
      );
    case 'pending':
      return h(
        'div',
        { class: 'state state-pending', role: 'status' },
        h('strong', {}, 'Second opinion pending'),
        h('p', {}, ctx.online ? 'Review what would be sent, then tap Send. Nothing goes out until you do.' : 'You are offline. This page was read on this device. The cloud model can look at it once you are back online and you choose to send it.'),
        ctx.online ? h('div', { class: 'row' }, btn('Review and send', () => actions.openPassBConsent(), 'primary')) : null,
      );
    case 'error':
      return errorCard(b.error.title, b.error.hint, [
        btn('Try again with the same content', () => actions.retryPassB(), 'primary'),
        btn('Review what is sent', () => actions.openPassBConsent()),
      ]);
    case 'off':
      return h('div', { class: 'state state-off', role: 'status' }, h('strong', {}, 'The cloud pass is switched off.'), h('p', {}, 'The app owner paused it with a Remote Config setting. Your on-device result is complete.'));
    default:
      return null;
  }
}

function pageStatusChips(p: PageState, ctx: AppContext): HTMLElement {
  const a =
    p.a.status === 'done' ? 'Read on this device' : p.a.status === 'running' ? 'Reading on this device…' : p.a.status === 'error' ? 'Device read failed' : p.a.status === 'skipped' ? 'Not read on device' : 'Waiting';
  const b =
    p.b.status === 'done' ? 'Second opinion in' : p.b.status === 'running' ? 'Asking cloud…' : p.b.status === 'pending' ? 'Second opinion pending' : p.b.status === 'error' ? 'Cloud error' : p.b.status === 'off' ? 'Cloud pass off' : ctx.session.store.get().cloudOnly ? '' : 'No second opinion yet';
  return h('div', { class: 'page-chips' }, h('span', { class: `pchip pchip-${p.a.status}` }, a), b ? h('span', { class: `pchip pchip-b-${p.b.status}` }, b) : null);
}

// ---- one page ---------------------------------------------------------------------------------

function pageBody(ctx: AppContext, actions: Actions, p: PageState, rec: DocumentReconciliation | null): HTMLElement {
  const root = h('div', { class: 'page-body' });
  const pageRec = rec?.pages[p.index] ?? null;

  if (p.a.status === 'running') {
    root.append(h('div', { class: 'state state-busy', role: 'status' }, h('strong', {}, 'Reading this page on your device…'), h('p', {}, 'Nothing leaves your device during this step. A small on-device model can take a little while.')));
  }
  if (p.a.status === 'error') {
    root.append(errorCard(p.a.error.title, p.a.error.hint, [btn('Read this page again', () => actions.retryPassA(p.index), 'primary')]));
  }
  if (p.a.status === 'idle' && !ctx.session.store.get().cloudOnly) {
    root.append(h('div', { class: 'state state-pending' }, h('strong', {}, 'Waiting for the on-device model.'), h('p', {}, 'This page will be read on your device as soon as the model is ready.')));
  }

  if (pageRec) {
    root.append(renderFieldList(ctx, pageRec, `p${p.index}`));
    return root;
  }

  if (p.a.status === 'done') {
    root.append(h('p', { class: 'badge badge-neutral' }, 'Read on this device. Not yet checked by a second model.'));
    if (p.a.dropped) root.append(h('p', { class: 'muted' }, `${plural(p.a.dropped, 'item')} in the model's answer could not be used and ${p.a.dropped === 1 ? 'was' : 'were'} left out.`));
    root.append(renderSingle(p.a.value, 'On this device'));
  }
  if (p.b.status === 'done' && p.a.status !== 'done') {
    root.append(h('p', { class: 'badge badge-warn' }, 'Unverified by a second model. Only the cloud model read this page.'));
    if (p.b.dropped) root.append(h('p', { class: 'muted' }, `${plural(p.b.dropped, 'item')} in the model's answer could not be used and ${p.b.dropped === 1 ? 'was' : 'were'} left out.`));
    root.append(renderSingle(p.b.value, 'Cloud'));
  }
  const state = passBState(p.b, actions, ctx);
  if (state) root.append(state);
  return root;
}

// ---- summary and call to action -----------------------------------------------------------------

function summaryPanel(ctx: AppContext, rec: DocumentReconciliation | null): HTMLElement {
  const d = ctx.session.store.get();
  const readPages = d.pages.filter((p) => p.a.status === 'done').length;
  const scored = rec && rec.score !== null;
  const c = rec?.counts;
  return h(
    'section',
    { class: 'card summary', 'aria-label': 'Agreement summary' },
    h('div', { class: 'summary-lens' }, lens({ score: scored ? rec!.score : null, size: 200, labels: true })),
    h(
      'div',
      { class: 'summary-text' },
      scored
        ? h('h2', {}, `${pct(rec!.score)} of compared fields agree`)
        : h('h2', {}, d.cloudOnly ? 'Read by the cloud model only' : readPages ? 'Read on your device' : 'Getting ready'),
      scored && c
        ? h(
            'ul',
            { class: 'counts' },
            h('li', { class: 'count count-agree' }, h('strong', {}, String(c.agree)), ' agree'),
            h('li', { class: 'count count-disagree' }, h('strong', {}, String(c.disagree)), ' worth double-checking'),
            h('li', { class: 'count count-only' }, h('strong', {}, String(c.onlyDevice + c.onlyCloud)), ' from one model only'),
          )
        : h('p', {}, d.cloudOnly ? 'Nothing has been checked by a second model, so treat every figure as unverified.' : 'A second reading is what turns this into a check. Until then, nothing here has been verified.'),
      scored ? h('p', { class: 'muted' }, 'Disagreement is not proof of an error. It marks where to look twice.') : null,
    ),
  );
}

function callToAction(ctx: AppContext, actions: Actions): HTMLElement | null {
  const d = ctx.session.store.get();
  const st = ctx.settings();
  if (!d.pages.length) return null;
  const anyDone = d.pages.some((p) => p.b.status === 'done');
  const allDone = d.pages.every((p) => p.b.status === 'done');
  const running = d.pages.some((p) => p.b.status === 'running');
  const reading = d.pages.some((p) => p.a.status === 'running');
  if (allDone || running) return null;

  const readyToAsk = d.cloudOnly || d.pages.every((p) => p.a.status === 'done' || p.a.status === 'error');
  let why: string | null = null;
  if (!st.cloudPassEnabled) why = 'The cloud pass is switched off by the app owner. Your on-device result is complete.';
  else if (!ctx.online) why = 'You are offline. The second opinion is pending until you are back online.';
  else if (reading) why = 'Waiting for the on-device read to finish.';
  else if (!readyToAsk) why = 'Waiting for the on-device model.';

  const label = d.cloudOnly ? 'Send to the cloud model (unverified)' : anyDone ? 'Send the remaining pages for a second opinion' : 'Get a second opinion from the cloud model';
  return h(
    'section',
    { class: 'card cta' },
    h('div', {}, h('h3', {}, d.cloudOnly ? 'Read with the cloud model' : 'Ask the cloud model to read the same pages'), h('p', {}, 'You will see exactly what would leave your device first. Nothing is sent until you tap Send.')),
    h('div', { class: 'cta-action' }, btn(label, () => actions.openPassBConsent(), 'primary', why !== null), why ? h('p', { class: 'hint', role: 'status' }, why) : null),
  );
}

/** Shown when the document is loaded but the on-device model is not ready. */
function deviceWait(ctx: AppContext, actions: Actions): HTMLElement | null {
  const d = ctx.session.store.get();
  if (d.cloudOnly || !d.pages.length) return null;
  if (deviceReady(ctx.device.availability) || d.pages.some((p) => p.a.status === 'done' || p.a.status === 'running')) return null;
  const a = ctx.device.availability;
  const canWait = a === 'downloadable' || a === 'downloading' || a === 'unknown';
  return h(
    'section',
    { class: 'card state-wait' },
    h('h3', {}, canWait ? 'Your page is loaded. The on-device model is not ready yet.' : 'This browser cannot read the page on your device.'),
    h('p', {}, canWait ? 'Download the model once and the page is read privately on this device, with nothing sent anywhere.' : 'You can still get a reading from the cloud model. It will be marked as unverified, because no second model has checked it.'),
    deviceBanner(ctx),
    h(
      'div',
      { class: 'row' },
      btn('Continue with the cloud model only', () => actions.useCloudOnly(), canWait ? 'plain' : 'primary'),
    ),
    h('p', { class: 'badge badge-warn' }, 'Cloud only means unverified by a second model.'),
  );
}

// ---- questions and summary (cloud call 2) -----------------------------------------------------

function questionsSection(ctx: AppContext, actions: Actions, rec: DocumentReconciliation | null): HTMLElement | null {
  if (!rec || rec.score === null) return null;
  const q = ctx.session.store.get().questions;
  const type = ctx.session.documentType();
  const audience = AUDIENCE[type];
  const root = h('section', { class: 'card questions' }, h('h2', {}, `Questions to ask ${audience}`));
  if (q.status === 'idle') {
    root.append(
      h('p', {}, 'A separate step turns the disagreements and red flags into questions you can ask, and a one-page plain-language summary you can copy. It is a second request, so you approve it separately.'),
      h('div', { class: 'row' }, btn('Write questions and a summary', () => actions.openQuestionsConsent(), 'primary')),
    );
  } else if (q.status === 'running') {
    root.append(h('div', { class: 'state state-busy', role: 'status' }, h('strong', {}, q.where === 'cloud' ? 'Writing with the cloud model…' : 'Writing on this device…'), q.retry ? retryText(q.retry) : null));
  } else if (q.status === 'error') {
    root.append(errorCard(q.error.title, q.error.hint, [btn('Review and try again', () => actions.openQuestionsConsent(), 'primary')]));
  } else {
    const { questions, summary } = q.value;
    const qText = questions.map((x, i) => `${i + 1}. ${x.question}`).join('\n');
    const copyBtn = (label: string, text: string) => {
      const b = h('button', { class: 'btn', type: 'button' }, label);
      b.addEventListener('click', async () => {
        const ok = await actions.copy(text);
        b.textContent = ok ? 'Copied' : 'Copy failed. Select the text instead.';
        setTimeout(() => (b.textContent = label), 2000);
      });
      return b;
    };
    append(root, [
      h('p', { class: 'muted' }, q.where === 'cloud' ? 'Written by the cloud model.' : 'Written on this device. Nothing was sent.'),
      h('ol', { class: 'qlist' }, ...questions.map((x) => h('li', {}, h('p', { class: 'q' }, x.question), x.why ? h('p', { class: 'why' }, x.why) : null))),
      h('div', { class: 'row' }, copyBtn('Copy questions', qText)),
      summary ? h('div', { class: 'summary-doc' }, h('h3', {}, 'One-page summary'), h('div', { class: 'prose' }, ...summary.split(/\n{2,}/).map((para) => h('p', {}, para))), h('div', { class: 'row' }, copyBtn('Copy summary', summary), copyBtn('Copy both', `${qText}\n\n${summary}\n\n${DISCLAIMER}`))) : null,
      h('p', { class: 'disclaimer' }, DISCLAIMER),
    ]);
  }
  return root;
}

// ---- saving -------------------------------------------------------------------------------------

function saveSection(ctx: AppContext, actions: Actions, rec: DocumentReconciliation | null): HTMLElement | null {
  const d = ctx.session.store.get();
  if (!d.pages.length || d.phase !== 'ready') return null;
  const can = ctx.session.canSave();
  const redact = h('input', { type: 'checkbox', id: 'save-redact', checked: true });
  const signedIn = ctx.account.signedIn;
  const root = h('section', { class: 'card save' }, h('h2', {}, 'Save these results'));
  root.append(
    h('p', {}, 'Only the extracted facts are saved to your account: amounts, dates, quotes and summaries. Your photo or PDF is never uploaded or stored.'),
  );
  if (!ctx.services) {
    root.append(h('p', { class: 'muted' }, 'Saving needs a Firebase project.'));
    return root;
  }
  if (!signedIn) root.append(h('p', { class: 'muted' }, 'Saving is unavailable right now because the app could not sign in. Check the notes in Judge Mode.'));
  else if (!can.ok) root.append(h('p', { class: 'muted' }, can.reason));
  else {
    root.append(
      h('label', { class: 'check' }, redact, ' Leave out names, addresses and ID-like numbers'),
      h(
        'div',
        { class: 'row' },
        btn(d.saved.status === 'saving' ? 'Saving…' : 'Save results', () => actions.save((redact as HTMLInputElement).checked), 'primary', d.saved.status === 'saving'),
        rec ? h('span', { class: 'hint' }, 'Includes both readings and the agreement score.') : h('span', { class: 'hint' }, 'Saves the on-device reading.'),
      ),
    );
  }
  if (d.saved.status === 'saved') root.append(h('p', { class: 'ok', role: 'status' }, 'Saved. You can find it under History.'));
  if (d.saved.status === 'error') root.append(h('p', { class: 'error', role: 'alert' }, d.saved.message));
  return root;
}

// ---- the whole document -------------------------------------------------------------------------

export function renderDocument(ctx: AppContext, actions: Actions): HTMLElement {
  const d = ctx.session.store.get();
  const rec = ctx.session.reconciliation();
  const type = ctx.session.documentType();
  const root = h('div', { class: 'doc' });

  const total = Math.max(d.totalPages, d.pages.length);
  root.append(
    h(
      'header',
      { class: 'doc-head' },
      h('div', {}, h('h1', {}, d.pages.some((p) => p.a.status === 'done' || p.b.status === 'done') ? DOCUMENT_TYPE_LABEL[type] : 'Your document'), h('p', { class: 'muted' }, `${plural(total, 'page')}${d.phase === 'rasterizing' ? ', loading' : ''}`)),
      btn('Start over', () => actions.startOver()),
    ),
  );
  if (d.skippedPages) root.append(h('p', { class: 'banner banner-info' }, `Only the first ${d.pages.length} of ${total} pages were loaded. The rest were left out to keep each page readable on this device.`));

  const wait = deviceWait(ctx, actions);
  if (wait) root.append(wait);

  root.append(summaryPanel(ctx, rec));
  const cta = callToAction(ctx, actions);
  if (cta) root.append(cta);

  for (const p of d.pages) {
    const pageRec = rec?.pages[p.index] ?? null;
    root.append(
      h(
        'section',
        { class: 'card page', 'aria-label': `Page ${p.index + 1}`, 'data-page': p.index },
        h(
          'header',
          { class: 'page-head' },
          h('img', { class: 'thumb', src: p.previewUrl, alt: `Thumbnail of page ${p.index + 1}`, width: 56, height: Math.round((56 * p.height) / p.width) }),
          h('div', {}, h('h2', {}, `Page ${p.index + 1}`), h('p', { class: 'muted' }, `${formatBytes(p.byteSize)} bitmap${pageRec && pageRec.score !== null ? ` · ${pct(pageRec.score)} agree` : ''}`)),
          pageStatusChips(p, ctx),
        ),
        pageBody(ctx, actions, p, rec),
      ),
    );
  }
  if (d.phase === 'rasterizing' && d.pages.length < Math.min(total, 12)) {
    root.append(h('div', { class: 'state state-busy', role: 'status' }, h('strong', {}, `Preparing page ${d.pages.length + 1} of ${Math.min(total, 12)}…`), h('p', {}, 'Pages are rendered one at a time so the on-device model never sees more than it can hold.')));
  }

  const q = questionsSection(ctx, actions, rec);
  if (q) root.append(q);
  const s = saveSection(ctx, actions, rec);
  if (s) root.append(s);
  return root;
}
