/**
 * The notices in the page's corner (pop-up blocked, password warning): one
 * stack, bottom right, the newest on top. Each notice has a key; a second one
 * with the same key takes the first one's place.
 *
 * A notice with a time closes by itself. All countdowns wait while the
 * pointer or the keyboard focus is on any notice or the tab is hidden, so
 * nothing moves under the pointer. Risks have no time: they stay until closed.
 *
 * The stack is in one closed shadow root in the browser's top layer. Its
 * clicks go through NoAd's event hub (first in the capture phase), so a page
 * that stops every click cannot break its buttons, and the page never sees
 * them. Buttons are found by their place, not by the event's target: under a
 * page's modal dialog the browser makes everything else inert.
 */
import type { NoticeStyle } from '@noad/shared-types';
import { el, icon } from './page-tool.ts';
import { toolHub } from './tool-hub.ts';
import { LOOK_CSS, mayMove, type ToolLook } from './tool-look.ts';

const SLIDE_MS = 240;
const GAP = 10;
/** Notices shown at once; one more closes the oldest that is not a risk. */
export const NOTICES_MAX = 4;

export const noticeStyle = (v: unknown): NoticeStyle => (v === 'slim' ? 'slim' : 'card');

const HOST_STYLE =
  'all:initial;position:fixed;inset:auto 16px 16px auto;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483647';

export const NOTICE_CSS =
  LOOK_CSS +
  `
.stack { display: flex; flex-direction: column-reverse; align-items: flex-end; gap: ${GAP}px; pointer-events: none; }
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
.run .br i { animation: count linear forwards; }
.wait .br i { animation-play-state: paused; }
/* Slim: the details open above the line, so the close button stays under the pointer. */
.slim .nt { flex-direction: column-reverse; padding: 8px 10px 11px; gap: 8px; }
.slim .hd { grid-template-columns: 20px auto minmax(0, 1fr) 24px; }
.slim .hd .ic { width: 20px; height: 20px; }
.slim .ho { text-align: right; }
.slim .sec, .slim:not(.open) .mo { display: none; }
.in { animation: in ${SLIDE_MS}ms cubic-bezier(.2,.8,.3,1); }
.out { animation: in ${SLIDE_MS}ms cubic-bezier(.6,0,.8,.3) reverse forwards; }
.risk.slim .nt { flex-direction: column; }
@keyframes in { from { transform: translateX(calc(100% + 24px)); opacity: .4; } }
@keyframes count { to { transform: scaleX(0); } }
`;

/** A notice's elements, without behaviour. `buttons`: text, `data-k` and class; `null` is a gap. */
export function buildNotice(
  doc: Document,
  style: NoticeStyle,
  o: { kind: string; label: string; icon: string[]; buttons: ([string, string, string?] | null)[] },
) {
  const E = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Parameters<typeof el>[2] = {},
    children: (Node | string)[] = [],
  ) => el(doc, tag, props, children);
  const button = (text: string, k: string, className?: string) =>
    E('button', { text, attrs: { type: 'button', 'data-k': k }, ...(className ? { className } : {}) });
  const title = E('b', { attrs: { 'data-k': 'title' } });
  const sub = E('span', { className: 'ho', attrs: { 'data-k': 'url' } });
  const seconds = E('span', { className: 'sec', attrs: { 'aria-hidden': 'true', 'data-k': 'seconds' } });
  const close = button('', 'close', 'cl');
  close.setAttribute('aria-label', 'Close');
  close.append(icon(doc, ['M1 1l8 8M9 1l-8 8'], 'xx', 10));
  const why = E('div', { className: 'wy', attrs: { 'data-k': 'why' } });
  const buttons = o.buttons.map((b) => (b ? button(...b) : E('i', { className: 'f' })));
  const status = E('div', { className: 'ok', attrs: { role: 'status', 'data-k': 'status' } });
  status.hidden = true;
  const pic = icon(doc, o.icon);
  const slim = style === 'slim';
  const bar = E('i', { attrs: { 'data-k': 'bar' } });
  const card = E('div', { className: 'pn nt', attrs: { role: 'alert', 'aria-label': o.label } }, [
    E(
      'div',
      { className: 'hd' },
      slim
        ? [pic, E('div', { className: 'tt' }, [title]), sub, close]
        : [pic, E('div', { className: 'tt' }, [title, sub]), seconds, close],
    ),
    E('div', { className: 'mo' }, [why, E('div', { className: 'bt' }, buttons), status]),
    E('div', { className: 'br', attrs: { 'aria-hidden': 'true', 'data-k': 'track' } }, [bar]),
  ]);
  const wrap = E('div', { className: `nw${slim ? ' slim' : ''}`, attrs: { 'data-notice': o.kind } }, [card]);
  /** The button with this `data-k`. */
  const key = (k: string) => buttons.find((b) => b.dataset['k'] === k) as HTMLButtonElement;
  return { wrap, card, title, sub, seconds, bar, why, close, status, key };
}
export type NoticeParts = ReturnType<typeof buildNotice>;

