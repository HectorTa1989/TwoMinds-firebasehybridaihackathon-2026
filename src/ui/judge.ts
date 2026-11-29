import { describeDevice, hasPromptApi } from '../ai/device.js';
import { detectBrowser } from '../core/browser.js';
import { SAMPLES } from '../samples.js';
import type { Actions } from './actions.js';
import { deviceBanner } from './banners.js';
import type { AppContext } from './context.js';
import { h } from './dom.js';

const FLAG = 'chrome://flags/#prompt-api-for-gemini-nano-multimodal-input';

type Tone = 'ok' | 'todo' | 'bad' | 'info';

function check(tone: Tone, title: string, detail?: string | HTMLElement | null): HTMLElement {
  const mark = tone === 'ok' ? 'Yes' : tone === 'bad' ? 'No' : tone === 'todo' ? 'Not yet' : 'Note';
  return h('li', { class: `check-row check-${tone}` }, h('span', { class: 'check-mark' }, mark), h('div', {}, h('strong', {}, title), detail ? (typeof detail === 'string' ? h('p', {}, detail) : detail) : null));
}

function browserSection(ctx: AppContext, actions: Actions): HTMLElement {
  const b = detectBrowser(navigator.userAgent);
  const api = hasPromptApi();
  const dev = describeDevice(ctx.device.availability);
  const copy = h('button', { class: 'btn', type: 'button' }, 'Copy flag address');
  copy.addEventListener('click', async () => {
    const ok = await actions.copy(FLAG);
    copy.textContent = ok ? 'Copied' : 'Select and copy it above';
    setTimeout(() => (copy.textContent = 'Copy flag address'), 2000);
  });
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, 'This browser'),
    h(
      'ul',
      { class: 'checks' },
      check(b.meetsChromeRequirement ? 'ok' : 'bad', `${b.name}${b.major ? ` ${b.major}` : ''}${b.desktop ? ' on desktop' : ' on mobile'}`, b.meetsChromeRequirement ? 'Desktop Chrome 139 or newer. This is what the on-device path needs.' : 'The on-device path needs desktop Chrome 139 or newer. Other browsers can still use the cloud model alone.'),
      check(api ? 'ok' : 'bad', api ? 'The Prompt API is present' : 'The Prompt API is missing', api ? 'This is the `LanguageModel` object that Firebase AI Logic uses for on-device inference.' : 'If you are on Chrome 139 or newer, turn on the flag below and relaunch.'),
      check(ctx.device.availability === 'available' ? 'ok' : 'todo', `LanguageModel.availability() says: ${ctx.device.availability}`, dev.body),
    ),
    h(
      'details',
      { class: 'prompt-details', open: !api || ctx.device.availability !== 'available' },
      h('summary', {}, 'How to turn the on-device model on'),
      h('ol', {}, h('li', {}, 'In Chrome on desktop, open this address:'), h('li', {}, h('code', { class: 'flag' }, FLAG), h('div', { class: 'row' }, copy)), h('li', {}, 'Set it to Enabled and choose Relaunch.'), h('li', {}, 'Come back to this page and use the button below. Chrome only lets a page start the model download from a click.')),
      h('p', { class: 'hint' }, 'Chrome may need several GB of free disk space and a few minutes for the first download.'),
    ),
    deviceBanner(ctx),
  );
}

