/**
 * The merged cosmetic rules of every enabled list, queried per page. Exceptions
 * apply across lists (a `#@#` in one list cancels the same selector from any
 * other), like uBlock Origin.
 */
import { type CosmeticExemptions, FilterEngine, domainKeyList } from '@noad/filter-engine';
import { parseNetworkFilter } from '@noad/rule-parser';
import type { NetworkRule } from '@noad/shared-types';
import type { CosmeticBundle, CosmeticEntry } from './bundle.ts';
import type { ProceduralFilter, ProceduralSelector } from './procedural.ts';

/** One HTML filter: its rule body (for reports) and the selector to remove. */
export interface HtmlFilter extends ProceduralSelector {
  key: string;
}

/** What one page (frame) gets. Hide and style rules become one stylesheet. */
export interface PageCosmetics {
  exemptions: CosmeticExemptions;
  /** Domain-scoped hide selectors plus, unless `generichide`, the high-generic ones. */
  hide: string[];
  styles: [selector: string, declarations: string][];
  procedural: ProceduralFilter[];
  /** Scriptlet calls: canonical name, then arguments. */
  scriptlets: string[][];
  /** Whether the page should report its classes and ids for low-generic rules. */
  generic: boolean;
}

export interface CosmeticIndexStats {
  lists: number;
  low: number;
  high: number;
  entries: number;
  exemptions: number;
  popups: number;
  urlskips: number;
}

/** Rules handled in one step of a build. */
const STEP = 256;

const NONE: CosmeticExemptions = { elemhide: false, generichide: false, specifichide: false };