export interface NoticeHandle {
  /** Starts the countdown again from full; `open`: keep the details in view. */
  restart(open?: boolean): void;
  close(): void;
}

interface Item extends NoticeHandle {
  key: string;
  parts: NoticeParts;
  /** How long it shows; null: until closed. */
  ms: number | null;
  left: number;
  pinned: boolean;
  actions: Map<HTMLButtonElement, () => void>;
  gone: boolean;
  timer?: ReturnType<typeof setTimeout>;
  moves: boolean;
}

interface Stack {
  items: Item[];
  add(item: Item): void;
  remove(item: Item): void;
  sync(): void;
}
const g = globalThis as { __noadNotices?: Stack | undefined };

/** Shows a notice on top of the others. `actions` are the buttons and what they do. */
export function showNotice(
  doc: Document,
  o: {
    key: string;
    parts: NoticeParts;
    ms: number | null;
    look: ToolLook;
    actions: [HTMLButtonElement, () => void][];
  },
): NoticeHandle {
  const stack = (g.__noadNotices ??= makeStack(doc));
  stack.items.find((i) => i.key === o.key)?.close();
  const moves = mayMove(o.look, doc.defaultView!);
  const { wrap, bar } = o.parts;
  const item: Item = {
    key: o.key,
    parts: o.parts,
    ms: o.ms,
    left: o.ms ?? 0,
    pinned: o.ms === null,
    moves,
    gone: false,
    actions: new Map([[o.parts.close, () => item.close()], ...o.actions]),
    restart(open = false) {
      if (item.gone) return;
      item.left = item.ms ?? 0;
      item.pinned = open || item.ms === null;
      wrap.classList.remove('run');
      void wrap.offsetWidth; // the bar starts again from full
      if (item.ms !== null) wrap.classList.add('run');
      stack.sync();
    },
    close() {
      stack.remove(item);
    },
  };
  if (o.ms !== null) {
    bar.style.animationDuration = `${o.ms}ms`;
    if (!moves) bar.style.animationTimingFunction = `steps(${o.ms / 1000})`;
  } else o.parts.wrap.classList.add('risk');
  if (moves) wrap.classList.add('in');
  stack.add(item);
  item.restart();
  return item;
}

/** The notice with this key that shows now. */
export function shownNotice(key: string): NoticeHandle | undefined {
  return g.__noadNotices?.items.find((i) => i.key === key);
}

