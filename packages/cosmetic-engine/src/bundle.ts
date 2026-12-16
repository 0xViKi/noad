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
import type { CosmeticRule, NetworkRule } from '@noad/shared-types';
import { isSafeDeclarations, isSafeSelector, lowGenericKey } from './css.ts';
import { type ProceduralFilter, containsProcedural, parseProcedural } from './procedural.ts';

export const BUNDLE_FORMAT = 1;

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
    dropped: {},
  };
  const drop = (reason: string): void => {
    bundle.dropped[reason] = (bundle.dropped[reason] ?? 0) + 1;
  };
  const seenGeneric = new Set<string>();

  for (const rule of cosmetic) {
    const body = rule.body.trim();
    const k = kindOf(rule);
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
  }
  return bundle;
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
    Array.isArray(b.exemptions)
  );
}
