/**
 * The blocked pop-up notice (top frame), bottom right: NoAd closed a pop-up,
 * where it was going and why, with Open once, Allow on this site and Don't
 * show again. Two styles (Appearance → Popup → Pop-up notice): Card shows
 * everything; Slim is one line that opens under the pointer or the keyboard
 * focus. It closes after 5 s with a countdown, which waits while the pointer
 * or the focus is on it or the tab is hidden. A second pop-up while it shows
 * updates it ("2 pop-ups blocked").
 *
 * It follows the dashboard's theme, accent and panel shape (tool-look.ts).
 *
 * It is in a closed shadow root in the browser's top layer. Its clicks go
 * through NoAd's event hub (first in the capture phase), so a page that stops
 * every click cannot break its buttons, and the page never sees them.
 */
import type { NoticeStyle } from '@noad/shared-types';
import { el, icon } from './page-tool.ts';
import { toolHub } from './tool-hub.ts';
import { applyLook, LOOK_CSS, mayMove, safeLook, type ToolLook } from './tool-look.ts';

export { safeLook, TOOL_THEMES } from './tool-look.ts';

export const NOTICE_MS = 5000;
const SLIDE_MS = 240;

export type NoticeAction = 'open' | 'allow' | 'mute';

export interface NoticeData {
  token: string;
  count: number;
  url: string;
  why: string;
  style: NoticeStyle;
  look: ToolLook;
  /** Appearance → Show it: a sample; its buttons only close it. */
  sample?: boolean;
}

export const noticeStyle = (v: unknown): NoticeStyle => (v === 'slim' ? 'slim' : 'card');

const HOST_STYLE =
  'all:initial;position:fixed;inset:auto 16px 16px auto;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483647';

const CSS =
  LOOK_CSS +
  `
.nt { width: 364px; max-width: calc(100vw - 32px); padding: 12px 12px 15px; display: flex; flex-direction: column; gap: 9px; line-height: 1.4; }
.hd { display: grid; grid-template-columns: 26px minmax(0, 1fr) 24px 24px; align-items: center; column-gap: 9px; }
.hd .ic { width: 26px; height: 26px; stroke-width: 1.8; fill: color-mix(in srgb, var(--ink) 14%, transparent); }
.tt b { font-size: 13.5px; }
.ho { display: block; color: var(--mu); font: 11.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sec, .hd .cl { width: 24px; height: 24px; display: grid; place-items: center; padding: 0; }
.sec { font: 700 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink); }
.hd .cl { color: var(--mu); }
.hd .cl:hover { color: var(--ink); }
.xx { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.wy { color: var(--mu); font-size: 12px; }
.mo { display: flex; flex-direction: column; gap: 9px; }
.bt { display: flex; align-items: center; gap: 8px; }
.bt button { height: 27px; padding: 0 10px; }
.bt button.tx { padding: 0; font-weight: 500; font-size: 11.5px; }
.br { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: color-mix(in srgb, var(--ink) 18%, var(--sf2)); }
.br i { position: absolute; inset: 0; background: var(--ink); transform-origin: left; box-shadow: 0 0 6px var(--ink); }
.run .br i { animation: count ${NOTICE_MS}ms linear forwards; }
.still.run .br i { animation-timing-function: steps(${NOTICE_MS / 1000}); }
.wait .br i { animation-play-state: paused; }
/* Slim: the details open above the line, so the close button stays under the pointer. */
.slim .nt { flex-direction: column-reverse; padding: 8px 10px 11px; gap: 8px; }
.slim .hd { grid-template-columns: 20px auto minmax(0, 1fr) 24px; }
.slim .hd .ic { width: 20px; height: 20px; }
.slim .ho { text-align: right; }
.slim .sec, .slim:not(.open) .mo { display: none; }
.in { animation: in ${SLIDE_MS}ms cubic-bezier(.2,.8,.3,1); }
.out { animation: in ${SLIDE_MS}ms cubic-bezier(.6,0,.8,.3) reverse forwards; }
@keyframes in { from { transform: translateX(calc(100% + 24px)); opacity: .4; } }
@keyframes count { to { transform: scaleX(0); } }
`;

