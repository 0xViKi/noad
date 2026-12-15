/**
 * The reference matcher. Firefox and Chromium Full enforce with it directly;
 * on Chromium Standard it powers the rule simulator and explanations, and the
 * DNR compiler is tested against it.
 *
 * Precedence (docs/ARCHITECTURE.md §5.4, tiers 3–8; tiers 0–2 live in core):
 *   user exception > user block > important exception > important block
 *   > exception > block.
 */
import { applyBadfilters } from '@noad/rule-parser';
import { type NetworkRule, type ResourceType, typeBit } from '@noad/shared-types';
import {
  type CompiledDomainList,
  compileDomainList,
  domainKeyList,
  domainListMatches,
  hostnameInSet,
  hostnameSuffixes,
  isThirdParty,
} from './domains.ts';
import { compilePattern, isBadToken, patternTokens, urlTokens } from './pattern.ts';

export const TIERS = [
  'user-exception',
  'user-block',
  'important-exception',
  'important-block',
  'exception',
  'block',
] as const;
export type Tier = (typeof TIERS)[number];

/** Architecture tier numbers, for display. */
export const TIER_NUMBER: Readonly<Record<Tier, number>> = {
  'user-exception': 3,
  'user-block': 4,
  'important-exception': 5,
  'important-block': 6,
  exception: 7,
  block: 8,
};

export function tierOf(rule: NetworkRule): Tier {
  if (rule.origin.layer === 'user') return rule.exception ? 'user-exception' : 'user-block';
  if (rule.important) return rule.exception ? 'important-exception' : 'important-block';
  return rule.exception ? 'exception' : 'block';
}

export interface FilterRequest {
  url: string;
  type: ResourceType;
  /** URL (or origin) of the frame that made the request; absent for top-level navigations. */
  initiator?: string;
  method?: string;
}

export interface Match {
  rule: NetworkRule;
  tier: Tier;
}

export interface Decision {
  action: 'none' | 'allow' | 'block' | 'redirect';
  /** The rule that decided. Absent for `none`. */
  decidedBy?: Match;
  /** Redirect resource name for `redirect`. */
  redirect?: { resource: string; rule: NetworkRule };
  /** Every other matching rule, best tier first: the explanation trace. */
  overridden: Match[];
}

interface Entry {
  rule: NetworkRule;
  tier: Tier;
  re: RegExp | null | undefined; // undefined = not compiled yet
  initiatorDomains?: CompiledDomainList;
  requestDomains?: CompiledDomainList;
  denyallow?: ReadonlySet<string>;
  /** Request serial that last visited this entry; dedupes candidates without allocating. */
  visited: number;
}

