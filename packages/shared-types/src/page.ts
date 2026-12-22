/** What content scripts report about their page (`page.report`), and what the popup reads (`page.info`). */

/** Main-thread time one frame's content script spent, measured by itself. */
export interface ContentCost {
  frameId: number;
  url: string;
  /** Startup plus every filtering pass, in ms (the browser's parsing of the script is not included). */
  ms: number;
  passes: number;
}

/**
 * Why NoAd thinks a page may be broken by blocking (best effort, never certain):
 * - `first-party`: NoAd blocked requests to the page's own site;
 * - `reloads`: the page loaded the same address many times in a short time;
 * - `anti-adblock`: the page shows a message that asks to turn off the ad blocker.
 */
export type BreakageReason = 'first-party' | 'reloads' | 'anti-adblock';
export const BREAKAGE_REASONS: readonly BreakageReason[] = ['first-party', 'reloads', 'anti-adblock'];

/** First-party blocks on one page before NoAd says the page may be broken. */
export const BREAKAGE_FIRST_PARTY_MIN = 3;
/** Loads of the same address, within `BREAKAGE_RELOAD_WINDOW_MS`, before NoAd says so. */
export const BREAKAGE_RELOADS_MIN = 3;
export const BREAKAGE_RELOAD_WINDOW_MS = 60_000;

export interface PageInfo {
  /**
   * The site marks the page as not free to read (schema.org
   * `isAccessibleForFree: false`). NoAd does not bypass paywalls; the popup says so.
   */
  paywall: boolean;
  /** Per frame, most recent first (at most 50). */
  contentCost: ContentCost[];
  /** Requests NoAd blocked on this page to the page's own site (registrable domain). */
  firstPartyBlocks: number;
  /** Signs that blocking broke the page; empty when NoAd sees none. */
  breakage: BreakageReason[];
  /** Session-recording services the page loaded or tried to load (P8). */
  recorders: string[];
}

/** A site a page loaded resources from (popup → Stats, "Loaded on this page"). */
export interface LoadedDomain {
  domain: string;
  /** Resources loaded from it. */
  count: number;
}
