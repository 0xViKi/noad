/**
 * The blocked pop-up notice (top frame): a small card at the bottom right
 * that says NoAd closed a pop-up, where it was going and why, with Open it
 * once, Allow on this site and Don't show again. It closes after 6 s and
 * stays while the pointer is on it. A second pop-up while it shows updates
 * the same card ("NoAd blocked 2 pop-ups").
 *
 * It has the user's accent colour and panel shape.
 *
 * The card is in a closed shadow root in the browser's top layer. Its clicks
 * go through NoAd's event hub (first in the capture phase), so a page that
 * stops every click cannot break its buttons, and the page never sees them.
 */
import { SHAPE_CSS, TOOL_SHAPES, type ToolShape, el } from './page-tool.ts';
import { toolHub } from './tool-hub.ts';

export const NOTICE_MS = 6000;

export type NoticeAction = 'open' | 'allow' | 'mute';

export interface NoticeData {
  token: string;
  count: number;
  url: string;
  why: string;
  look: NoticeLook;
}

export interface NoticeLook {
  accent: string;
  onAccent: string;
  shape: ToolShape;
}

/** The look from the background's message; the defaults (lime, Neon) for anything unknown. */
export function noticeLook(m: { accent?: unknown; onAccent?: unknown; shape?: unknown }): NoticeLook {
  const colour = (v: unknown, or: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : or);
  return {
    accent: colour(m.accent, '#3dff9a'),
    onAccent: colour(m.onAccent, '#07080d'),
    shape: TOOL_SHAPES.find((s) => s === m.shape) ?? 'neon',
  };
}

const HOST_STYLE =
  'all:initial;position:fixed;right:16px;bottom:16px;left:auto;top:auto;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483647;inset:auto 16px 16px auto';

const CSS =
  `
.card { position: relative; box-sizing: border-box; width: 340px; max-width: calc(100vw - 32px); font: 12.5px/1.4 system-ui, sans-serif;
  color: #e6e9ef; background: #12151c; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.head { display: flex; align-items: center; gap: 8px; }
.head b { color: var(--tool); font-size: 13px; flex: 1; }
.url { font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; color: #c9d1e0; word-break: break-all;
  max-height: 3em; overflow: hidden; }
.why { color: #9aa3b5; font-size: 12px; }
.row { display: flex; gap: 6px; flex-wrap: wrap; }
button { font: inherit; font-size: 12px; color: #e6e9ef; background: #2a3040; border: 1px solid #3b4357;
  padding: 3px 9px; cursor: pointer; }
button:hover { border-color: var(--tool); }
button.primary { background: var(--tool); border-color: var(--tool); color: var(--on); font-weight: 700; }
button.x { background: transparent; border: 0; color: #8a93a6; padding: 0 4px; }
.done { color: #3cff9e; font-size: 12px; }
` + SHAPE_CSS;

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
  const E = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Parameters<typeof el>[2] = {},
    children: (Node | string)[] = [],
  ) => el(doc, tag, props, children);
  const button = (text: string, k: string, className?: string) =>
    E('button', { text, attrs: { type: 'button', 'data-k': k }, ...(className ? { className } : {}) });

  let current = data;
  const title = E('b', { attrs: { 'data-k': 'title' } });
  const closeBtn = button('✕', 'close', 'x');
  closeBtn.setAttribute('aria-label', 'Close');
  const url = E('div', { className: 'url', attrs: { 'data-k': 'url' } });
  const why = E('div', { className: 'why', attrs: { 'data-k': 'why' } });
  const open = button('Open it once', 'open', 'primary');
  const allow = button('Allow on this site', 'allow');
  const mute = button("Don't show again", 'mute');
  const status = E('div', { className: 'done', attrs: { role: 'status', 'data-k': 'status' } });
  const card = E(
    'div',
    { className: 'card', attrs: { role: 'alert', 'aria-label': 'NoAd blocked a pop-up' } },
    [
      E('div', { className: 'head' }, [title, closeBtn]),
      url,
      why,
      E('div', { className: 'row' }, [open, allow, mute]),
      status,
    ],
  );

  const host = doc.createElement('noad-notice');
  host.setAttribute('style', HOST_STYLE);
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.append(E('style', { text: CSS }), card);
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

  const render = () => {
    card.dataset['shape'] = current.look.shape;
    card.style.setProperty('--tool', current.look.accent);
    card.style.setProperty('--on', current.look.onAccent);
    title.textContent = current.count > 1 ? `NoAd blocked ${current.count} pop-ups` : 'NoAd blocked a pop-up';
    url.textContent = current.url === '' ? '(no address yet)' : current.url;
    why.textContent = current.why;
    open.hidden = current.url === '';
  };
  render();

  let timer: ReturnType<typeof setTimeout> | undefined;
  let hovered = false;
  const arm = () => {
    clearTimeout(timer);
    if (!hovered) timer = setTimeout(() => close(), NOTICE_MS);
  };
  arm();

  const run = async (action: NoticeAction) => {
    const ok = await act(current.token, action).catch(() => false);
    if (!ok) {
      status.className = 'why';
      status.textContent = 'NoAd could not do that. Use the NoAd button: Site → Pop-ups.';
      return;
    }
    if (action === 'open') close();
    else {
      status.className = 'done';
      status.textContent =
        action === 'allow' ? 'Pop-ups are allowed on this site.' : 'NoAd will not show this notice again.';
      allow.disabled = mute.disabled = true;
      hovered = false;
      arm();
    }
  };
  const actions = new Map<Element, () => void>([
    [closeBtn, () => close()],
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
        arm();
      }
      return;
    }
    if (e.type === 'mousemove' && !hovered) {
      hovered = true;
      clearTimeout(timer);
    }
    // The notice's own events: hidden from the page; buttons run here.
    e.stopImmediatePropagation();
    if (!e.isTrusted || e.type !== 'click') return;
    let n: Element | null = keyboard ? shadow.activeElement : shadow.elementFromPoint(m.clientX, m.clientY);
    for (; n; n = n.parentElement) {
      const f = actions.get(n);
      if (f) {
        if (!(n as HTMLButtonElement).disabled) f();
        return;
      }
    }
  };
  const hub = toolHub();
  const win = doc.defaultView!;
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
    status.textContent = '';
    allow.disabled = mute.disabled = false;
    render();
    arm();
  };
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    unlisten();
    delete g.__noadPopupNotice;
    host.remove();
  }
  return close;
}
