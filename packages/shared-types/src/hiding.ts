/** Hiding elements: temporary filters (zapper), scopes and per-site annoyance kinds. */
import { ACCENT_COLOURS } from './accents.ts';
import type { MOTIONS, SHAPES, ThemePreference, UiSettings } from './config.ts';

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
  /** Card or Slim (Appearance → Popup → Pop-up notice). */
  style: string;
  look: ToolLook;
}

/** How NoAd's on-page tools (Zapper, Picker, pop-up notice) look: they follow the dashboard. */
export interface ToolLook {
  /** `system` is resolved in the page. */
  theme: ThemePreference;
  /** The accent (#rrggbb): the fill, the text on it, and the accent as a line or text on dark and light. */
  fill: string;
  onFill: string;
  inkDark: string;
  inkLight: string;
  shape: (typeof SHAPES)[number];
  motion: (typeof MOTIONS)[number];
}

export function toolLook(ui: Pick<UiSettings, 'theme' | 'accent' | 'shape' | 'motion'>): ToolLook {
  const c = ACCENT_COLOURS[ui.accent];
  return {
    theme: ui.theme,
    fill: c.fill,
    onFill: c.onFill,
    inkDark: c.ink.dark,
    inkLight: c.ink.light,
    shape: ui.shape,
    motion: ui.motion,
  };
}
