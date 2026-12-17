/** Dashboard → Rules editor: "My filters" as text, with saved versions. */

/** A problem on one line of a rules text. Errors stop a save; warnings do not. */
export interface LineProblem {
  /** 1-based. */
  line: number;
  severity: 'error' | 'warning';
  message: string;
  code: string | null;
}

export interface MyFiltersVersion {
  /** When this text was replaced (ms since epoch); the id of the version. */
  at: number;
  rules: number;
  lines: number;
  /** What replaced it: a save in the editor, the picker, the logger, a restore. */
  reason: string;
}

export interface MyFiltersView {
  text: string;
  rules: number;
  /** Earlier texts, newest first. */
  versions: MyFiltersVersion[];
}

export interface MyFiltersSaveResult {
  saved: boolean;
  view: MyFiltersView;
  problems: LineProblem[];
}

/** A temporary rule from the logger (until the browser closes). */
export interface TempRule {
  filter: string;
  /** When it was added (ms since epoch). */
  at: number;
}

export interface TempRulesView {
  /** False where the browser cannot hold session rules. */
  supported: boolean;
  rules: TempRule[];
}

/** Earlier versions kept (and at most this many characters in all). */
export const MAX_MY_FILTERS_VERSIONS = 20;
export const MAX_MY_FILTERS_HISTORY_CHARS = 4 * 1024 * 1024;
