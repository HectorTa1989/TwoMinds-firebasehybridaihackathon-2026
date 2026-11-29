import { deviceReady } from '../ai/device.js';
import { formatBytes } from '../core/payload.js';
import type { CoverBox } from '../state/session.js';
import type { PassBPlan, QuestionsPlan, SendMode } from '../state/types.js';
import { classifyError } from '../core/errors.js';
import type { AppContext } from './context.js';
import { h, setChildren } from './dom.js';

const PLACEHOLDER = /\[(?:NAME|PARTY|ADDRESS|ID|PHONE|EMAIL|BIRTHDATE) \d+\]/g;

/** Shows text with redaction placeholders marked, without ever interpreting the text as HTML. */
function markedText(text: string): HTMLElement {
  const pre = h('pre', { class: 'payload-text', tabindex: 0, 'aria-label': 'The exact text that would be sent' });
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    const at = m.index ?? 0;
    if (at > last) pre.append(document.createTextNode(text.slice(last, at)));
    pre.append(h('mark', {}, m[0]));
    last = at + m[0].length;
  }
  if (last < text.length) pre.append(document.createTextNode(text.slice(last)));
  return pre;
}

function makeDialog(labelId: string): HTMLDialogElement {
  const dlg = h('dialog', { class: 'sheet', 'aria-labelledby': labelId });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  return dlg;
}

// =================================================================================================
// Second opinion (Pass B)
// =================================================================================================

interface PassBSheet {
  mode: SendMode;
  redact: boolean;
  covers: Record<number, CoverBox[]>;
  page: number;
  plan: PassBPlan | null;
  building: boolean;
  error: string | null;
  token: number;
  draft: CoverBox | null;
}

