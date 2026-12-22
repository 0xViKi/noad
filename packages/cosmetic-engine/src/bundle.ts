/**
 * Compiles one list's cosmetic rules into a JSON bundle: generic selectors
 * split into low (keyed by leading class or id, injected only where the page
 * has that class or id) and high (injected everywhere), domain-scoped entries,
 * exceptions, and the network rules that switch cosmetic filtering off on a
 * page (`$elemhide`, `$generichide`, `$specifichide`, `$document`).
 *
 * Bundles are built for the bundled list snapshots at build time
 * (`cosmetics/<id>.json`) and for downloaded versions in the background.
 */
import { parseScriptlet } from '@noad/scriptlets';
import { type CosmeticRule, type NetworkRule, POPUP_TYPE_MASK } from '@noad/shared-types';
import { isSafeDeclarations, isSafeSelector, lowGenericKey } from './css.ts';
import {
  type ProceduralFilter,
  type ProceduralParse,
  type ProceduralSelector,
  containsProcedural,
  parseProcedural,
} from './procedural.ts';

export const BUNDLE_FORMAT = 4;

export type EntryKind = 'hide' | 'style' | 'procedural' | 'scriptlet' | 'html';

/** A rule bound to domains (or generic with exclusions only). */
export interface CosmeticEntry {
  k: EntryKind;
  /** The rule body as written: what exceptions are matched against. */
  key: string;
  /** `style`: [selector, declarations]; `procedural`: the parsed filter. */
  d?: [string, string] | ProceduralFilter;
  /** `scriptlet`: canonical name then arguments (`key` is their JSON); empty for `#@#+js()`. */
  s?: string[];
  /** Domains (hostnames or `entity.*`). Empty with `x` set: everywhere except `x`. */
  i: string[];
  x: string[];
  /** 1 for exceptions (`#@#`). */
  e?: 1;
}

export interface CosmeticBundle {
  format: typeof BUNDLE_FORMAT;
  listId: string;
  /** [key, selector]: `.ad > img` under `.ad`. */
  low: [string, string][];
  high: string[];
  /** `#@#selector` with no domains: never injected as a generic rule. */
  genericExceptions: string[];
  entries: CosmeticEntry[];
  /** Raw text of network exceptions that turn cosmetic filtering off on matching pages. */
  exemptions: string[];
  /**
   * Raw text of the list's `$popup` filters (and their exceptions and
   * `$badfilter`s). The background closes a new tab whose address they match.
   * Here rather than in the network rules so every build has them: Chromium
   * Standard runs no engine of its own.
   */
  popups: string[];
  /**
   * Raw text of the list's `$urlskip` filters and exceptions. Chromium sends a
   * skipped redirect to NoAd's skip page, which asks the background where to go.
   */
  urlskips: string[];
  dropped: Record<string, number>;
}

function kindOf(rule: CosmeticRule): EntryKind {
  switch (rule.kind) {
    case 'hide':
      return 'hide';
    case 'style': {
      const s = plainStyle(rule.body.trim());
      return s !== null && !containsProcedural(s[0]) ? 'style' : 'procedural';
    }
    case 'remove':
    case 'procedural':
      return 'procedural';
    case 'scriptlet':
      return 'scriptlet';
    case 'html':
      return 'html';
  }
}

/** `sel:style(decls)` or `sel { decls }` → [sel, decls]; null when unsafe. */
function plainStyle(body: string): [string, string] | null {
  const m = /^(.+?):style\((.*)\)$/s.exec(body) ?? /^([^{}]+)\{([^{}]*)\}$/s.exec(body);
  if (m === null) return null;
  const sel = (m[1] as string).trim();
  const decls = (m[2] as string).trim();
  return isSafeSelector(sel) && isSafeDeclarations(decls) ? [sel, decls] : null;
}

export interface CompileOptions {
  /** The list may use scriptlets uBlock Origin reserves for trusted sources. */
  trustedScriptlets?: boolean;
}

