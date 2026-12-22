/**
 * Per-site annoyance hiding (Popup → Hide), the part that is plain CSS:
 * known chat-widget and sign-up pop-up vendors. The page heuristics
 * (sticky bars, floating video, sign-up dialogs of any vendor) are in
 * `content/annoyances.ts`.
 */
import type { AnnoyanceKind } from '@noad/shared-types';

export const CHAT_SELECTORS = [
  '#intercom-container',
  '#intercom-frame',
  '.intercom-lightweight-app',
  '#hubspot-messages-iframe-container',
  '#drift-widget-container',
  '#drift-frame-controller',
  '#drift-frame-chat',
  'iframe#launcher[title*="messag" i]',
  'iframe#webWidget',
  '#zsiq_float',
  '.zsiq_floatmain',
  '#tidio-chat',
  '#tidio-chat-iframe',
  '.crisp-client',
  '#fc_frame',
  '#chat-widget-container',
  '#livechat-compact-container',
  'iframe[src*="tawk.to"]',
  '.tawk-min-container',
  '#olark-wrapper',
  '#smartsupp-widget-container',
  '.woot-widget-holder',
  '.woot--bubble-holder',
  '#gorgias-chat-container',
];

export const NEWSLETTER_SELECTORS = [
  '.mc-modal',
  '.mc-modal-bg',
  '.pum-overlay',
  '.sumome-react-wysiwyg-popup-container',
  '[id^="om-"][id$="-holder"]',
  'div[role="dialog"][aria-label="POPUP Form"]',
];

/** CSS for the kinds that vendor selectors cover. */
export function annoyanceCss(kinds: readonly AnnoyanceKind[]): string {
  const sels = [
    ...(kinds.includes('chat') ? CHAT_SELECTORS : []),
    ...(kinds.includes('newsletter') ? NEWSLETTER_SELECTORS : []),
  ];
  return sels.length === 0 ? '' : `${sels.join(',\n')}{display:none!important}\n`;
}
