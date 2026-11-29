import { DISCLAIMER } from '../core/prompts.js';
import { SAMPLES } from '../samples.js';
import type { Actions } from './actions.js';
import { deviceBanner, networkBanner, setupScreen } from './banners.js';
import type { AppContext } from './context.js';
import { renderDocument } from './document.js';
import { h, setChildren } from './dom.js';
import { renderHud } from './hud.js';
import { renderHistory, type HistoryActions } from './history.js';
import { renderJudge } from './judge.js';
import { lens } from './lens.js';

function accountChip(ctx: AppContext, actions: Actions): HTMLElement | null {
  if (!ctx.services) return null;
  const a = ctx.account;
  if (!a.signedIn) return h('span', { class: 'acct muted' }, 'Not signed in');
  return h(
    'div',
    { class: 'acct' },
    h('span', { class: 'acct-name' }, a.anonymous ? 'Guest session' : (a.email ?? 'Google account')),
    a.anonymous
      ? h('button', { class: 'btn btn-small', type: 'button', disabled: a.busy, onclick: () => actions.signIn() }, a.busy ? 'Opening…' : 'Sign in with Google')
      : h('button', { class: 'btn btn-small', type: 'button', onclick: () => actions.signOut() }, 'Sign out'),
  );
}

function header(ctx: AppContext, actions: Actions): HTMLElement {
  const link = (view: 'home' | 'history' | 'judge', label: string) =>
    h('a', { href: view === 'home' ? '#/' : `#/${view}`, class: 'nav-link', 'aria-current': ctx.view === view ? 'page' : undefined }, label);
  return h(
    'header',
    { class: 'top' },
    h('a', { class: 'brand', href: '#/', 'aria-label': 'TwoMinds home' }, lens({ score: 0.5, size: 44, title: 'TwoMinds' }), h('span', { class: 'brand-name' }, 'TwoMinds')),
    h('nav', { 'aria-label': 'Main' }, link('home', 'Read a document'), link('history', 'Saved'), link('judge', 'Judge Mode')),
    accountChip(ctx, actions),
  );
}

function dropzone(ctx: AppContext, actions: Actions): HTMLElement {
  const zone = h(
    'div',
    { class: 'dropzone', tabindex: 0, role: 'button', 'aria-label': 'Choose a JPEG, PNG or PDF to read' },
    h('p', { class: 'drop-title' }, 'Drop a bill, lease or letter here'),
    h('p', { class: 'muted' }, 'JPEG, PNG or PDF, up to 25 MB. PDFs are read one page at a time.'),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: (e: Event) => (e.stopPropagation(), actions.chooseFile()) }, 'Choose a file'),
  );
  zone.addEventListener('click', () => actions.chooseFile());
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions.chooseFile();
    }
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('drag');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag');
    const f = e.dataTransfer?.files?.[0];
    if (f) void actions.loadFile(f);
  });
  return h(
    'div',
    { class: 'drop-wrap' },
    zone,
    ctx.session.store.get().loadError
      ? h('div', { class: 'state state-error', role: 'alert' }, h('strong', {}, ctx.session.store.get().loadError!.title), h('p', {}, ctx.session.store.get().loadError!.hint))
      : null,
    h(
      'div',
      { class: 'samples-row' },
      h('p', { class: 'muted' }, 'No document handy? Try a synthetic sample. Each is labelled as fake and has details that are hard to read.'),
      h('div', { class: 'samples' }, ...SAMPLES.map((s) => h('button', { class: 'btn', type: 'button', title: s.blurb, onclick: () => void actions.loadSample(s.file) }, s.title))),
    ),
  );
}

function home(ctx: AppContext, actions: Actions): HTMLElement {
  const root = h('div', { class: 'home' });
  const net = networkBanner(ctx, actions);
  if (ctx.session.store.get().phase === 'empty') {
    root.append(
      h(
        'section',
        { class: 'hero' },
        h(
          'div',
          { class: 'hero-copy' },
          h('h1', {}, 'Two minds read your document. You see where they disagree.'),
          h('p', { class: 'lede' }, 'A small model on your device reads it first, privately. A larger cloud model reads the same page only if you say so. TwoMinds marks every place the two readings differ, so you know where to look twice.'),
          h(
            'div',
            { class: 'hero-lens' },
            lens({ score: null, size: 260, labels: true, title: 'On this device and in the cloud, before any comparison' }),
            h('p', { class: 'hero-lens-note' }, 'The circles move together as the two readings agree. They fill in once both have read your page.'),
          ),
        ),
        h('div', { class: 'hero-action' }, net, deviceBanner(ctx), dropzone(ctx, actions)),
      ),
    );
    return root;
  }
  if (net) root.append(net);
  root.append(renderDocument(ctx, actions));
  return root;
}

export interface Mounted {
  render(): void;
  setHudOpen(open: boolean): void;
}

/** Builds the page shell and re-renders it, at most once per frame, whenever the app state changes. */
export function mountApp(root: HTMLElement, ctx: AppContext, actions: Actions, history: HistoryActions): Mounted {
  let hudOpen = false;
  const head = h('div', { class: 'top-wrap' });
  const advice = h('p', { class: 'advice', role: 'note' }, DISCLAIMER);
  const slot = h('div', { class: 'slot' });
  const main = h('main', { id: 'main', tabindex: -1 });
  const hud = h('div', { class: 'hud-wrap' });
  const foot = h(
    'footer',
    { class: 'foot' },
    h('p', {}, 'Apache-2.0. Free to use. Results come from AI models and can be wrong. ', DISCLAIMER),
  );
  const shell = h('div', { class: 'shell' }, head, advice, slot, main, foot);
  setChildren(root, h('a', { class: 'skip', href: '#main' }, 'Skip to content'), shell, hud);

  let queued = false;
  function paint(): void {
    queued = false;
    setChildren(head, header(ctx, actions));
    const notes: HTMLElement[] = [];
    if (ctx.mockPanel) notes.push(ctx.mockPanel());
    if (ctx.notes.length && ctx.view !== 'judge') {
      notes.push(h('div', { class: 'banner banner-info' }, h('strong', {}, 'Heads up. '), ctx.notes.join(' ')));
    }
    setChildren(slot, ...notes);

    let view: HTMLElement;
    // Judge Mode explains what is and is not set up, so it must work before Firebase is configured.
    if (ctx.view === 'judge') view = renderJudge(ctx, actions);
    else if (!ctx.services && !ctx.mock) view = setupScreen(ctx.config.missing);
    else if (ctx.view === 'history') view = renderHistory(ctx, actions, history);
    else view = home(ctx, actions);
    // Keep the scroll position and keyboard focus position across re-renders of the same view.
    const y = window.scrollY;
    setChildren(main, view);
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    setChildren(hud, renderHud(ctx, hudOpen, () => {
      hudOpen = !hudOpen;
      paint();
    }));
  }
  const render = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };
  ctx.subscribe(render);

  // Retry countdowns tick without re-rendering the whole page.
  setInterval(() => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-until]')) {
      const secs = Math.max(0, Math.ceil((Number(el.dataset.until) - Date.now()) / 1000));
      el.textContent = secs > 0 ? `${secs} s` : 'a moment';
    }
  }, 500);

  paint();
  return {
    render,
    setHudOpen(open) {
      hudOpen = open;
      render();
    },
  };
}
