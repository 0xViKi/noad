import type { AnnoyanceKind } from './hiding.ts';
/**
 * Cosmetic filtering data shared by the background (which compiles and serves
 * it) and the content script (which evaluates it). Procedural filters are
 * parsed in @noad/cosmetic-engine.
 */

/** Text match: a regular expression source and flags (literals are escaped). */
export interface TextPattern {
  re: string;
  flags: string;
}

export type ProceduralTask =
  /** CSS relative to the current elements (`> .x`, `.y`), or to the document for the first step. */
  | { op: 'spath'; css: string }
  /** Keep elements where `sub` finds something (`not`: where it finds nothing). */
  | { op: 'has'; sub: ProceduralSelector; not: boolean }
  | { op: 'has-text'; p: TextPattern }
  | { op: 'matches-css'; pseudo: '' | '::before' | '::after'; name: string; p: TextPattern }
  | { op: 'matches-attr'; name: TextPattern; value: TextPattern | null }
  | { op: 'matches-path'; p: TextPattern }
  | { op: 'matches-media'; query: string }
  | { op: 'min-text-length'; n: number }
  | { op: 'upward'; n: number }
  | { op: 'upward-css'; css: string }
  | { op: 'xpath'; expr: string }
  | { op: 'watch-attr'; attrs: string[] };

export type ProceduralAction =
  | { type: 'hide' }
  | { type: 'remove' }
  | { type: 'style'; decls: string }
  | { type: 'remove-attr'; p: TextPattern }
  | { type: 'remove-class'; p: TextPattern };

export interface ProceduralSelector {
  /** Leading CSS selector; '' when the filter starts with an operator. */
  css: string;
  tasks: ProceduralTask[];
}

export interface ProceduralFilter extends ProceduralSelector {
  action: ProceduralAction;
}

/** What a frame's content script gets from `cosmetic.page`. Stylesheets are injected by the background. */
export interface FrameCosmetics {
  /** Attribute that hides an element (the background injected `[token]{display:none!important}`). */
  token: string;
  /** Procedural filters; a `style` action uses attribute `${token}-${index}`. */
  procedural: ProceduralFilter[];
  /** Report classes and ids for generic rules (`cosmetic.generic`). */
  generic: boolean;
  /**
   * Strong and Aggressive modes (annoyance lists on): give scrolling back when
   * NoAd hid an overlay that had locked the page. Top frame only.
   */
  overlays: boolean;
  /** Per-site annoyance kinds to check in the page (top frame; Popup → Hide). */
  annoyances?: AnnoyanceKind[];
}