export function openPassBConsent(ctx: AppContext): void {
  const st = ctx.settings();
  if (!st.cloudPassEnabled) return;
  const dlg = makeDialog('consent-title');
  const s: PassBSheet = { mode: 'image', redact: true, covers: {}, page: 0, plan: null, building: false, error: null, token: 0, draft: null };
  const textAllowed = () => deviceReady(ctx.device.availability) && !ctx.session.store.get().cloudOnly;

  async function rebuild(): Promise<void> {
    const token = (s.token += 1);
    s.building = true;
    s.error = null;
    draw();
    try {
      const plan = await ctx.session.buildPassBPlan({ mode: s.mode, redact: s.redact, covers: s.covers });
      if (token !== s.token) return;
      s.plan = plan;
    } catch (e) {
      if (token !== s.token) return;
      const c = classifyError(e);
      s.plan = null;
      s.error = `${c.title} ${c.hint}`;
    } finally {
      if (token === s.token) {
        s.building = false;
        draw();
      }
    }
  }

  function modeCard(mode: SendMode, title: string, body: string, disabledReason: string | null): HTMLElement {
    const input = h('input', { type: 'radio', name: 'send-mode', value: mode, checked: s.mode === mode, disabled: disabledReason !== null });
    input.addEventListener('change', () => {
      s.mode = mode;
      s.plan = null;
      void rebuild();
    });
    return h(
      'label',
      { class: `choice${s.mode === mode ? ' choice-on' : ''}${disabledReason ? ' choice-off' : ''}` },
      input,
      h('span', { class: 'choice-body' }, h('strong', {}, title), h('span', {}, body), disabledReason ? h('span', { class: 'hint' }, disabledReason) : null),
    );
  }

  function imageStage(): HTMLElement {
    const payload = s.plan?.pages[s.page];
    const boxes = s.covers[s.page] ?? [];
    const stage = h('div', { class: 'cover-stage' });
    if (payload?.image) {
      stage.append(h('img', { src: `data:${payload.image.mimeType};base64,${payload.image.base64}`, alt: `The exact image of page ${s.page + 1} that would be sent`, draggable: false }));
    } else stage.append(h('div', { class: 'cover-loading' }, 'Preparing…'));

    const overlay = h('div', { class: 'cover-overlay', 'aria-hidden': 'true' });
    for (const [i, b] of boxes.entries()) {
      const el = h('div', { class: 'cover-box' });
      el.style.cssText = `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%`;
      el.dataset.i = String(i);
      overlay.append(el);
    }
    if (s.draft) {
      const el = h('div', { class: 'cover-box cover-draft' });
      el.style.cssText = `left:${s.draft.x * 100}%;top:${s.draft.y * 100}%;width:${s.draft.w * 100}%;height:${s.draft.h * 100}%`;
      overlay.append(el);
    }
    let start: { x: number; y: number } | null = null;
    const rel = (e: PointerEvent) => {
      const r = overlay.getBoundingClientRect();
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    };
    const box = (a: { x: number; y: number }, b: { x: number; y: number }): CoverBox => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
    overlay.addEventListener('pointerdown', (e) => {
      if (!payload?.image) return;
      start = rel(e);
      overlay.setPointerCapture(e.pointerId);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!start) return;
      const draft = box(start, rel(e));
      // Update the draft rectangle in place so the pointer is not interrupted by a re-render.
      let el = overlay.querySelector<HTMLElement>('.cover-draft');
      if (!el) {
        el = h('div', { class: 'cover-box cover-draft' });
        overlay.append(el);
      }
      el.style.cssText = `left:${draft.x * 100}%;top:${draft.y * 100}%;width:${draft.w * 100}%;height:${draft.h * 100}%`;
      s.draft = draft;
    });
    overlay.addEventListener('pointerup', () => {
      const d = s.draft;
      start = null;
      s.draft = null;
      if (d && d.w > 0.01 && d.h > 0.008) {
        (s.covers[s.page] ??= []).push(d);
        void rebuild();
      } else draw();
    });
    stage.append(overlay);
    return stage;
  }

  function addPreset(box: CoverBox): void {
    (s.covers[s.page] ??= []).push(box);
    void rebuild();
  }

  function pageTabs(): HTMLElement | null {
    const n = ctx.session.store.get().pages.length;
    if (n < 2) return null;
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Pages' });
    for (let i = 0; i < n; i += 1) {
      tabs.append(
        h(
          'button',
          {
            class: `tab${i === s.page ? ' tab-on' : ''}`,
            type: 'button',
            role: 'tab',
            'aria-selected': String(i === s.page),
            onclick: () => {
              s.page = i;
              draw();
            },
          },
          `Page ${i + 1}`,
        ),
      );
    }
    return tabs;
  }

  function body(): HTMLElement {
    const root = h('div', { class: 'sheet-body' });
    const d = ctx.session.store.get();
    root.append(
      h(
        'div',
        { class: 'choices', role: 'radiogroup', 'aria-label': 'What to send' },
        modeCard('image', 'The page image', 'The cloud model reads the page itself. This is the stronger, independent second reading.', null),
        modeCard(
          'text',
          'Redacted text only',
          'This device first writes out the page as text. Only that text is sent, never the picture.',
          textAllowed() ? null : 'Needs the on-device model to be ready.',
        ),
      ),
    );
    const tabs = pageTabs();
    if (tabs) root.append(tabs);

    if (s.error) root.append(h('div', { class: 'state state-error', role: 'alert' }, h('strong', {}, 'Could not prepare this.'), h('p', {}, s.error)));

    if (s.mode === 'image') {
      root.append(
        h('p', { class: 'sheet-help' }, 'This is the exact picture that will be sent. Drag across it to cover anything you would rather not share, such as a name, address or account number.'),
        imageStage(),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => addPreset({ x: 0, y: 0, w: 1, h: 0.2 }) }, 'Cover the top fifth'),
          h('button', { class: 'btn', type: 'button', onclick: () => addPreset({ x: 0, y: 0.8, w: 1, h: 0.2 }) }, 'Cover the bottom fifth'),
          (s.covers[s.page]?.length ?? 0) > 0
            ? h(
                'button',
                {
                  class: 'btn',
                  type: 'button',
                  onclick: () => {
                    s.covers[s.page] = [];
                    void rebuild();
                  },
                },
                `Remove ${s.covers[s.page]!.length === 1 ? 'the box' : 'all boxes'}`,
              )
            : null,
        ),
        h('p', { class: 'hint' }, 'Covered areas are painted solid black before sending. The cloud model cannot read what is under them.'),
      );
    } else {
      const redact = h('input', { type: 'checkbox', checked: s.redact });
      redact.addEventListener('change', () => {
        s.redact = (redact as HTMLInputElement).checked;
        s.plan = null;
        void rebuild();
      });
      root.append(
        h('label', { class: 'check' }, redact, ' Redact names, addresses and ID-like numbers first'),
        h('p', { class: 'sheet-help' }, s.redact ? `Hidden: ${s.plan?.redactions ?? '…'}. Placeholders like [NAME 1] stand in for the originals, and are swapped back on this device when the answer returns.` : 'Redaction is off. The text below is sent exactly as read.'),
        s.plan?.pages[s.page]?.text ? markedText(s.plan.pages[s.page]!.text!) : h('div', { class: 'cover-loading' }, 'Reading the page on this device…'),
        h(
          'p',
          { class: 'badge badge-warn' },
          'Weaker check: this text was transcribed by the on-device model, so a misreading there is shared by both models. Names are only hidden when the on-device model spots them, and nothing can catch every one. Read the text above before you send.',
        ),
      );
    }

    const payload = s.plan?.pages[s.page];
    root.append(
      h('details', { class: 'prompt-details' }, h('summary', {}, 'Show the instructions that travel with it'), h('pre', { class: 'payload-text' }, payload?.prompt ?? '')),
    );

    // The plain-language manifest of what will leave.
    const rows = (s.plan?.pages ?? []).map((p) =>
      h('li', {}, `Page ${p.pageIndex + 1}: ${p.mode === 'image' ? `an image of ${formatBytes(p.image?.bytes ?? 0)}` : 'redacted text'}, about ${formatBytes(p.bytesOut)} on the wire including the instructions`),
    );
    root.append(
      h(
        'section',
        { class: 'manifest' },
        h('h3', {}, 'What leaves this device'),
        rows.length ? h('ul', {}, ...rows) : h('p', { class: 'muted' }, 'Calculating…'),
        h('p', {}, `Sent through Firebase AI Logic to the cloud model `, h('code', {}, s.plan?.model ?? ctx.settings().cloudModel), '.'),
        d.cloudOnly ? h('p', { class: 'badge badge-warn' }, 'No on-device reading exists for this document, so the result will be marked unverified by a second model.') : null,
      ),
    );
    return root;
  }

  function draw(): void {
    const total = s.plan?.totalBytes ?? 0;
    const sendDisabled = s.building || !s.plan || !ctx.online;
    setChildren(
      dlg,
      h(
        'form',
        { method: 'dialog', class: 'sheet-inner', onsubmit: (e: Event) => e.preventDefault() },
        h('header', { class: 'sheet-head' }, h('h2', { id: 'consent-title' }, 'Review what leaves this device'), h('p', {}, 'Nothing is sent until you tap Send.')),
        body(),
        h(
          'footer',
          { class: 'sheet-foot' },
          !ctx.online ? h('p', { class: 'hint', role: 'status' }, 'You are offline. Send becomes available when you are back online.') : null,
          h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              disabled: sendDisabled,
              onclick: () => {
                const plan = s.plan;
                if (!plan) return;
                dlg.close();
                void ctx.session.runPassB(plan);
              },
            },
            s.building ? 'Preparing…' : `Send ${formatBytes(total)} to the cloud model`,
          ),
        ),
      ),
    );
  }

  draw();
  dlg.showModal();
  void rebuild();
}