export function compileBundle(
  listId: string,
  cosmetic: readonly CosmeticRule[],
  network: readonly NetworkRule[],
  options: CompileOptions = {},
): CosmeticBundle {
  const bundle: CosmeticBundle = {
    format: BUNDLE_FORMAT,
    listId,
    low: [],
    high: [],
    genericExceptions: [],
    entries: [],
    exemptions: [],
    popups: [],
    urlskips: [],
    dropped: {},
  };
  const drop = (reason: string): void => {
    bundle.dropped[reason] = (bundle.dropped[reason] ?? 0) + 1;
  };
  const seenGeneric = new Set<string>();

  for (const rule of cosmetic) {
    let body = rule.body.trim();
    const k = kindOf(rule);
    if (k === 'html' && isAdGuardHtml(rule.raw)) {
      const converted = adGuardHtmlToSelector(body);
      if (typeof converted !== 'string') {
        drop(converted.reason);
        continue;
      }
      body = converted;
    }
    const generic = rule.domains.include.length === 0 && rule.domains.exclude.length === 0;

    if (k === 'hide' && !rule.exception && generic) {
      if (!isSafeSelector(body)) {
        drop('unsafe selector');
        continue;
      }
      if (seenGeneric.has(body)) continue;
      seenGeneric.add(body);
      const key = lowGenericKey(body);
      if (key === null) bundle.high.push(body);
      else bundle.low.push([key, body]);
      continue;
    }
    if (k === 'hide' && rule.exception && generic) {
      bundle.genericExceptions.push(body);
      continue;
    }
    if (generic && !rule.exception && k !== 'hide') {
      // Generic procedural, style or scriptlet rules would run on every page.
      // uBO refuses them as well; lists use domain-scoped forms.
      drop(`generic ${k} rule`);
      continue;
    }

    const entry: CosmeticEntry = { k, key: body, i: [...rule.domains.include], x: [...rule.domains.exclude] };
    if (rule.exception) entry.e = 1;
    if (k === 'scriptlet') {
      // Exceptions name scriptlets too: both sides are normalised (aliases, `.js`).
      const p = parseScriptlet(body, options.trustedScriptlets === true || rule.exception);
      if (!p.ok) {
        drop(p.reason);
        continue;
      }
      if (p.target === null && !rule.exception) {
        drop('empty scriptlet');
        continue;
      }
      entry.s = p.args;
      entry.key = JSON.stringify(p.args);
      bundle.entries.push(entry);
      continue;
    }
    if (k === 'html') {
      // Firefox only: elements removed from the HTML before the page parses it.
      const p = parseHtmlFilter(body);
      if (!p.ok) {
        drop(p.reason);
        continue;
      }
      entry.key = body;
      if (!rule.exception) entry.d = p.filter;
      bundle.entries.push(entry);
      continue;
    }
    if (!rule.exception) {
      if (k === 'hide' && !isSafeSelector(body)) {
        drop('unsafe selector');
        continue;
      }
      if (k === 'style' && /\{\s*remove\s*:\s*true\s*;?\s*\}$/.test(body)) {
        // AdGuard `selector { remove: true; }`
        const sel = body.slice(0, body.lastIndexOf('{')).trim();
        const p = parseProcedural(`${sel}:remove()`);
        if (!p.ok) {
          drop(p.reason);
          continue;
        }
        entry.k = 'procedural';
        entry.d = p.filter;
        bundle.entries.push(entry);
        continue;
      }
      if (k === 'style') {
        const s = plainStyle(body);
        if (s === null) {
          drop('unsafe style');
          continue;
        }
        entry.d = s;
      }
      if (k === 'procedural') {
        const p = parseProcedural(body);
        if (!p.ok) {
          drop(p.reason);
          continue;
        }
        // A procedural filter that is plain CSS after all (`:remove()` on a
        // selector) still needs the content script for its action.
        entry.d = p.filter;
      }
    }
    bundle.entries.push(entry);
  }

  for (const rule of network) {
    if (rule.exception && (rule.cosmeticExemption !== undefined || rule.document === true)) {
      bundle.exemptions.push(rule.raw);
    }
    if ((rule.types & POPUP_TYPE_MASK) !== 0) bundle.popups.push(rule.raw);
    if (rule.urlskip !== undefined) bundle.urlskips.push(rule.raw);
  }
  return bundle;
}