/** Everything about one request that matching needs, computed once. */
interface Ctx {
  serial: number;
  url: string;
  lowerUrl: string;
  host: string;
  hostSuffixes: string[];
  contextUrl: string;
  contextHost: string;
  /** Domain keys (suffixes and entity forms) of the context host. */
  contextKeys: string[];
  /** Same for the request host; computed on first use. */
  hostKeys: string[] | undefined;
  tokens: string[];
  typeBit: number;
  thirdParty: boolean;
  method: string | undefined;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function makeEntry(rule: NetworkRule): Entry {
  const e: Entry = { rule, tier: tierOf(rule), re: undefined, visited: 0 };
  if (rule.initiatorDomains) e.initiatorDomains = compileDomainList(rule.initiatorDomains);
  if (rule.requestDomains) e.requestDomains = compileDomainList(rule.requestDomains);
  if (rule.denyallow) e.denyallow = new Set(rule.denyallow);
  return e;
}

function patternMatches(e: Entry, url: string, lowerUrl: string, host: string): boolean {
  const p = e.rule.pattern;
  if (p.kind === 'any') return true;
  if (p.kind === 'hostname') return host === p.hostname || host.endsWith(`.${p.hostname}`);
  if (e.re === undefined) e.re = compilePattern(p, e.rule.matchCase);
  if (e.re === null) return false;
  return e.re.test(p.kind === 'regex' || e.rule.matchCase ? url : lowerUrl);
}

function entryMatches(e: Entry, c: Ctx): boolean {
  const r = e.rule;
  if ((r.types & c.typeBit) === 0) return false;
  if (r.party === 'third' && !c.thirdParty) return false;
  if (r.party === 'first' && c.thirdParty) return false;
  if (r.methods) {
    if (c.method === undefined) {
      if (r.methods.include.length > 0) return false;
    } else if (
      r.methods.exclude.includes(c.method) ||
      (r.methods.include.length > 0 && !r.methods.include.includes(c.method))
    ) {
      return false;
    }
  }
  if (e.initiatorDomains && !domainListMatches(e.initiatorDomains, c.contextKeys)) return false;
  if (e.requestDomains && !domainListMatches(e.requestDomains, (c.hostKeys ??= domainKeyList(c.host))))
    return false;
  if (e.denyallow && hostnameInSet(e.denyallow, c.hostSuffixes)) return false;
  return patternMatches(e, c.url, c.lowerUrl, c.host);
}

function visit(list: readonly Entry[] | undefined, c: Ctx, out: Match[]): void {
  if (list === undefined) return;
  for (let i = 0; i < list.length; i++) {
    const e = list[i] as Entry;
    if (e.visited === c.serial) continue;
    e.visited = c.serial;
    if (entryMatches(e, c)) out.push({ rule: e.rule, tier: e.tier });
  }
}

/**
 * Candidate index: hostname table, token buckets, initiator-domain buckets,
 * and a generic bucket for rules with no usable key.
 */
class RuleIndex {
  private readonly byHost = new Map<string, Entry[]>();
  private readonly byToken = new Map<string, Entry[]>();
  private readonly byContext = new Map<string, Entry[]>();
  private readonly generic: Entry[] = [];
  size = 0;

  constructor(entries: readonly Entry[], tokenFrequency: ReadonlyMap<string, number>) {
    const push = (m: Map<string, Entry[]>, k: string, e: Entry): void => {
      const list = m.get(k);
      if (list) list.push(e);
      else m.set(k, [e]);
    };
    for (const e of entries) {
      this.size++;
      const p = e.rule.pattern;
      if (p.kind === 'hostname') {
        push(this.byHost, p.hostname, e);
        continue;
      }
      let best: string | undefined;
      let bestScore = Infinity;
      for (const t of patternTokens(p)) {
        const score = (tokenFrequency.get(t) ?? 0) + (isBadToken(t) ? 1e6 : 0) - t.length / 100;
        if (score < bestScore) {
          best = t;
          bestScore = score;
        }
      }
      if (best !== undefined) {
        push(this.byToken, best, e);
        continue;
      }
      const ctx = e.rule.initiatorDomains;
      if (ctx && ctx.include.length > 0) {
        for (const d of ctx.include) push(this.byContext, d, e);
        continue;
      }
      this.generic.push(e);
    }
  }

  /** Appends matching entries to `out`. Each entry is tested at most once per request. */
  collect(c: Ctx, out: Match[]): void {
    for (const h of c.hostSuffixes) visit(this.byHost.get(h), c, out);
    for (const t of c.tokens) visit(this.byToken.get(t), c, out);
    for (const k of c.contextKeys) visit(this.byContext.get(k), c, out);
    visit(this.generic, c, out);
  }

  stats(): { hostnames: number; tokens: number; contexts: number; generic: number } {
    return {
      hostnames: this.byHost.size,
      tokens: this.byToken.size,
      contexts: this.byContext.size,
      generic: this.generic.length,
    };
  }
}

const TIER_RANK = new Map<Tier, number>(TIERS.map((t, i) => [t, i]));
const rank = (m: Match): number => TIER_RANK.get(m.tier) ?? TIERS.length;

export interface RemoveParamResult {
  all: boolean;
  names: string[];
  patterns: RegExp[];
  rules: NetworkRule[];
}

export interface CosmeticExemptions {
  elemhide: boolean;
  generichide: boolean;
  specifichide: boolean;
}

export interface EngineStats {
  rules: number;
  cancelledByBadfilter: number;
  plain: ReturnType<RuleIndex['stats']>;
  modifiers: number;
  documentExceptions: number;
  cosmeticExemptions: number;
}

export class FilterEngine {
  private readonly plain: RuleIndex;
  /** redirect-rule, redirect exceptions, removeparam and csp rules. */
  private readonly modifiers: RuleIndex;
  /** `@@...$document`, matched against the page that made a request. */
  private readonly documentIndex: RuleIndex;
  private readonly cosmeticIndex: RuleIndex;
  private readonly cancelled: number;
  private serial = 0;

