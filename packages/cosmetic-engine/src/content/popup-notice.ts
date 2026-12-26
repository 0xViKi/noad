/**
 * The blocked pop-up notice (top frame): NoAd closed a pop-up, where it was
 * going and why, with Open once, Allow on this site and Don't show again. Two
 * styles (Appearance → Popup → Pop-up notice): Card shows everything; Slim is
 * one line that opens under the pointer or the keyboard focus. It closes
 * after 5 s. A second pop-up while it shows updates it ("2 pop-ups blocked").
 *
 * It follows the dashboard's theme, accent and panel shape (tool-look.ts);
 * the stack, the countdown and the clicks are in notice.ts.
 */
import type { NoticeStyle } from '@noad/shared-types';
import { buildNotice, NOTICE_CSS, showNotice, shownNotice, type NoticeHandle } from './notice.ts';
import { el } from './page-tool.ts';
import { applyLook, safeLook, type ToolLook } from './tool-look.ts';

export { safeLook, TOOL_THEMES } from './tool-look.ts';
export { noticeStyle } from './notice.ts';

export const NOTICE_MS = 5000;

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

function build(doc: Document, style: NoticeStyle) {
  const n = buildNotice(doc, style, {
    kind: 'popup',
    label: 'NoAd blocked a pop-up',
    icon: ['M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z', 'M8.5 15.5l7-7'],
    buttons: [
      ['Open once', 'open', 'p'],
      ['Allow on this site', 'allow'],
      null,
      ["Don't show again", 'mute', 'tx'],
    ],
  });
  const fill = (d: Pick<NoticeData, 'count' | 'url' | 'why' | 'look'>) => {
    applyLook(n.wrap, d.look, doc.defaultView!);
    n.title.textContent = d.count > 1 ? `${d.count} pop-ups blocked` : 'Pop-up blocked';
    const host = /^https?:\/\/([^/?#]+)/i.exec(d.url)?.[1];
    n.sub.textContent = d.url === '' ? '(no address yet)' : (host ?? d.url);
    n.sub.title = d.url;
    n.why.textContent = d.why;
    n.key('open').hidden = d.url === '';
  };
  return { ...n, fill };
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
      el(doc, 'style', { text: `${NOTICE_CSS}.nt{max-width:100%}.br i{transform:scaleX(.6)}` }),
      n.wrap,
    );
  };
}

/** The notice that shows now takes a new pop-up. */
let update: ((d: NoticeData) => void) | null = null;

/**
 * Shows (or updates) the notice. `act` runs a button's action in the
 * background and resolves with whether it worked.
 */
export function showPopupNotice(
  doc: Document,
  data: NoticeData,
  act: (token: string, action: NoticeAction) => Promise<boolean>,
): () => void {
  const shown = shownNotice('popup');
  if (shown && update) {
    update(data);
    return () => shown.close();
  }
  let current = data;
  const n = build(doc, data.style);
  const { status } = n;
  const [open, allow, mute] = [n.key('open'), n.key('allow'), n.key('mute')];
  n.fill(data);
  const run = async (action: NoticeAction) => {
    if (current.sample) return handle.close();
    const ok = await act(current.token, action).catch(() => false);
    status.hidden = false;
    if (!ok) {
      status.className = 'bad';
      status.textContent = 'NoAd could not do that. Use the NoAd button: Site → Pop-ups.';
      return;
    }
    if (action === 'open') return handle.close();
    status.className = 'ok';
    status.textContent =
      action === 'allow' ? 'Pop-ups are allowed on this site.' : 'NoAd will not show this notice again.';
    allow.disabled = mute.disabled = true;
    handle.restart(true); // Slim: keep the answer in view.
  };
  update = (d) => {
    current = d;
    status.hidden = true;
    allow.disabled = mute.disabled = false;
    n.fill(d);
    handle.restart();
  };
  const handle: NoticeHandle = showNotice(doc, {
    key: 'popup',
    parts: n,
    ms: NOTICE_MS,
    look: data.look,
    actions: [
      [open, () => void run('open')],
      [allow, () => void run('allow')],
      [mute, () => void run('mute')],
    ],
  });
  return () => handle.close();
}
