import type { CallRecord } from '../ai/router.js';
import { formatBytes } from '../core/payload.js';
import type { AppContext } from './context.js';
import { h, ms, plural, setChildren } from './dom.js';

const KIND_LABEL: Record<CallRecord['kind'], string> = {
  'pass-a': 'Pass A',
  'pass-b': 'Pass B',
  transcript: 'Transcript',
  questions: 'Questions',
};

function row(c: CallRecord): HTMLElement {
  const src = c.source ?? c.expected;
  const side = src === 'device' ? 'On this device' : 'Cloud';
  return h(
    'li',
    { class: `hud-row hud-${c.state}${c.violation ? ' hud-violation' : ''}`, 'data-call': c.id },
    h('span', { class: `hud-src hud-src-${src}` }, c.state === 'running' ? `${side} …` : side),
    h('span', { class: 'hud-label' }, c.label || KIND_LABEL[c.kind]),
    h('span', { class: 'hud-num' }, c.state === 'running' ? 'running' : ms(c.latencyMs)),
    h('span', { class: 'hud-num hud-bytes' }, src === 'device' && !c.violation ? '0 bytes out' : `${formatBytes(c.bytesOut)} out`),
    h(
      'span',
      { class: 'hud-flags' },
      c.attempts > 1 ? `${c.attempts} attempts` : '',
      c.fellBack ? ' fell back' : '',
      c.violation ? ' wrong side!' : '',
      !c.sourceReported ? ' source not reported' : '',
      c.error ? ` ${c.error}` : '',
    ),
  );
}

/**
 * The Inference HUD: for every call, where it ran, how long it took, and how many bytes left the
 * device. The collapsed bar always carries the privacy answer for the most recent call.
 */
export function renderHud(ctx: AppContext, open: boolean, onToggle: () => void): HTMLElement {
  const calls = ctx.router.calls;
  const t = ctx.router.totals();
  const last = calls[calls.length - 1];

  let headline = 'No AI calls yet. Nothing has left this device.';
  if (last) {
    const src = last.source ?? last.expected;
    const onDevice = src === 'device' && !last.violation;
    const out = last.bytesOut > 0 ? `About ${formatBytes(last.bytesOut)} left this device.` : 'Nothing was sent.';
    if (last.state === 'running') headline = onDevice ? 'Reading on this device. 0 bytes leave it.' : 'Waiting for the cloud model.';
    else if (last.state === 'failed') {
      headline = onDevice
        ? 'The last on-device call failed. 0 bytes left it.'
        : `The last cloud call failed${last.attempts > 1 ? ` after ${last.attempts} attempts` : ''}. ${out}`;
    } else headline = onDevice ? `Last call ran on this device in ${ms(last.latencyMs)}. 0 bytes left it.` : `Last call ran in the cloud in ${ms(last.latencyMs)}. ${out}`;
  }

  const bar = h(
    'button',
    { class: 'hud-bar', type: 'button', 'aria-expanded': String(open), 'aria-controls': 'hud-panel', onclick: onToggle },
    h('span', { class: 'hud-title' }, 'Inference HUD'),
    h('span', { class: 'hud-headline' }, headline),
    h(
      'span',
      { class: 'hud-totals' },
      `${plural(t.device, 'device call')} · ${plural(t.cloud, 'cloud call')}${t.failed ? ` · ${t.failed} failed` : ''} · ${formatBytes(t.bytesOut)} out`,
    ),
  );

  const list = h('ol', { class: 'hud-list', reversed: true });
  for (const c of [...calls].reverse()) list.append(row(c));
  const panel = h(
    'div',
    { class: 'hud-panel', id: 'hud-panel', hidden: !open },
    calls.length ? list : h('p', { class: 'muted' }, 'Calls appear here as they happen.'),
    h(
      'p',
      { class: 'hud-foot' },
      'Bytes out is an estimate of the AI request payload: the text plus the base64 image. It leaves out network framing. On-device calls always show 0.',
    ),
  );

  const root = h('aside', { class: 'hud', 'aria-label': 'Inference HUD', 'data-open': String(open) });
  setChildren(root, bar, panel);
  return root;
}
