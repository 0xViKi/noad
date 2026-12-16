/** What content scripts report about their page (`page.report`), and what the popup reads (`page.info`). */

/** Main-thread time one frame's content script spent, measured by itself. */
export interface ContentCost {
  frameId: number;
  url: string;
  /** Startup plus every filtering pass, in ms (the browser's parsing of the script is not included). */
  ms: number;
  passes: number;
}

export interface PageInfo {
  /**
   * The site marks the page as not free to read (schema.org
   * `isAccessibleForFree: false`). NoAd does not bypass paywalls; the popup says so.
   */
  paywall: boolean;
  /** Per frame, most recent first (at most 50). */
  contentCost: ContentCost[];
}
