/**
 * "Page blocked" as a notice (private windows, Chromium): the browser cannot
 * show NoAd's blocked page there, so NoAd leaves the blocked page and tells
 * the user about it on the page before. Same style as the pop-up notice (Card
 * or Slim), in the warning colour for a dangerous site. It closes after 5 s.
 */
import type { NoticeStyle } from '@noad/shared-types';
import { buildNotice, noticeStyle, showNotice } from './notice.ts';
import { applyLook, safeLook, type ToolLook } from './tool-look.ts';

export const PAGE_NOTICE_MS = 5000;

export type PageNoticeAction = 'details' | 'proceed';

export interface PageNoticeData {
  token: string;
  host: string;
  why: string;
  danger: boolean;
  /** Messages is on: "Details" opens it in the popup. */
  details: boolean;
  style: NoticeStyle;
  look: ToolLook;
}

/** The message from the background, checked; null when it is not one. */
export function pageNoticeData(message: unknown): PageNoticeData | null {
  const m = (typeof message === 'object' && message !== null ? message : {}) as Record<string, unknown>;
  const { token, host, why } = m;
  if (m['noad'] !== 'page-notice') return null;
  if (typeof token !== 'string' || typeof host !== 'string' || typeof why !== 'string') return null;
  return {
    token,
    host,
    why,
    danger: m['danger'] === true,
    details: m['details'] === true,
    style: noticeStyle(m['style']),
    look: safeLook(m['look']),
  };
}

export function showPageNotice(
  doc: Document,
  d: PageNoticeData,
  act: (token: string, action: PageNoticeAction) => Promise<boolean>,
): void {
  const details: [string, string, string] = ['Details', 'details', 'p'];
  const n = buildNotice(doc, d.style, {
    kind: 'page',
    label: 'NoAd blocked a page',
    icon: ['M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z', d.danger ? 'M12 8v5M12 16v.2' : 'M8.5 15.5l7-7'],
    buttons: [...(d.details ? [details] : []), ['Proceed once', 'proceed']],
  });
  applyLook(n.wrap, d.look, doc.defaultView!);
  if (d.danger) {
    const s = n.wrap.style;
    const colour = s.getPropertyValue('--bad');
    s.setProperty('--ink', colour);
    s.setProperty('--fill', colour);
    s.setProperty('--on', s.colorScheme === 'light' ? '#ffffff' : '#07080d');
  }
  n.title.textContent = 'Page blocked';
  n.sub.textContent = n.sub.title = d.host;
  n.why.textContent = d.why;
  const run = async (action: PageNoticeAction, failed: string) => {
    if (await act(d.token, action).catch(() => false)) return handle.close();
    n.status.hidden = false;
    n.status.className = 'bad';
    n.status.textContent = failed;
    handle.restart(true);
  };
  const onDetails: [HTMLButtonElement, () => void] = [
    n.key('details'),
    () => void run('details', 'Click the NoAd button, then Messages, to see why.'),
  ];
  const handle = showNotice(doc, {
    key: 'page',
    parts: n,
    ms: PAGE_NOTICE_MS,
    look: d.look,
    actions: [
      ...(d.details ? [onDetails] : []),
      [n.key('proceed'), () => void run('proceed', 'NoAd could not open this page.')],
    ],
  });
}
