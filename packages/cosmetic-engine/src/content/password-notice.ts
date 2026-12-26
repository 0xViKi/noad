/**
 * The password warning (S6) as a notice in the page's corner, in the same
 * style as the pop-up notice (Card or Slim). A site that is new to you closes
 * after 10 s. The two risks (no encryption, look-alike) have their own colour,
 * are always open and stay until you close them.
 */
import type { NoticeStyle, PasswordNoticeMessage } from '@noad/shared-types';
import { buildNotice, noticeStyle, showNotice, type NoticeHandle } from './notice.ts';
import { applyLook, safeLook, type ToolLook } from './tool-look.ts';

export const PASSWORD_NOTICE_MS = 10_000;
/** After Leave this page: when the page is still here, the button closes the tab. */
const LEAVE_MS = 1500;

export type PasswordAction = 'known' | 'leave' | 'close';

export interface PasswordNoticeData {
  token: string;
  kind: PasswordNoticeMessage['kind'];
  site: string;
  imitates: string | null;
  style: NoticeStyle;
  look: ToolLook;
}

/** The message from the background, checked; null when it is not one. */
export function passwordNoticeData(message: unknown): PasswordNoticeData | null {
  const m = (typeof message === 'object' && message !== null ? message : {}) as Record<string, unknown>;
  const { token, kind, site, imitates } = m;
  if (m['noad'] !== 'password-notice' || typeof token !== 'string' || typeof site !== 'string') return null;
  if (kind !== 'new' && kind !== 'insecure' && kind !== 'lookalike') return null;
  return {
    token,
    kind,
    site,
    imitates: typeof imitates === 'string' ? imitates : null,
    style: noticeStyle(m['style']),
    look: safeLook(m['look']),
  };
}

const TEXT: Record<PasswordNoticeData['kind'], (d: PasswordNoticeData) => [title: string, why: string]> = {
  new: () => [
    'New site for a password',
    'You have not used a password here before. Check the address before you type it.',
  ],
  insecure: () => [
    'Page is not encrypted',
    'This page sends what you type without encryption. Others on the network can read your password.',
  ],
  lookalike: (d) => [
    'Is this the real site?',
    `It looks like ${d.imitates ?? 'another site'}, but it is a different site. Do not type your password unless you are sure.`,
  ],
};

const HEX = 'M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z';
const LEAVE: [string, string, string] = ['Leave this page', 'leave', 'p'];

export function showPasswordNotice(
  doc: Document,
  d: PasswordNoticeData,
  act: (token: string, action: PasswordAction) => Promise<boolean>,
): NoticeHandle {
  const risk = d.kind !== 'new';
  const n = buildNotice(doc, d.style, {
    kind: 'password',
    label: 'NoAd password warning',
    icon: [HEX, risk ? 'M12 8v5M12 16v.2' : 'M9 11.5h6V16H9zM10 11.5V10a2 2 0 0 1 4 0v1.5'],
    buttons:
      d.kind === 'new'
        ? [['I know this site', 'known', 'p']]
        : d.kind === 'insecure'
          ? [LEAVE]
          : [LEAVE, ['I know this site', 'known']],
  });
  n.wrap.dataset['kind'] = d.kind;
  applyLook(n.wrap, d.look, doc.defaultView!);
  if (risk) {
    const s = n.wrap.style;
    const colour = s.getPropertyValue(d.kind === 'lookalike' ? '--bad' : '--warn');
    s.setProperty('--ink', colour);
    s.setProperty('--fill', colour);
    s.setProperty('--on', s.colorScheme === 'light' ? '#ffffff' : '#07080d');
  }
  const [title, why] = TEXT[d.kind](d);
  n.title.textContent = title;
  n.sub.textContent = n.sub.title = d.kind === 'insecure' ? `http://${d.site}` : d.site;
  n.why.textContent = why;

  const { status } = n;
  const say = (ok: boolean, text: string) => {
    status.hidden = false;
    status.className = ok ? 'ok' : 'bad';
    status.textContent = text;
  };
  const known = async () => {
    if (await act(d.token, 'known').catch(() => false)) handle.close();
    else say(false, 'NoAd could not remember this site.');
  };
  // Back to the page before; with none, or when the page keeps you here, close the tab.
  let stays = doc.defaultView!.history.length <= 1;
  const leave = async () => {
    if (!(await act(d.token, stays ? 'close' : 'leave').catch(() => false)))
      return say(false, 'NoAd could not leave this page. Close the tab.');
    if (stays) return;
    setTimeout(() => {
      stays = true;
      n.key('leave').textContent = 'Close this tab';
      say(false, 'The page is still here.');
    }, LEAVE_MS);
  };
  const handle = showNotice(doc, {
    key: `password:${d.kind}:${d.site}`,
    parts: n,
    ms: risk ? null : PASSWORD_NOTICE_MS,
    look: d.look,
    actions: [
      ...(d.kind === 'insecure'
        ? []
        : [[n.key('known'), () => void known()] as [HTMLButtonElement, () => void]]),
      ...(risk ? [[n.key('leave'), () => void leave()] as [HTMLButtonElement, () => void]] : []),
    ],
  });
  return handle;
}
