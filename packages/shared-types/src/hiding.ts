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
