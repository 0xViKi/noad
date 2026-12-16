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