function firebaseSection(ctx: AppContext): HTMLElement {
  const s = ctx.settings();
  const st = ctx.services?.status;
  const tone = (v: string | undefined): Tone => (v === 'ok' ? 'ok' : v === 'failed' ? 'bad' : 'todo');
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, 'Firebase'),
    ctx.services
      ? h(
          'ul',
          { class: 'checks' },
          check(tone(st?.appCheck), `App Check: ${st?.appCheck}`, import.meta.env.DEV ? 'Development build: using the debug provider. The debug token is read from your environment and is never committed.' : 'Production build: reCAPTCHA Enterprise provider.'),
          check(tone(st?.auth), `Sign-in: ${st?.auth}`, ctx.account.anonymous ? 'Anonymous session. You can upgrade to Google to keep saved results.' : `Signed in as ${ctx.account.email ?? 'a Google account'}.`),
          check(tone(st?.remoteConfig), `Remote Config: ${st?.remoteConfig}`, null),
        )
      : h('p', { class: 'muted' }, 'No Firebase project is configured in this build.'),
    ctx.notes.length || st?.notes.length ? h('ul', { class: 'notes' }, ...[...ctx.notes, ...(st?.notes ?? [])].map((n) => h('li', {}, n))) : null,
    h(
      'table',
      { class: 'rc' },
      h('caption', {}, 'Remote Config values in effect'),
      h('tbody', {}, ...(
        [
          ['disagreement_tolerance', String(s.disagreementTolerance)],
          ['prompt_version', s.promptVersion],
          ['cloud_model', s.cloudModel],
          ['cloud_pass_enabled', String(s.cloudPassEnabled)],
        ] as const
      ).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v)))),
    ),
  );
}

function runSection(ctx: AppContext, actions: Actions): HTMLElement {
  const calls = ctx.router.calls;
  const d = ctx.session.store.get();
  const aOk = calls.find((c) => c.kind === 'pass-a' && c.state === 'ok' && c.source === 'device' && c.bytesOut === 0);
  const bOk = calls.find((c) => c.kind === 'pass-b' && c.state === 'ok' && c.source === 'cloud');
  const rec = ctx.session.reconciliation();
  const disagreements = rec ? rec.counts.disagree : 0;
  const hasDoc = d.pages.length > 0;
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, 'One-click sample run'),
    h('p', {}, 'Each sample is a clearly labelled synthetic document with details that are hard to read. Pick one: it is read on this device straight away, and nothing is sent until you approve it.'),
    h('div', { class: 'samples' }, ...SAMPLES.map((s) => h('button', { class: 'btn', type: 'button', onclick: () => void actions.loadSample(s.file) }, s.title))),
    h(
      'ul',
      { class: 'checks' },
      check(aOk ? 'ok' : 'todo', 'On-device pass finished with 0 bytes sent', aOk ? `Pass A ran on this device in ${Math.round(aOk.latencyMs)} ms. The HUD shows 0 bytes out.` : 'Run a sample once the on-device model is ready.'),
      check(bOk ? 'ok' : 'todo', 'Cloud pass ran after you approved it', bOk ? 'The consent sheet showed the payload and you tapped Send.' : hasDoc ? 'Open the consent sheet, look at what would leave your device, then tap Send.' : 'Comes after the on-device pass.'),
      check(disagreements > 0 ? 'ok' : 'info', disagreements > 0 ? `${disagreements} field${disagreements === 1 ? '' : 's'} marked Disagree` : 'No Disagree yet', disagreements > 0 ? 'These come straight from the two models. Nothing is scripted.' : 'A Disagree only appears if the two models really read something differently. It cannot be forced, and this app never fakes one.'),
    ),
    hasDoc ? h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => actions.navigate('home') }, 'Open the document view')) : null,
  );
}

function offlineSection(): HTMLElement {
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, 'Try it offline'),
    h('ol', {}, h('li', {}, 'Wait until the on-device model shows as ready.'), h('li', {}, 'Turn Wi-Fi off, or set DevTools, Network, to Offline.'), h('li', {}, 'Run a sample. The HUD should show On this device and 0 bytes out.'), h('li', {}, 'Turn Wi-Fi back on, tap Review and send, and approve the payload. Pass B runs and the fields are compared.')),
  );
}

export function renderJudge(ctx: AppContext, actions: Actions): HTMLElement {
  return h(
    'div',
    { class: 'judge' },
    h('h1', {}, 'Judge Mode'),
    h('p', { class: 'lede' }, 'A quick way to check that everything works in a fresh Chrome profile: what the browser supports, how Firebase is wired, and a one-click run.'),
    browserSection(ctx, actions),
    firebaseSection(ctx),
    runSection(ctx, actions),
    offlineSection(),
  );
}