// =================================================================================================
// Questions and summary (cloud call 2)
// =================================================================================================

export function openQuestionsConsent(ctx: AppContext): void {
  const st = ctx.settings();
  const dlg = makeDialog('q-consent-title');
  const s: { redact: boolean; plan: QuestionsPlan | null; error: string | null } = { redact: true, plan: null, error: null };

  function plan(): void {
    try {
      s.plan = ctx.session.planQuestions({ redact: s.redact, where: 'cloud' });
      s.error = null;
    } catch (e) {
      s.plan = null;
      s.error = classifyError(e).title;
    }
    draw();
  }

  function draw(): void {
    const redact = h('input', { type: 'checkbox', checked: s.redact });
    redact.addEventListener('change', () => {
      s.redact = (redact as HTMLInputElement).checked;
      plan();
    });
    const canCloud = st.cloudPassEnabled && ctx.online && s.plan !== null;
    setChildren(
      dlg,
      h(
        'form',
        { method: 'dialog', class: 'sheet-inner', onsubmit: (e: Event) => e.preventDefault() },
        h('header', { class: 'sheet-head' }, h('h2', { id: 'q-consent-title' }, 'Review the second request'), h('p', {}, 'This is separate from the second opinion. It sends only the list below, not the page.')),
        h(
          'div',
          { class: 'sheet-body' },
          s.error ? h('div', { class: 'state state-error', role: 'alert' }, s.error) : null,
          h('label', { class: 'check' }, redact, ' Redact names, addresses and ID-like numbers first'),
          s.plan ? h('p', { class: 'sheet-help' }, s.redact ? `Hidden: ${s.plan.redactions ?? 'nothing found'}. Placeholders are swapped back on this device when the answer returns.` : 'Redaction is off. Names and numbers in the quotes are sent as they are.') : null,
          s.plan ? markedText(s.plan.prompt) : null,
          h('p', { class: 'manifest' }, `About ${formatBytes(s.plan?.bytesOut ?? 0)} would leave this device, sent through Firebase AI Logic to `, h('code', {}, s.plan?.model ?? st.cloudModel), '.'),
          !st.cloudPassEnabled ? h('p', { class: 'badge badge-warn' }, 'The cloud pass is switched off by the app owner. You can still write this on your device.') : null,
          !ctx.online ? h('p', { class: 'badge badge-warn' }, 'You are offline. You can still write this on your device.') : null,
        ),
        h(
          'footer',
          { class: 'sheet-foot' },
          h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
          h(
            'button',
            {
              class: 'btn',
              type: 'button',
              disabled: !deviceReady(ctx.device.availability),
              title: deviceReady(ctx.device.availability) ? '' : 'Needs the on-device model',
              onclick: () => {
                try {
                  const p = ctx.session.planQuestions({ redact: false, where: 'device' });
                  dlg.close();
                  void ctx.session.runQuestions(p, 'device');
                } catch (e) {
                  s.error = classifyError(e).title;
                  draw();
                }
              },
            },
            'Write on this device (0 bytes)',
          ),
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              disabled: !canCloud,
              onclick: () => {
                const p = s.plan;
                if (!p) return;
                dlg.close();
                void ctx.session.runQuestions(p, 'cloud');
              },
            },
            `Send ${formatBytes(s.plan?.bytesOut ?? 0)} to the cloud model`,
          ),
        ),
      ),
    );
  }

  plan();
  dlg.showModal();
}