/** Operators that need a rendered page or a live DOM: refused in HTML filters. */
const HTML_UNSUPPORTED = new Set(['matches-css', 'matches-media', 'matches-path', 'watch-attr']);

function htmlOperatorProblem(ps: ProceduralSelector): string | null {
  for (const t of ps.tasks) {
    if (HTML_UNSUPPORTED.has(t.op)) return `:${t.op}() in HTML filter`;
    if (t.op === 'has') {
      const inner = htmlOperatorProblem(t.sub);
      if (inner !== null) return inner;
    }
  }
  return null;
}

/** An HTML filter body (`##^body`): a CSS selector with optional procedural operators, no action. */
export function parseHtmlFilter(body: string): ProceduralParse {
  if (body === '') return { ok: false, reason: 'empty HTML filter' };
  const p = parseProcedural(body);
  if (!p.ok) return p;
  if (p.filter.action.type !== 'hide') return { ok: false, reason: 'action in HTML filter' };
  if (p.filter.css !== '' && !isSafeSelector(p.filter.css)) return { ok: false, reason: 'unsafe selector' };
  const problem = htmlOperatorProblem(p.filter);
  return problem === null ? p : { ok: false, reason: problem };
}

/** AdGuard HTML rules use `$$` / `$@$`; uBlock Origin's use `##^` / `#@#^`. */
function isAdGuardHtml(raw: string): boolean {
  return !/#@?#\^/.test(raw) && /\$@?\$/.test(raw);
}

const ADG_ATTR = /^\[([\w-]+)="((?:[^"]|"")*)"\]/;

/**
 * AdGuard `tag[attr="value"][tag-content="text"]` to the uBlock Origin form:
 * `[attr="value"]` means "contains" there, so `[attr*="value"]`;
 * `tag-content` becomes `:has-text()`. `wildcard`, `max-length` and
 * `min-length` are refused.
 */
export function adGuardHtmlToSelector(body: string): string | { reason: string } {
  const tag = /^[a-zA-Z][\w-]*/.exec(body)?.[0] ?? '';
  let rest = body.slice(tag.length);
  let css = tag;
  const texts: string[] = [];
  while (rest !== '') {
    const m = ADG_ATTR.exec(rest);
    if (m === null) return { reason: 'AdGuard HTML rule syntax' };
    const name = m[1] as string;
    const value = (m[2] as string).replace(/""/g, '"');
    rest = rest.slice(m[0].length);
    if (name === 'tag-content') texts.push(value);
    else if (name === 'wildcard' || name === 'max-length' || name === 'min-length')
      return { reason: `AdGuard HTML ${name}` };
    else css += `[${name}*=${JSON.stringify(value)}]`;
  }
  if (css === '') return { reason: 'AdGuard HTML rule without a tag or attribute' };
  for (const t of texts) {
    if (/[()]/.test(t) || t.startsWith('/')) return { reason: 'AdGuard HTML tag-content with brackets' };
    css += `:has-text(${t})`;
  }
  return css;
}

/** Shape check for a bundle read from the package or a cache (both written by NoAd). */
export function isBundle(x: unknown): x is CosmeticBundle {
  if (typeof x !== 'object' || x === null) return false;
  const b = x as Partial<CosmeticBundle>;
  return (
    b.format === BUNDLE_FORMAT &&
    typeof b.listId === 'string' &&
    Array.isArray(b.low) &&
    Array.isArray(b.high) &&
    Array.isArray(b.genericExceptions) &&
    Array.isArray(b.entries) &&
    Array.isArray(b.exemptions) &&
    Array.isArray(b.popups) &&
    Array.isArray(b.urlskips)
  );
}
