/** Filter-list management as the UI sees it (RPC results). */

export interface ListVersionInfo {
  sha256: string;
  /** Network plus cosmetic rules; null for the bundled snapshot until it is analysed. */
  rules: number | null;
  /** When it was downloaded (or, for the bundled snapshot, when the build took it). */
  fetchedAt: number | null;
  source: 'bundled' | 'download' | 'file';
}

export interface ListProblem {
  code: string;
  message: string;
}

export interface ListRow {
  id: string;
  title: string;
  kind: 'catalog' | 'custom';
  category: string | null;
  url: string | null;
  homepage: string | null;
  license: string | null;
  /** Optional catalogue list (off by default): what turning it on costs. */
  optional: string | null;
  /** Catalogue: not turned off by the user. Custom: turned on. */
  enabled: boolean;
  /** Enforced right now (enabled, and used by the current mode). */
  inUse: boolean;
  /** Version in use; null for a custom list that has never been downloaded. */
  active: ListVersionInfo | null;
  /** Downloaded versions kept for rollback. */
  retained: number;
  canRollback: boolean;
  /** A download that failed a sanity gate, waiting for the user. */
  held: { rules: number; fetchedAt: number; problems: ListProblem[] } | null;
  lastCheckAt: number | null;
  lastSuccessAt: number | null;
  nextCheckAt: number | null;
  lastError: (ListProblem & { at: number }) | null;
}

/** NoAd's own lists (`filters/` in NoAd's repository) as the version in use has them. */
export interface NoAdListsView {
  /** Where the files are kept (GitHub). */
  source: string;
  lists: {
    id: string;
    title: string;
    /** What an entry blocks, in words. */
    blocks: string;
    /** The list's `! Version:`; null when the text cannot be read. */
    version: string | null;
    entries: { domain: string; why: string; seen: string | null }[];
  }[];
}

export interface ListsOverview {
  autoUpdate: boolean;
  lists: ListRow[];
}

export type ListUpdateOutcome =
  'updated' | 'unchanged' | 'not-modified' | 'held' | 'skipped' | 'failed' | 'activation-failed';

export interface ListUpdateSummary {
  results: { id: string; outcome: ListUpdateOutcome; problems: ListProblem[] }[];
  overview: ListsOverview;
}

/** Chromium's DNR rule budget as list updates use it (the dashboard's budget meter). */
export interface RuleBudget {
  /** The browser's limits, read live. Null where the browser does not report one. */
  limits: {
    dynamic: number | null;
    unsafe: number | null;
    regex: number | null;
    disabledStatic: number | null;
  };
  /** The share of those limits list updates may use (the rest is kept for user rules). */
  reserved: { dynamic: number; unsafe: number; regex: number; disabledStatic: number };
  /** Counted live from the browser: every dynamic rule, and disabled static rules. */
  used: { dynamic: number; unsafe: number; regex: number; disabledStatic: number };
  /** Per updated list: rules added, dropped for lack of room, static rules disabled. */
  lists: { listId: string; added: number; dropped: number; disabled: number; notDisabled: number }[];
}

/** What one list contributes (list intelligence). Rules are compared after normalisation. */
export interface ListInsight {
  id: string;
  rules: number;
  network: number;
  cosmetic: number;
  exceptions: number;
  /** Lines the parser could not use. */
  dropped: number;
  /** Rules repeating one earlier in the same list. */
  duplicatesWithin: number;
  /** Distinct rules that at least one other analysed list also has. */
  sharedWithOthers: number;
  /** Distinct rules no other analysed list has. */
  unique: number;
  /** The list's share of all distinct rules across the analysed lists, 0–1. */
  share: number;
}

export interface ListOverlap {
  a: string;
  b: string;
  shared: number;
  /** Shared rules over the union, 0–1. */
  jaccard: number;
  /** Shared rules over the smaller list, 0–1. */
  contained: number;
}

export type ListWarningCode =
  | 'duplicate-list'
  | 'overlap'
  | 'invalid-rules'
  | 'internal-duplicates'
  | 'stale'
  | 'oversized'
  | 'suspicious-source';

/** Explained, never acted on automatically. */
export interface ListWarning {
  code: ListWarningCode;
  severity: 'info' | 'warning';
  listIds: string[];
  message: string;
}

export interface ListIntelligence {
  computedAt: number;
  /** Distinct rules across the analysed lists. */
  totalUnique: number;
  /** Largest first ("which lists contribute the most rules"). */
  lists: ListInsight[];
  overlaps: ListOverlap[];
  warnings: ListWarning[];
  /** Lists left out, with the reason (e.g. no text on this device yet). */
  notAnalysed: { id: string; reason: string }[];
}

/** One line of a backup's compatibility report. */
export interface BackupImportItem {
  area: 'lists' | 'custom-lists' | 'rules' | 'trusted-sites' | 'settings' | 'dynamic-filtering' | 'switches';
  /** What the backup contained, as it named it. */
  source: string;
  /**
   * imported: carried over as is. approximated: carried over with a stated
   * difference. unsupported: NoAd cannot do it (yet). skipped: not needed.
   */
  status: 'imported' | 'approximated' | 'unsupported' | 'skipped';
  detail: string;
}

/** What importing a uBlock Origin or AdGuard backup would change (shown before anything is applied). */
export interface BackupImportPlan {
  format: 'ublock-origin' | 'adguard';
  /** The exporting extension's version, if the backup states it. */
  sourceVersion: string | null;
  exportedAt: number | null;
  /** Catalogue lists the backup has turned on. */
  catalogLists: string[];
  /** The protection mode that covers them (never Aggressive). */
  mode: 'light' | 'medium' | 'strong';
  /** Catalogue lists of that mode the backup did not have, to be turned off. */
  turnOff: string[];
  /** Lists to subscribe to by address. `allowed`: NoAd may already download from that host. */
  customLists: { title: string; url: string; allowed: boolean }[];
  /** The user's own rules, imported as a custom list. */
  userRules: { title: string; text: string; rules: number } | null;
  pausedSites: string[];
  items: BackupImportItem[];
}

export interface BackupImportResult {
  /** Configuration saved before the import (restorable). */
  backupKey: string;
  items: BackupImportItem[];
  overview: ListsOverview;
}
