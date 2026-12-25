/** Hiding elements: temporary filters (zapper), scopes and per-site annoyance kinds. */

/** Where a kept filter applies: this host, its whole registrable domain, or every site. */
export const COSMETIC_SCOPES = ['site', 'domain', 'all'] as const;
export type CosmeticScope = (typeof COSMETIC_SCOPES)[number];

/** A tab's temporary filters for its current site. */
export interface TempCosmeticsView {
  host: string;
  selectors: string[];
}

/** Page annoyances NoAd can hide per site, with heuristics in the page. */
export const ANNOYANCE_KINDS = ['sticky', 'floatingVideo', 'newsletter', 'chat'] as const;
export type AnnoyanceKind = (typeof ANNOYANCE_KINDS)[number];

export const ANNOYANCE_LABEL: Record<AnnoyanceKind, string> = {
  sticky: 'Sticky headers and footers',
  floatingVideo: 'Floating video players',
  newsletter: 'Newsletter and sign-up pop-ups',
  chat: 'Chat widgets',
};

/** A pop-up NoAd closed (popup Site tab, the in-page notice). */
export interface BlockedPopupView {
  id: number;
  /** Where the pop-up was going ('' when it closed before it had an address). */
  url: string;
  at: number;
  kind: 'filter' | 'site' | 'guard';
  /** The reason, in words. */
  why: string;
  /** The filter and its list, for `filter`. */
  rule: string | null;
  list: string | null;
}

/** `popups.recent`: a tab's blocked pop-ups and its site's pop-up settings. */
export interface PopupsView {
  /** The tab's site, or null (not a web page). */
  host: string | null;
  /** The site's policy (Popup → Site), or null: filters and the guard decide. */
  policy: 'block' | 'allow' | null;
  /** The pop-up guard is on for the site (Medium mode and up). */
  guard: boolean;
  /** The in-page notice is on (Settings → Notifications). */
  notice: boolean;
  items: BlockedPopupView[];
}

/** What the background sends the top frame's content script when it blocks a pop-up. */
export interface PopupNoticeMessage {
  noad: 'popup-notice';
  /** Proves the notice's buttons come from this notice (`popups.notice`). */
  token: string;
  /** Pop-ups blocked on this page while the notice shows. */
  count: number;
  url: string;
  why: string;
  /** The user's accent: the fill colour and the text on it (#rrggbb), and the panel shape. */
  accent: string;
  onAccent: string;
  shape: string;
}