/** The notice's elements, without behaviour. */
function build(doc: Document, style: NoticeStyle) {
  const E = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Parameters<typeof el>[2] = {},
    children: (Node | string)[] = [],
  ) => el(doc, tag, props, children);
  const button = (text: string, k: string, className?: string) =>
    E('button', { text, attrs: { type: 'button', 'data-k': k }, ...(className ? { className } : {}) });
  const title = E('b', { attrs: { 'data-k': 'title' } });
  const url = E('span', { className: 'ho', attrs: { 'data-k': 'url' } });
  const seconds = E('span', { className: 'sec', attrs: { 'aria-hidden': 'true', 'data-k': 'seconds' } });
  const close = button('', 'close', 'cl');
  close.setAttribute('aria-label', 'Close');
  close.append(icon(doc, ['M1 1l8 8M9 1l-8 8'], 'xx', 10));
  const why = E('div', { className: 'wy', attrs: { 'data-k': 'why' } });
  const open = button('Open once', 'open', 'p');
  const allow = button('Allow on this site', 'allow');
  const mute = button("Don't show again", 'mute', 'tx');
  const status = E('div', { className: 'ok', attrs: { role: 'status', 'data-k': 'status' } });
  status.hidden = true;
  const shield = icon(doc, ['M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z', 'M8.5 15.5l7-7']);
  const slim = style === 'slim';
  const card = E(
    'div',
    { className: 'pn nt', attrs: { role: 'alert', 'aria-label': 'NoAd blocked a pop-up' } },
    [
      E(
        'div',
        { className: 'hd' },
        slim
          ? [shield, E('div', { className: 'tt' }, [title]), url, close]
          : [shield, E('div', { className: 'tt' }, [title, url]), seconds, close],
      ),
      E('div', { className: 'mo' }, [
        why,
        E('div', { className: 'bt' }, [open, allow, E('i', { className: 'f' }), mute]),
        status,
      ]),
      E('div', { className: 'br', attrs: { 'aria-hidden': 'true' } }, [E('i')]),
    ],
  );
  const wrap = E('div', { className: `nw${slim ? ' slim' : ''}` }, [card]);
  const fill = (d: Pick<NoticeData, 'count' | 'url' | 'why' | 'look'>) => {
    applyLook(wrap, d.look, doc.defaultView!);
    title.textContent = d.count > 1 ? `${d.count} pop-ups blocked` : 'Pop-up blocked';
    const host = /^https?:\/\/([^/?#]+)/i.exec(d.url)?.[1];
    url.textContent = d.url === '' ? '(no address yet)' : (host ?? d.url);
    url.title = d.url;
    why.textContent = d.why;
    open.hidden = d.url === '';
  };
  return { wrap, card, seconds, close, open, allow, mute, status, fill };
}

/** The sample both the dashboard preview and "Show it" use. */
export const NOTICE_SAMPLE = {
  count: 1,
  url: 'https://cheap-deals.example/offer',
  why: 'You did not click a link. The page opened this tab by itself.',
} as const;

/** A still picture of the notice in `host` (Appearance and setup); returns its updater. */
export function noticePreview(host: HTMLElement): (style: NoticeStyle, look: ToolLook) => void {
  const doc = host.ownerDocument;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  return (style, look) => {
    const n = build(doc, style);
    n.fill({ ...NOTICE_SAMPLE, look: safeLook(look) });
    n.seconds.textContent = '3';
    n.card.removeAttribute('role');
    n.wrap.inert = true;
    shadow.replaceChildren(
      el(doc, 'style', { text: `${CSS}.nt{max-width:100%}.br i{transform:scaleX(.6)}` }),
      n.wrap,
    );
  };
}

/**
 * Shows (or updates) the notice. `act` runs a button's action in the
 * background and resolves with whether it worked.
 */
export function showPopupNotice(
  doc: Document,
  data: NoticeData,
  act: (token: string, action: NoticeAction) => Promise<boolean>,
): () => void {
  const g = globalThis as { __noadPopupNotice?: (d: NoticeData) => void };
  if (g.__noadPopupNotice) {
    g.__noadPopupNotice(data);
    return () => undefined;
  }
  const win = doc.defaultView!;
  let current = data;
  const n = build(doc, data.style);
  const { wrap, card, open, allow, mute, status } = n;
  n.fill(data);
  const moves = mayMove(data.look, win);
  if (moves) wrap.classList.add('in');
  else wrap.classList.add('still');

  const host = doc.createElement('noad-notice');
  host.setAttribute('style', HOST_STYLE);
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.append(el(doc, 'style', { text: CSS }), wrap);
  const popover = typeof (host as { showPopover?: unknown }).showPopover === 'function';
  if (popover) host.setAttribute('popover', 'manual');
  doc.documentElement.append(host);
  if (popover) {
    try {
      host.showPopover();
    } catch {
      // the z-index still applies
    }
  }

  // The countdown: `left` ms remain; it runs while nothing holds it.
  let left = NOTICE_MS;
  let since: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hovered = false;
  let focused = false;
  const remaining = () => (since === null ? left : Math.max(0, left - (performance.now() - since)));
  const tick = () => {
    clearTimeout(timer);
    const ms = remaining();
    n.seconds.textContent = since === null ? 'II' : String(Math.max(1, Math.ceil(ms / 1000)));
    if (since === null) return;
    if (ms <= 0) close();
    else timer = setTimeout(tick, ms % 1000 || 1000);
  };
  const hold = () => {
    const held = hovered || focused || doc.hidden;
    left = remaining();
    since = held ? null : performance.now();
    wrap.classList.toggle('wait', held);
    wrap.classList.toggle('open', hovered || focused);
    tick();
  };
  const restart = () => {
    left = NOTICE_MS;
    since = null;
    wrap.classList.remove('run');
    void wrap.offsetWidth; // the bar starts again from full
    wrap.classList.add('run');
    hold();
  };

  const run = async (action: NoticeAction) => {
    if (current.sample) return close();
    const ok = await act(current.token, action).catch(() => false);
    status.hidden = false;
    if (!ok) {
      status.className = 'bad';
      status.textContent = 'NoAd could not do that. Use the NoAd button: Site → Pop-ups.';
      return;
    }
    if (action === 'open') return close();
    status.className = 'ok';
    status.textContent =
      action === 'allow' ? 'Pop-ups are allowed on this site.' : 'NoAd will not show this notice again.';
    allow.disabled = mute.disabled = true;
    hovered = focused = false;
    restart();
    // Slim: keep the answer in view.
    wrap.classList.add('open');
  };
  const actions = new Map<Element, () => void>([
    [n.close, () => close()],
    [open, () => void run('open')],
    [allow, () => void run('allow')],
    [mute, () => void run('mute')],
  ]);
  const inCard = (x: number, y: number) => {
    const r = card.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  const onEvent = (e: Event) => {
    if (e.type === 'keydown') return;
    const m = e as MouseEvent;
    const keyboard = e.type === 'click' && m.detail === 0 && doc.activeElement === host;
    if (!keyboard && !inCard(m.clientX, m.clientY)) {
      if (e.type === 'mousemove' && hovered) {
        hovered = false;
        hold();
      }
      return;
    }
    if (e.type === 'mousemove' && !hovered) {
      hovered = true;
      hold();
    }
    // The notice's own events: hidden from the page; buttons run here.
    e.stopImmediatePropagation();
    if (!e.isTrusted || e.type !== 'click') return;
    let t: Element | null = keyboard ? shadow.activeElement : shadow.elementFromPoint(m.clientX, m.clientY);
    for (; t; t = t.parentElement) {
      const f = actions.get(t);
      if (f) {
        if (!(t as HTMLButtonElement).disabled) f();
        return;
      }
    }
  };
  wrap.addEventListener('focusin', (e) => {
    // Only the keyboard's focus holds it; a click also focuses a button.
    if (!(e.target as Element).matches(':focus-visible')) return;
    focused = true;
    hold();
  });
  wrap.addEventListener('focusout', () => {
    if (!focused) return;
    focused = false;
    hold();
  });
  doc.addEventListener('visibilitychange', hold);
  const leave = () => {
    if (!hovered) return;
    hovered = false;
    hold();
  };
  doc.documentElement.addEventListener('mouseleave', leave);
  const hub = toolHub();
  const types = ['mousemove', 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'] as const;
  const unlisten = hub
    ? hub.listen(onEvent)
    : (() => {
        for (const t of types) win.addEventListener(t, onEvent, { capture: true });
        return () => {
          for (const t of types) win.removeEventListener(t, onEvent, { capture: true });
        };
      })();

  g.__noadPopupNotice = (d) => {
    current = d;
    status.hidden = true;
    allow.disabled = mute.disabled = false;
    n.fill(d);
    restart();
  };
  let closed = false;
  restart();
  function close(): void {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    unlisten();
    doc.removeEventListener('visibilitychange', hold);
    doc.documentElement.removeEventListener('mouseleave', leave);
    delete g.__noadPopupNotice;
    if (!moves) return host.remove();
    wrap.classList.remove('in');
    void wrap.offsetWidth; // the same keyframes again, backwards
    wrap.classList.add('out');
    setTimeout(() => host.remove(), SLIDE_MS);
  }
  return close;
}
