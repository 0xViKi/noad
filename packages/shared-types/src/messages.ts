import type { BlockReason } from './blocked.ts';
import type { ToolLook } from './hiding.ts';
import type { PasswordCheck } from './privacy.ts';

/**
 * Popup → Messages: the blocked pop-ups, blocked pages and password warnings
 * of this browser session. Kept in `storage.session` (memory only); a private
 * window's messages go away with their tab.
 */
export const MESSAGES_MAX = 50;

/** What a message is about, with what the popup shows for it. */
export type MessageDetail =
  | { kind: 'popup'; url: string; why: string; opener: string }
  | { kind: 'page'; url: string; reason: BlockReason | null; danger: boolean }
  | { kind: 'password'; check: PasswordCheck['kind']; site: string; imitates: string | null };

export interface NoadMessage {
  id: number;
  at: number;
  /** The tab it is about (or the page that shows its notice). */
  tabId: number;
  /** The site it names. */
  host: string;
  /** From a private window: shown only there, deleted when its tab closes. */
  private: boolean;
  /** Not opened in the popup yet. */
  fresh: boolean;
  /** How often the same pop-up address was blocked. */
  count: number;
  /** A blocked page whose tab still shows the browser's error page (private windows). */
  waiting: boolean;
  detail: MessageDetail;
}

export type MessageAction = 'open' | 'allow' | 'known' | 'proceed' | 'close';

/** What the popup opens on: a message, and whether its tab closes after the countdown. */
export interface MessageFocus {
  id: number;
  countdown: boolean;
}

/** What the background sends a page after NoAd left a blocked page (private windows). */
export interface PageNoticeMessage {
  noad: 'page-notice';
  /** Proves the notice's buttons come from this notice (`messages.notice`). */
  token: string;
  host: string;
  why: string;
  /** On a threat list: the warning colour. */
  danger: boolean;
  /** Messages is on: "Details" opens it in the popup. */
  details: boolean;
  /** Card or Slim (Appearance → Popup → Pop-up notice). */
  style: string;
  look: ToolLook;
}