function makeStack(doc: Document): Stack {
  const win = doc.defaultView!;
  const host = doc.createElement('noad-notice');
  host.setAttribute('style', HOST_STYLE);
  const shadow = host.attachShadow({ mode: 'closed' });
  const list = el(doc, 'div', { className: 'stack' });
  shadow.append(el(doc, 'style', { text: NOTICE_CSS }), list);
  const popover = typeof (host as { showPopover?: unknown }).showPopover === 'function';
  if (popover) host.setAttribute('popover', 'manual');

  const items: Item[] = [];
  let hovered: Item | null = null;
  let focused: Item | null = null;
  /** When the countdowns last started to run; null while they wait. */
  let since: number | null = null;

  /** Takes the time that passed off every countdown. */
  const settle = () => {
    if (since === null) return;
    const now = performance.now();
    for (const i of items) i.left = Math.max(0, i.left - (now - since));
    since = now;
  };
  const tick = () => {
    settle();
    for (const i of [...items]) {
      clearTimeout(i.timer);
      if (i.ms === null) continue;
      i.parts.seconds.textContent = since === null ? 'II' : String(Math.max(1, Math.ceil(i.left / 1000)));
      if (since === null) continue;
      if (i.left <= 0) i.close();
      else i.timer = setTimeout(tick, i.left % 1000 || 1000);
    }
  };
  const sync = () => {
    settle();
    const held = hovered !== null || focused !== null || doc.hidden;
    since = held ? null : performance.now();
    for (const i of items) {
      i.parts.wrap.classList.toggle('wait', held);
      i.parts.wrap.classList.toggle('open', i === hovered || i === focused || i.pinned);
    }
    tick();
  };

  /** Puts the stack over everything the page has in the top layer by now (a sign-in dialog). */
  const raise = () => {
    if (!host.isConnected) doc.documentElement.append(host);
    if (!popover) return;
    // The host's own style keeps its box, so the animations run on.
    try {
      host.hidePopover();
      host.showPopover();
    } catch {
      // the z-index still applies
    }
  };

  const at = (x: number, y: number) => (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  const onEvent = (e: Event) => {
    if (e.type === 'keydown' || e.type === 'input') return;
    const m = e as MouseEvent;
    const keyboard = e.type === 'click' && m.detail === 0 && doc.activeElement === host;
    const hit = at(m.clientX, m.clientY);
    const on = keyboard
      ? (items.find((i) => i.parts.wrap.contains(shadow.activeElement)) ?? null)
      : (items.find((i) => !i.gone && hit(i.parts.card)) ?? null);
    if (e.type === 'mousemove' && on !== hovered) {
      hovered = on;
      sync();
    }
    if (on === null) return;
    // The notice's own events: hidden from the page; buttons run here.
    e.stopImmediatePropagation();
    if (!e.isTrusted || e.type !== 'click') return;
    for (const [b, run] of on.actions) {
      if (keyboard ? b !== shadow.activeElement : !hit(b)) continue;
      if (!b.disabled) run();
      return;
    }
  };
  list.addEventListener('focusin', (e) => {
    // Only the keyboard's focus holds it; a click also focuses a button.
    if (!(e.target as Element).matches(':focus-visible')) return;
    focused = items.find((i) => i.parts.wrap.contains(e.target as Element)) ?? null;
    sync();
  });
  list.addEventListener('focusout', () => {
    if (!focused) return;
    focused = null;
    sync();
  });
  const leave = () => {
    if (!hovered) return;
    hovered = null;
    sync();
  };
  doc.addEventListener('visibilitychange', sync);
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

  const stack: Stack = {
    items,
    sync,
    add(item) {
      g.__noadNotices = stack;
      raise();
      items.push(item);
      list.append(item.parts.wrap);
      // The newest is always in the window: older ones make room, risks last.
      const height = () => items.reduce((h, i) => h + i.parts.card.offsetHeight + GAP, 0);
      while (items.length > 1 && (items.length > NOTICES_MAX || height() > win.innerHeight - 2 * GAP)) {
        const old = items.slice(0, -1);
        (old.find((i) => i.ms !== null) ?? old[0])!.close();
      }
    },
    remove(item) {
      if (item.gone) return;
      item.gone = true;
      clearTimeout(item.timer);
      items.splice(items.indexOf(item), 1);
      if (hovered === item) hovered = null;
      if (focused === item) focused = null;
      const { wrap } = item.parts;
      const done = () => {
        wrap.remove();
        if (items.length > 0 || list.childElementCount > 0) return;
        host.remove();
        unlisten();
        doc.removeEventListener('visibilitychange', sync);
        doc.documentElement.removeEventListener('mouseleave', leave);
        if (g.__noadNotices === stack) g.__noadNotices = undefined;
      };
      if (item.moves) {
        wrap.classList.remove('in');
        void wrap.offsetWidth; // the same keyframes again, backwards
        wrap.classList.add('out');
        setTimeout(done, SLIDE_MS);
      } else done();
      sync();
    },
  };
  return stack;
}