  constructor(rules: readonly NetworkRule[]) {
    const { kept, cancelled } = applyBadfilters(rules);
    this.cancelled = cancelled;
    const plain: Entry[] = [];
    const modifiers: Entry[] = [];
    const documents: Entry[] = [];
    const cosmetic: Entry[] = [];
    for (const rule of kept) {
      const e = makeEntry(rule);
      if (rule.cosmeticExemption) {
        cosmetic.push(e);
        continue;
      }
      if (rule.document) {
        // Allows the page itself (plain index) and everything it loads (document index).
        plain.push(e);
        documents.push(e);
        continue;
      }
      const isModifier =
        rule.removeparam !== undefined ||
        rule.csp !== undefined ||
        (rule.redirect !== undefined && (rule.exception || rule.redirect.onlyIfBlocked));
      if (isModifier) modifiers.push(e);
      else plain.push(e);
      // A `$redirect=` block rule both blocks and supplies a redirect.
      if (rule.redirect && !rule.exception && !rule.redirect.onlyIfBlocked) modifiers.push(e);
    }
    const freq = new Map<string, number>();
    for (const e of [...plain, ...modifiers]) {
      for (const t of new Set(patternTokens(e.rule.pattern))) freq.set(t, (freq.get(t) ?? 0) + 1);
    }
    this.plain = new RuleIndex(plain, freq);
    this.modifiers = new RuleIndex(modifiers, freq);
    this.documentIndex = new RuleIndex(documents, freq);
    this.cosmeticIndex = new RuleIndex(cosmetic, freq);
  }

  stats(): EngineStats {
    return {
      rules: this.plain.size + this.modifiers.size + this.cosmeticIndex.size,
      cancelledByBadfilter: this.cancelled,
      plain: this.plain.stats(),
      modifiers: this.modifiers.size,
      documentExceptions: this.documentIndex.size,
      cosmeticExemptions: this.cosmeticIndex.size,
    };
  }

  private context(url: string, type: ResourceType, initiator?: string, method?: string): Ctx | null {
    const host = hostOf(url);
    if (host === null || host === '') return null;
    const contextUrl = initiator ?? url;
    const contextHost = (initiator === undefined ? host : hostOf(initiator)) ?? host;
    const lowerUrl = url.toLowerCase();
    return {
      serial: 0,
      url,
      lowerUrl,
      host,
      hostSuffixes: [...hostnameSuffixes(host)],
      contextUrl,
      contextHost,
      contextKeys: domainKeyList(contextHost),
      hostKeys: undefined,
      tokens: urlTokens(lowerUrl),
      typeBit: typeBit(type),
      thirdParty: isThirdParty(host, contextHost),
      method: method?.toLowerCase(),
    };
  }

  private collect(index: RuleIndex, c: Ctx): Match[] {
    // Entries are shared between indexes, so each pass needs a fresh serial.
    c.serial = ++this.serial;
    const out: Match[] = [];
    index.collect(c, out);
    return out;
  }

  /** `$document` exceptions matching the page that made a sub-request. */
  private documentAllows(c: Ctx): Match[] {
    if (c.contextUrl === c.url || this.documentIndex.size === 0) return [];
    const page = this.context(c.contextUrl, 'document');
    return page === null ? [] : this.collect(this.documentIndex, page);
  }

