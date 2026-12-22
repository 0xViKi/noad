/** Why NoAd blocked a page (the blocked page shows it). */
export interface BlockReason {
  /** `rule`: a filter-list or user rule; `site`: the user's denylist. */
  kind: 'rule' | 'site';
  /** The rule as written, or a description of it (Chromium Standard: the DNR rule in words). */
  text: string;
  listId: string | null;
  /** 1-based line in the list, when known. */
  line: number | null;
  /** True when NoAd worked the rule out afterwards instead of seeing it decide. */
  inferred: boolean;
}

/** A page NoAd blocked in the asking tab (`blocked.info`). */
export interface BlockedInfo {
  url: string;
  host: string;
  reason: BlockReason | null;
  time: number;
  /**
   * Chromium: the browser's error page for the blocked address is in the
   * tab's history just before NoAd's page (NoAd opened its page after the
   * error). Going back must skip both entries.
   */
  afterError?: boolean;
}