export class CosmeticIndex {
  readonly #low = new Map<string, string[]>();
  readonly #high: string[] = [];
  readonly #genericExceptions = new Set<string>();
  readonly #byDomain = new Map<string, CosmeticEntry[]>();
  /** Generic entries with exclusions only (`~a.com##.ad`). */
  readonly #unscoped: CosmeticEntry[] = [];
  #exempt: FilterEngine | null = null;
  #popups: FilterEngine | null = null;
  #urlskips: FilterEngine | null = null;
  #stats: CosmeticIndexStats = {
    lists: 0,
    low: 0,
    high: 0,
    entries: 0,
    exemptions: 0,
    popups: 0,
    urlskips: 0,
  };

  constructor(bundles: readonly CosmeticBundle[]) {
    const steps = this.#load(bundles);
    while (steps.next().done !== true);
  }

  /** The same index, built in small steps: the caller may do other work between them. */
  static *build(bundles: readonly CosmeticBundle[]): Generator<void, CosmeticIndex> {
    const index = new CosmeticIndex([]);
    yield* index.#load(bundles);
    return index;
  }

  *#load(bundles: readonly CosmeticBundle[]): Generator<void, void> {
    for (const b of bundles) for (const s of b.genericExceptions) this.#genericExceptions.add(s);
    const seenHigh = new Set<string>();
    let low = 0;
    let entries = 0;
    let n = 0;
    const exemptions: NetworkRule[] = [];
    const popups: NetworkRule[] = [];
    const urlskips: NetworkRule[] = [];
    for (const b of bundles) {
      for (const [key, sel] of b.low) {
        if (++n % STEP === 0) yield;
        if (this.#genericExceptions.has(sel)) continue;
        let list = this.#low.get(key);
        if (list === undefined) this.#low.set(key, (list = []));
        list.push(sel);
        low++;
      }
      for (const sel of b.high) {
        if (this.#genericExceptions.has(sel) || seenHigh.has(sel)) continue;
        seenHigh.add(sel);
        this.#high.push(sel);
      }
      for (const e of b.entries) {
        if (++n % STEP === 0) yield;
        entries++;
        if (e.i.length === 0) {
          this.#unscoped.push(e);
          continue;
        }
        for (const d of e.i) {
          let list = this.#byDomain.get(d);
          if (list === undefined) this.#byDomain.set(d, (list = []));
          list.push(e);
        }
      }
      for (const [raws, out] of [
        [b.exemptions, exemptions],
        [b.popups, popups],
        [b.urlskips, urlskips],
      ] as const) {
        for (const [line, raw] of raws.entries()) {
          if (++n % STEP === 0) yield;
          const r = parseNetworkFilter(raw, { listId: b.listId, line: line + 1, layer: 'subscription' });
          if (r.rule) out.push(r.rule);
        }
      }
    }
    yield;
    this.#exempt = exemptions.length > 0 ? new FilterEngine(exemptions) : null;
    yield;
    this.#popups = popups.length > 0 ? new FilterEngine(popups) : null;
    yield;
    this.#urlskips = urlskips.length > 0 ? new FilterEngine(urlskips) : null;
    this.#stats = {
      lists: bundles.length,
      low,
      high: this.#high.length,
      entries,
      exemptions: exemptions.length,
      popups: popups.length,
      urlskips: urlskips.length,
    };
  }

  stats(): CosmeticIndexStats {
    return { ...this.#stats };
  }

  /**
   * Whether a page may open `url` in a new tab or window (`$popup` filters).
   * `opener` is the URL of the frame that opened it. Returns the blocking
   * rule, or null when the pop-up is allowed (no rule, or an exception).
   */
  popup(url: string, opener: string): NetworkRule | null {
    if (this.#popups === null) return null;
    const d = this.#popups.match({ url, type: 'popup', initiator: opener });
    return d.action === 'block' ? (d.decidedBy?.rule ?? null) : null;
  }

  /** Where a page load of `url` goes instead (`$urlskip`), with the rule; null for none. */
  urlSkip(url: string, trusted: (listId: string) => boolean): { url: string; rule: NetworkRule } | null {
    if (this.#urlskips === null) return null;
    return this.#urlskips.urlSkip({ url, type: 'document' }, false, trusted);
  }

  exemptions(pageUrl: string): CosmeticExemptions {
    return this.#exempt?.cosmeticExemptions(pageUrl) ?? NONE;
  }

  /** Entries that apply to `hostname`, split into rules and the exceptions cancelling them. */
  #scoped(hostname: string): { rules: CosmeticEntry[]; generic: CosmeticEntry[]; except: Set<string> } {
    const keys = domainKeyList(hostname);
    const rules: CosmeticEntry[] = [];
    const generic: CosmeticEntry[] = [];
    const except = new Set<string>();
    const seen = new Set<CosmeticEntry>();
    const consider = (e: CosmeticEntry, scoped: boolean): void => {
      if (seen.has(e)) return;
      seen.add(e);
      if (!applies(e, keys)) return;
      if (e.e === 1) except.add(`${e.k}\n${e.key}`);
      else (scoped ? rules : generic).push(e);
    };
    for (const k of keys) for (const e of this.#byDomain.get(k) ?? []) consider(e, true);
    for (const e of this.#unscoped) consider(e, false);
    return { rules, generic, except };
  }

  /**
   * Everything for a page except low-generic selectors (see {@link generic}).
   * `hostname` is the frame's own; about:blank frames pass their parent's.
   */
  page(pageUrl: string, hostname: string): PageCosmetics {
    const exemptions = this.exemptions(pageUrl);
    const out: PageCosmetics = {
      exemptions,
      hide: [],
      styles: [],
      procedural: [],
      scriptlets: [],
      generic: false,
    };
    const { rules, generic, except } = this.#scoped(hostname);
    // Scriptlets are not cosmetic hiding: `$elemhide` & co. leave them running.
    if (!except.has('scriptlet\n[]')) {
      const seen = new Set<string>();
      for (const e of rules) {
        if (e.k !== 'scriptlet' || e.s === undefined || seen.has(e.key)) continue;
        seen.add(e.key);
        if (!except.has(`scriptlet\n${e.key}`)) out.scriptlets.push(e.s);
      }
    }
    if (exemptions.elemhide) return out;
    const take = (e: CosmeticEntry): void => {
      // Hide exceptions also cancel style and procedural rules written with the same body.
      if (except.has(`${e.k}\n${e.key}`) || except.has(`hide\n${e.key}`)) return;
      if (e.k === 'hide') out.hide.push(e.key);
      else if (e.k === 'style' && Array.isArray(e.d)) out.styles.push(e.d);
      else if (e.k === 'procedural' && e.d !== undefined && !Array.isArray(e.d)) out.procedural.push(e.d);
    };
    if (!exemptions.specifichide) rules.forEach(take);
    if (!exemptions.generichide) {
      generic.forEach(take);
      for (const s of this.#high) if (!except.has(`hide\n${s}`)) out.hide.push(s);
      out.generic = this.#low.size > 0;
    }
    return out;
  }

  /**
   * HTML filters (Firefox) for a document: removed from its HTML before the
   * page parses it. `$elemhide` and `$specifichide` turn them off, as do
   * matching `#@#^` exceptions.
   */
  html(pageUrl: string, hostname: string): HtmlFilter[] {
    const ex = this.exemptions(pageUrl);
    if (ex.elemhide || ex.specifichide) return [];
    const { rules, except } = this.#scoped(hostname);
    const out: HtmlFilter[] = [];
    const seen = new Set<string>();
    for (const e of rules) {
      if (e.k !== 'html' || e.d === undefined || Array.isArray(e.d) || seen.has(e.key)) continue;
      seen.add(e.key);
      if (!except.has(`html\n${e.key}`)) out.push({ key: e.key, css: e.d.css, tasks: e.d.tasks });
    }
    return out;
  }

  /**
   * Low-generic selectors for the classes and ids a page reported (`.name`,
   * `#name`), minus the page's exceptions. Empty when generic hiding is off.
   */
  scriptletPlan(): ScriptletPlan {
    const plan: ScriptletPlan = { rules: [], exceptions: [] };
    const seen = new Set<CosmeticEntry>();
    const add = (e: CosmeticEntry): void => {
      if (e.k !== 'scriptlet' || seen.has(e)) return;
      seen.add(e);
      if (e.e === 1) plan.exceptions.push({ key: e.key, i: [...e.i], x: [...e.x] });
      else if (e.s !== undefined && e.i.length > 0)
        plan.rules.push({ s: [...e.s], i: [...e.i], x: [...e.x] });
    };
    for (const list of this.#byDomain.values()) for (const e of list) add(e);
    for (const e of this.#unscoped) add(e);
    return plan;
  }

  generic(pageUrl: string, hostname: string, keys: readonly string[]): string[] {
    const ex = this.exemptions(pageUrl);
    if (ex.elemhide || ex.generichide) return [];
    const { except } = this.#scoped(hostname);
    const out: string[] = [];
    for (const k of keys) {
      for (const s of this.#low.get(k) ?? []) if (!except.has(`hide\n${s}`)) out.push(s);
    }
    return out;
  }
}

/**
 * Every scriptlet rule and exception of the merged lists, for registering
 * them ahead of navigation (user scripts). A page applies them with
 * {@link page}'s semantics: a rule runs where its domains match unless an
 * exception with the same call, or `#@#+js()`, matches too.
 */
export interface ScriptletPlan {
  rules: { s: string[]; i: string[]; x: string[] }[];
  /** `key` is the call's JSON (`[]`: every scriptlet). */
  exceptions: { key: string; i: string[]; x: string[] }[];
}

function applies(e: CosmeticEntry, keys: readonly string[]): boolean {
  for (const k of keys) {
    if (e.x.includes(k)) return false;
    if (e.i.includes(k)) return true;
  }
  return e.i.length === 0;
}
