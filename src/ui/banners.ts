import { describeDevice } from '../ai/device.js';
import type { Actions } from './actions.js';
import type { AppContext } from './context.js';
import { h } from './dom.js';

/**
 * Where the on-device model stands. The download must start from a click, so the button lives
 * here. While it downloads, a progress bar shows; when it is ready the banner shrinks to one line.
 */
export function deviceBanner(ctx: AppContext): HTMLElement {
  const a = ctx.device.availability;
  const info = describeDevice(a);
  if (a === 'available') {
    return h('div', { class: 'banner banner-ok', role: 'status' }, h('strong', {}, info.title), ' ', info.body);
  }
  const kids: Array<Node | string> = [h('strong', {}, info.title), h('span', {}, ` ${info.body}`)];
  const canDownload = a === 'downloadable' || a === 'downloading' || a === 'unknown';
  const busy = ctx.device.progress !== null;
  if (canDownload) {
    const row = h('div', { class: 'row' });
    row.append(
      h(
        'button',
        { class: 'btn btn-primary', type: 'button', disabled: busy, onclick: () => void ctx.prepareDevice() },
        busy ? 'Downloading…' : a === 'unknown' ? 'Try to prepare the model' : 'Download the on-device model',
      ),
    );
    if (busy) {
      const pct = Math.round((ctx.device.progress ?? 0) * 100);
      const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'On-device model download', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct });
      const fill = h('i');
      fill.style.width = `${pct}%`;
      bar.append(fill);
      row.append(bar, h('span', { class: 'hint' }, `${pct}%`));
    } else if (a === 'downloading' || a === 'unknown') {
      row.append(h('button', { class: 'btn', type: 'button', onclick: () => void ctx.refreshDevice() }, 'Check again'));
    }
    kids.push(row);
  }
  if (ctx.device.error) kids.push(h('p', { class: 'error' }, ctx.device.error));
  return h('div', { class: 'banner banner-warn', role: 'status', 'aria-live': 'polite' }, ...kids);
}

/** The two network states: offline, and back online with second opinions waiting. */
export function networkBanner(ctx: AppContext, actions: Actions): HTMLElement | null {
  const pending = ctx.session.store.get().pages.filter((p) => p.b.status === 'pending').length;
  if (!ctx.online) {
    return h(
      'div',
      { class: 'banner banner-info', role: 'status' },
      h('strong', {}, 'You are offline.'),
      ' Pages are still read on this device and nothing is sent. A second opinion waits until you are back online and you choose to send.',
    );
  }
  if (pending > 0) {
    return h(
      'div',
      { class: 'banner banner-info', role: 'status' },
      h('strong', {}, 'You are back online.'),
      ` ${pending === 1 ? 'One page is' : `${pending} pages are`} waiting for a second opinion. Review what would be sent, then tap Send.`,
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => actions.openPassBConsent() }, 'Review and send')),
    );
  }
  return null;
}

export function setupScreen(missing: string[]): HTMLElement {
  return h(
    'section',
    { class: 'card setup' },
    h('h2', {}, 'Connect a Firebase project'),
    h('p', {}, 'TwoMinds runs every AI call through Firebase AI Logic, so it needs a Firebase web app config before it can read anything.'),
    h('p', {}, 'Copy .env.example to .env.local and fill in:'),
    h('ul', {}, ...missing.map((m) => h('li', {}, h('code', {}, m)))),
    h('p', { class: 'muted' }, 'Then restart the dev server. The README lists the other one-time steps: App Check, Authentication, Firestore rules and Remote Config.'),
  );
}