  match(req: FilterRequest): Decision {
    const c = this.context(req.url, req.type, req.initiator, req.method);
    if (c === null) return { action: 'none', overridden: [] };
    const matches = this.collect(this.plain, c);
    matches.push(...this.documentAllows(c));
    if (matches.length === 0) return { action: 'none', overridden: [] };
    if (matches.length > 1) matches.sort((a, b) => rank(a) - rank(b));
    const [decidedBy, ...overridden] = matches as [Match, ...Match[]];
    if (decidedBy.rule.exception) return { action: 'allow', decidedBy, overridden };

    const redirect = this.pickRedirect(c);
    if (redirect) return { action: 'redirect', decidedBy, redirect, overridden };
    return { action: 'block', decidedBy, overridden };
  }

  private pickRedirect(c: Ctx): { resource: string; rule: NetworkRule } | undefined {
    const mods = this.collect(this.modifiers, c).filter((m) => m.rule.redirect !== undefined);
    if (mods.length === 0) return undefined;
    const disabled = new Set<string>();
    for (const m of mods) if (m.rule.exception) disabled.add(m.rule.redirect?.resource ?? '');
    if (disabled.has('')) return undefined;
    const candidates = mods
      .filter((m) => !m.rule.exception && !disabled.has(m.rule.redirect?.resource ?? ''))
      .sort((a, b) => rank(a) - rank(b));
    const best = candidates[0];
    return best?.rule.redirect ? { resource: best.rule.redirect.resource, rule: best.rule } : undefined;
  }

  /** `$removeparam` for an allowed request (used by the webRequest backend). */
  removeParams(req: FilterRequest): RemoveParamResult | null {
    const c = this.context(req.url, req.type, req.initiator, req.method);
    if (c === null) return null;
    const mods = this.collect(this.modifiers, c).filter((m) => m.rule.removeparam !== undefined);
    if (mods.length === 0) return null;
    const exempt = new Set<string>();
    let exemptAll = false;
    for (const m of mods) {
      if (!m.rule.exception) continue;
      const v = m.rule.removeparam;
      if (v === true) exemptAll = true;
      else exempt.add(typeof v === 'string' ? v : `/${v?.regex ?? ''}/`);
    }
    if (exemptAll) return null;
    const result: RemoveParamResult = { all: false, names: [], patterns: [], rules: [] };
    for (const m of mods) {
      const v = m.rule.removeparam;
      if (m.rule.exception || v === undefined) continue;
      if (v === true) result.all = true;
      else if (typeof v === 'string') {
        if (exempt.has(v)) continue;
        result.names.push(v);
      } else {
        if (exempt.has(`/${v.regex}/`)) continue;
        result.patterns.push(new RegExp(v.regex, 'i'));
      }
      result.rules.push(m.rule);
    }
    return result.rules.length > 0 ? result : null;
  }

  /** `$csp` directives to add to a document or frame response. */
  cspDirectives(req: FilterRequest): { directives: string[]; rules: NetworkRule[] } {
    const c = this.context(req.url, req.type, req.initiator, req.method);
    const none = { directives: [], rules: [] };
    if (c === null) return none;
    const mods = this.collect(this.modifiers, c).filter((m) => m.rule.csp !== undefined);
    const exempt = new Set(mods.filter((m) => m.rule.exception).map((m) => m.rule.csp ?? ''));
    if (exempt.has('')) return none;
    const kept = mods.filter((m) => !m.rule.exception && !exempt.has(m.rule.csp ?? ''));
    return { directives: [...new Set(kept.map((m) => m.rule.csp ?? ''))], rules: kept.map((m) => m.rule) };
  }

  /**
   * Which cosmetic filtering is switched off on a page. `$document` exceptions
   * imply `elemhide`. Type and party options are ignored here: the page is
   * matched as a first-party document.
   */
  cosmeticExemptions(pageUrl: string): CosmeticExemptions {
    const out: CosmeticExemptions = { elemhide: false, generichide: false, specifichide: false };
    const c = this.context(pageUrl, 'document');
    if (c === null) return out;
    c.typeBit = -1; // every type bit set
    for (const m of [...this.collect(this.cosmeticIndex, c), ...this.collect(this.documentIndex, c)]) {
      out[m.rule.cosmeticExemption ?? 'elemhide'] = true;
    }
    return out;
  }
}
