/**
 * The reference matcher. Firefox and Chromium Full enforce with it directly;
 * on Chromium Standard it powers the rule simulator and explanations, and the
 * DNR compiler is tested against it.
 *
 * Precedence (docs/ARCHITECTURE.md §5.4, tiers 3–8; tiers 0–2 live in core):
 *   user exception > user block > important exception > important block
 *   > exception > block.
 */
import { networkRuleKey } from '@noad/rule-parser';
import {
  applyUrlSkip,
  type NetworkPattern,
  type NetworkRule,
  RESOURCE_TYPES,
  type ResourceType,
  typeBit,
} from '@noad/shared-types';
import {
  type CompiledDomainList,
  compileDomainList,
  domainKeyList,
  domainListMatches,
  hostnameInSet,
  hostnameSuffixes,
  isThirdParty,
} from './domains.ts';
import { compilePattern, urlTokens } from './pattern.ts';
import {
  ANCHOR_HOSTNAME,
  ANCHOR_SHIFT,
  ANCHOR_START,
  bytesEqual,
  compileSegments,
  COSMETIC_KINDS,
  COSMETIC_SHIFT,
  F_ANCHOR_END,
  F_BADFILTER,
  F_DOCUMENT,
  F_EXCEPTION,
  F_FIRST_PARTY,
  F_HAS_OPTS,
  F_IMPORTANT,
  F_MATCH_CASE,
  F_SIMPLE,
  F_THIRD_PARTY,
  hash31,
  ID_SPACE,
  INDEX_KINDS,
  type IndexKind,
  KIND_ANY,
  KIND_HOSTNAME,
  KIND_REGEX,
  KIND_SHIFT,
  lowerBound,
  MAX_RULES,
  R_FLAGS,
  R_LINE,
  R_OPT_LEN,
  R_OPT_OFF,
  R_PAT_LEN,
  R_PAT_OFF,
  R_RAW_LEN,
  R_RAW_OFF,
  R_TYPES,
  readString,
  type RuleOptions,
  type Segment,
  STRIDE,
} from './segment.ts';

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

/** Everything about one request that matching needs, computed once. */
interface Ctx {
  url: string;
  lowerUrl: string;
  host: string;
  hostSuffixes: string[];
  contextUrl: string;
  /** Domain keys (suffixes and entity forms) of the context host. */
  contextKeys: string[];
  /** Same for the request host. */
  hostKeys: string[];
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

interface HostInfo {
  suffixes: string[];
  keys: string[];
}

/** Options of one rule, with domain lists turned into sets. */
interface CompiledOptions {
  raw: RuleOptions;
  initiatorDomains?: CompiledDomainList;
  requestDomains?: CompiledDomainList;
  denyallow?: ReadonlySet<string>;
}

/** A matcher compiled on first use: a substring test or a RegExp. */
type PatternMatcher = { kind: 'includes' | 'starts' | 'ends' | 'equals'; text: string } | RegExp | null;

/** Small caches with a hard size: cleared wholesale when full (cheap, and bounded). */
class BoundedCache<V> {
  readonly #map = new Map<number, V>();
  readonly limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  get(k: number): V | undefined {
    return this.#map.get(k);
  }
  set(k: number, v: V): void {
    if (this.#map.size >= this.limit) this.#map.clear();
    this.#map.set(k, v);
  }
}

interface GlobalIndex {
  host: Float64Array;
  token: Float64Array;
  context: Float64Array;
  generic: Uint32Array;
  /** `generic`, split by resource-type bit, so a request only visits rules for its type. */
  genericByType: Uint32Array[];
}

const TIER_RANK = new Map<Tier, number>(TIERS.map((t, i) => [t, i]));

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
  /** Rules taking part in matching (badfilter rules and the rules they cancel excluded). */
  rules: number;
  cancelledByBadfilter: number;
  segments: number;
  /** Index sizes of the main (blocking and exception) index. */
  plain: { hostnames: number; tokens: number; contexts: number; generic: number };
  modifiers: number;
  documentExceptions: number;
  cosmeticExemptions: number;
  /** Bytes held in typed arrays (records, rule text, indexes). */
  bytes: number;
}

/**
 * The matcher, over one or more compiled segments (one per list). Rules are
 * decoded from the segments' typed arrays only when they are reported.
 */
export class FilterEngine {
  readonly #segments: readonly Segment[];
  /** Global rule id → segment number. */
  readonly #segOf: Uint8Array | Uint16Array;
  readonly #base: Uint32Array;
  readonly #indexes: Record<IndexKind, GlobalIndex>;
  readonly #visited: Uint32Array;
  readonly #cancelled: number;
  readonly #active: number;
  #serial = 0;
  readonly #matchers = new BoundedCache<PatternMatcher>(32_768);
  readonly #options = new BoundedCache<CompiledOptions>(16_384);

  /** Compiles rules (grouped by list) and assembles an engine. */
  constructor(rules: readonly NetworkRule[]);
  /** Assembles an engine from compiled or deserialised segments. */
  constructor(segments: readonly Segment[], fromSegments: true);
  constructor(input: readonly NetworkRule[] | readonly Segment[], fromSegments?: true) {
    const segments = fromSegments
      ? (input as readonly Segment[])
      : compileSegments(input as readonly NetworkRule[]);
    this.#segments = segments;
    const total = segments.reduce((n, s) => n + s.size, 0);
    if (total >= MAX_RULES) throw new Error(`Too many rules for one engine (${total}).`);
    this.#base = new Uint32Array(segments.length);
    this.#segOf = segments.length < 256 ? new Uint8Array(total) : new Uint16Array(total);
    let base = 0;
    segments.forEach((s, i) => {
      this.#base[i] = base;
      this.#segOf.fill(i, base, base + s.size);
      base += s.size;
    });
    this.#visited = new Uint32Array(total);

    // $badfilter across segments: cancelled ids are left out of every index.
    const cancelled = new Uint8Array(total);
    const keys = new Set<string>();
    for (const s of segments) for (const k of s.badfilterKeys) keys.add(k);
    let cancelledCount = 0;
    let badfilters = 0;
    if (keys.size > 0) {
      const hashes = new Set([...keys].map(hash31));
      for (let id = 0; id < total; id++) {
        const seg = this.#segOf[id] as number;
        const s = segments[seg] as Segment;
        const local = id - (this.#base[seg] as number);
        if ((s.recs[local * STRIDE + R_FLAGS] as number) & F_BADFILTER) continue;
        if (hashes.has(s.keyHash[local] as number) && keys.has(networkRuleKey(this.ruleAt(id)))) {
          cancelled[id] = 1;
          cancelledCount++;
        }
      }
    }
    for (const s of segments)
      for (let i = 0; i < s.size; i++) if ((s.recs[i * STRIDE] as number) & F_BADFILTER) badfilters++;
    this.#cancelled = cancelledCount;
    this.#active = total - cancelledCount - badfilters;

    const merge = (pick: (s: Segment) => Float64Array): Float64Array => {
      let n = 0;
      for (const s of segments) n += pick(s).length;
      const out = new Float64Array(n);
      let o = 0;
      segments.forEach((s, i) => {
        const b = this.#base[i] as number;
        for (const key of pick(s)) {
          const id = (key % ID_SPACE) + b;
          if (cancelled[id]) continue;
          out[o++] = key - (key % ID_SPACE) + id;
        }
      });
      return out.subarray(0, o).sort();
    };
    const mergeGeneric = (pick: (s: Segment) => Uint32Array): Uint32Array => {
      const out: number[] = [];
      segments.forEach((s, i) => {
        for (const local of pick(s)) {
          const id = local + (this.#base[i] as number);
          if (!cancelled[id]) out.push(id);
        }
      });
      return Uint32Array.from(out);
    };
    const byType = (generic: Uint32Array): Uint32Array[] =>
      RESOURCE_TYPES.map((_, bit) =>
        generic.filter((id) => {
          const [s, r] = this.#loc(id);
          return ((s.recs[r + R_TYPES] as number) & (1 << bit)) !== 0;
        }),
      );
    this.#indexes = Object.fromEntries(
      INDEX_KINDS.map((k) => {
        const generic = mergeGeneric((s) => s.indexes[k].generic);
        return [
          k,
          {
            host: merge((s) => s.indexes[k].host),
            token: merge((s) => s.indexes[k].token),
            context: merge((s) => s.indexes[k].context),
            generic,
            genericByType: byType(generic),
          },
        ];
      }),
    ) as Record<IndexKind, GlobalIndex>;
  }

  /** The segments this engine was assembled from (to persist them). */
  segments(): readonly Segment[] {
    return this.#segments;
  }

  stats(): EngineStats {
    const size = (k: IndexKind) => {
      const ix = this.#indexes[k];
      return ix.host.length + ix.token.length + ix.context.length + ix.generic.length;
    };
    const p = this.#indexes.plain;
    let bytes = this.#visited.byteLength + this.#segOf.byteLength;
    for (const ix of Object.values(this.#indexes)) {
      bytes += ix.host.byteLength + ix.token.byteLength + ix.context.byteLength + ix.generic.byteLength;
    }
    for (const s of this.#segments) bytes += s.recs.byteLength + s.keyHash.byteLength + s.bytes.byteLength;
    return {
      rules: this.#active,
      cancelledByBadfilter: this.#cancelled,
      segments: this.#segments.length,
      plain: {
        hostnames: p.host.length,
        tokens: p.token.length,
        contexts: p.context.length,
        generic: p.generic.length,
      },
      modifiers: size('modifiers'),
      documentExceptions: size('documents'),
      cosmeticExemptions: size('cosmetic'),
      bytes,
    };
  }

  // --- rule access ------------------------------------------------------------

  #loc(id: number): [Segment, number] {
    const seg = this.#segOf[id] as number;
    return [this.#segments[seg] as Segment, (id - (this.#base[seg] as number)) * STRIDE];
  }

  #tier(id: number): Tier {
    const [s, r] = this.#loc(id);
    const f = s.recs[r + R_FLAGS] as number;
    if (s.layer === 'user') return f & F_EXCEPTION ? 'user-exception' : 'user-block';
    if (f & F_IMPORTANT) return f & F_EXCEPTION ? 'important-exception' : 'important-block';
    return f & F_EXCEPTION ? 'exception' : 'block';
  }

  #rawOptions(s: Segment, r: number): RuleOptions {
    return JSON.parse(
      readString(s.bytes, s.recs[r + R_OPT_OFF] as number, s.recs[r + R_OPT_LEN] as number),
    ) as RuleOptions;
  }

  #compiledOptions(id: number): CompiledOptions {
    let o = this.#options.get(id);
    if (o === undefined) {
      const [s, r] = this.#loc(id);
      const raw = this.#rawOptions(s, r);
      o = { raw };
      if (raw.initiatorDomains) o.initiatorDomains = compileDomainList(raw.initiatorDomains);
      if (raw.requestDomains) o.requestDomains = compileDomainList(raw.requestDomains);
      if (raw.denyallow) o.denyallow = new Set(raw.denyallow);
      this.#options.set(id, o);
    }
    return o;
  }

  /** Options of a rule that has them (undefined otherwise). */
  #opts(id: number): RuleOptions | undefined {
    const [s, r] = this.#loc(id);
    return (s.recs[r + R_FLAGS] as number) & F_HAS_OPTS ? this.#compiledOptions(id).raw : undefined;
  }

  /** Decodes a rule into the IR. Used for reporting only, never on the hot path. */
  ruleAt(id: number): NetworkRule {
    const [s, r] = this.#loc(id);
    const rec = s.recs;
    const f = rec[r + R_FLAGS] as number;
    const pat = readString(s.bytes, rec[r + R_PAT_OFF] as number, rec[r + R_PAT_LEN] as number);
    const kind = (f >> KIND_SHIFT) & 3;
    const anchor = (f >> ANCHOR_SHIFT) & 3;
    const pattern: NetworkPattern =
      kind === KIND_ANY
        ? { kind: 'any' }
        : kind === KIND_HOSTNAME
          ? { kind: 'hostname', hostname: pat }
          : kind === KIND_REGEX
            ? { kind: 'regex', source: pat }
            : {
                kind: 'wildcard',
                value: pat,
                anchor: anchor === ANCHOR_START ? 'start' : anchor === ANCHOR_HOSTNAME ? 'hostname' : 'none',
                anchorEnd: (f & F_ANCHOR_END) !== 0,
              };
    const rule: NetworkRule = {
      origin: { listId: s.listId, line: rec[r + R_LINE] as number, layer: s.layer },
      raw: readString(s.bytes, rec[r + R_RAW_OFF] as number, rec[r + R_RAW_LEN] as number),
      exception: (f & F_EXCEPTION) !== 0,
      important: (f & F_IMPORTANT) !== 0,
      pattern,
      matchCase: (f & F_MATCH_CASE) !== 0,
      party: f & F_FIRST_PARTY ? 'first' : f & F_THIRD_PARTY ? 'third' : 'any',
      types: rec[r + R_TYPES] as number,
      badfilter: (f & F_BADFILTER) !== 0,
    };
    if (f & F_DOCUMENT) rule.document = true;
    const cosmetic = COSMETIC_KINDS[(f >> COSMETIC_SHIFT) & 3];
    if (cosmetic) rule.cosmeticExemption = cosmetic;
    if (f & F_HAS_OPTS) Object.assign(rule, this.#rawOptions(s, r));
    return rule;
  }

  #match(id: number): Match {
    return { rule: this.ruleAt(id), tier: this.#tier(id) };
  }

  // --- matching ---------------------------------------------------------------

  #matcher(id: number, s: Segment, r: number, f: number): PatternMatcher {
    let m = this.#matchers.get(id);
    if (m === undefined) {
      const text = readString(s.bytes, s.recs[r + R_PAT_OFF] as number, s.recs[r + R_PAT_LEN] as number);
      if (f & F_SIMPLE) {
        const start = ((f >> ANCHOR_SHIFT) & 3) === ANCHOR_START;
        const end = (f & F_ANCHOR_END) !== 0;
        m = { kind: start ? (end ? 'equals' : 'starts') : end ? 'ends' : 'includes', text };
      } else {
        const kind = (f >> KIND_SHIFT) & 3;
        const anchor = (f >> ANCHOR_SHIFT) & 3;
        const pattern: NetworkPattern =
          kind === KIND_REGEX
            ? { kind: 'regex', source: text }
            : {
                kind: 'wildcard',
                value: text,
                anchor: anchor === ANCHOR_START ? 'start' : anchor === ANCHOR_HOSTNAME ? 'hostname' : 'none',
                anchorEnd: (f & F_ANCHOR_END) !== 0,
              };
        m = compilePattern(pattern, (f & F_MATCH_CASE) !== 0);
      }
      this.#matchers.set(id, m);
    }
    return m;
  }

  #patternMatches(id: number, s: Segment, r: number, f: number, c: Ctx): boolean {
    const kind = (f >> KIND_SHIFT) & 3;
    if (kind === KIND_ANY) return true;
    if (kind === KIND_HOSTNAME) {
      const off = s.recs[r + R_PAT_OFF] as number;
      const len = s.recs[r + R_PAT_LEN] as number;
      for (const h of c.hostSuffixes) if (bytesEqual(s.bytes, off, len, h)) return true;
      return false;
    }
    const m = this.#matcher(id, s, r, f);
    if (m === null) return false;
    const target = kind === KIND_REGEX || f & F_MATCH_CASE ? c.url : c.lowerUrl;
    if (m instanceof RegExp) return m.test(target);
    switch (m.kind) {
      case 'includes':
        return target.includes(m.text);
      case 'starts':
        return target.startsWith(m.text);
      case 'ends':
        return target.endsWith(m.text);
      default:
        return target === m.text;
    }
  }

  #entryMatches(id: number, c: Ctx): boolean {
    const [s, r] = this.#loc(id);
    const f = s.recs[r + R_FLAGS] as number;
    if (((s.recs[r + R_TYPES] as number) & c.typeBit) === 0) return false;
    if (f & F_THIRD_PARTY && !c.thirdParty) return false;
    if (f & F_FIRST_PARTY && c.thirdParty) return false;
    if (f & F_HAS_OPTS) {
      const o = this.#compiledOptions(id);
      const methods = o.raw.methods;
      if (methods) {
        if (c.method === undefined) {
          if (methods.include.length > 0) return false;
        } else if (
          methods.exclude.includes(c.method) ||
          (methods.include.length > 0 && !methods.include.includes(c.method))
        ) {
          return false;
        }
      }
      if (o.initiatorDomains && !domainListMatches(o.initiatorDomains, c.contextKeys)) return false;
      if (o.requestDomains && !domainListMatches(o.requestDomains, c.hostKeys)) {
        return false;
      }
      if (o.denyallow && hostnameInSet(o.denyallow, c.hostSuffixes)) return false;
    }
    return this.#patternMatches(id, s, r, f, c);
  }

  #visitRange(keys: Float64Array, key: string, serial: number, c: Ctx, out: number[]): void {
    const h = hash31(key) * ID_SPACE;
    const end = h + ID_SPACE;
    for (let i = lowerBound(keys, h); i < keys.length; i++) {
      const k = keys[i] as number;
      if (k >= end) break;
      this.#visit(k - h, serial, c, out);
    }
  }

  /** Segments the current call leaves out (a site's lower mode), or null. */
  #skip: Uint8Array | null = null;

  /** Runs `fn` with the rules of `lists` left out. */
  #without<T>(lists: ReadonlySet<string> | undefined, fn: () => T): T {
    if (lists === undefined || lists.size === 0) return fn();
    const skip = new Uint8Array(this.#segments.length);
    let any = false;
    this.#segments.forEach((s, i) => {
      if (lists.has(s.listId)) {
        skip[i] = 1;
        any = true;
      }
    });
    if (!any) return fn();
    const prev = this.#skip;
    this.#skip = skip;
    try {
      return fn();
    } finally {
      this.#skip = prev;
    }
  }

  #visit(id: number, serial: number, c: Ctx, out: number[]): void {
    if (this.#visited[id] === serial) return;
    this.#visited[id] = serial;
    if (this.#skip !== null && this.#skip[this.#segOf[id] as number] === 1) return;
    if (this.#entryMatches(id, c)) out.push(id);
  }

  /** Ids of matching rules in one index; each rule is tested at most once. */
  #collect(kind: IndexKind, c: Ctx): number[] {
    if (++this.#serial === 0xffffffff) {
      this.#visited.fill(0);
      this.#serial = 1;
    }
    const serial = this.#serial;
    const ix = this.#indexes[kind];
    const out: number[] = [];
    if (ix.host.length > 0) for (const h of c.hostSuffixes) this.#visitRange(ix.host, h, serial, c, out);
    if (ix.token.length > 0) for (const t of c.tokens) this.#visitRange(ix.token, t, serial, c, out);
    if (ix.context.length > 0) for (const k of c.contextKeys) this.#visitRange(ix.context, k, serial, c, out);
    const typed = c.typeBit > 0 ? ix.genericByType[31 - Math.clz32(c.typeBit)] : undefined;
    for (const id of typed ?? ix.generic) this.#visit(id, serial, c, out);
    return out;
  }

  #rank(id: number): number {
    return TIER_RANK.get(this.#tier(id)) ?? TIERS.length;
  }

  #sortByTier(ids: number[]): number[] {
    if (ids.length > 1) {
      const ranks = new Map(ids.map((id) => [id, this.#rank(id)]));
      ids.sort((a, b) => (ranks.get(a) ?? 0) - (ranks.get(b) ?? 0));
    }
    return ids;
  }

  #isException(id: number): boolean {
    const [s, r] = this.#loc(id);
    return ((s.recs[r + R_FLAGS] as number) & F_EXCEPTION) !== 0;
  }

  /** Per-hostname derived data; pages make many requests to few hosts. */
  readonly #hosts = new Map<string, HostInfo>();

  #host(host: string): HostInfo {
    let h = this.#hosts.get(host);
    if (h === undefined) {
      h = { suffixes: [...hostnameSuffixes(host)], keys: domainKeyList(host) };
      if (this.#hosts.size >= 4096) this.#hosts.clear();
      this.#hosts.set(host, h);
    }
    return h;
  }

  #context(url: string, type: ResourceType, initiator?: string, method?: string): Ctx | null {
    const host = hostOf(url);
    if (host === null || host === '') return null;
    const contextUrl = initiator ?? url;
    const contextHost = (initiator === undefined ? host : hostOf(initiator)) ?? host;
    const lowerUrl = url.toLowerCase();
    const h = this.#host(host);
    return {
      url,
      lowerUrl,
      host,
      hostSuffixes: h.suffixes,
      contextUrl,
      contextKeys: contextHost === host ? h.keys : this.#host(contextHost).keys,
      hostKeys: h.keys,
      tokens: urlTokens(lowerUrl),
      typeBit: typeBit(type),
      thirdParty: isThirdParty(host, contextHost),
      method: method?.toLowerCase(),
    };
  }

  /** Contexts of recent pages (for `$document`), keyed by page URL. */
  readonly #pages = new Map<string, Ctx | null>();

  /** `$document` exceptions matching the page that made a sub-request. */
  #documentAllows(c: Ctx): number[] {
    if (c.contextUrl === c.url) return [];
    const ix = this.#indexes.documents;
    if (ix.host.length + ix.token.length + ix.context.length + ix.generic.length === 0) return [];
    let page = this.#pages.get(c.contextUrl);
    if (page === undefined) {
      page = this.#context(c.contextUrl, 'document');
      if (this.#pages.size >= 256) this.#pages.clear();
      this.#pages.set(c.contextUrl, page);
    }
    return page === null ? [] : this.#collect('documents', page);
  }

  /** The decision for a request. `skipLists`: lists whose rules do not count (a site's own mode). */
  match(req: FilterRequest, skipLists?: ReadonlySet<string>): Decision {
    return this.#without(skipLists, () => this.#matchAll(req));
  }

  #matchAll(req: FilterRequest): Decision {
    const c = this.#context(req.url, req.type, req.initiator, req.method);
    if (c === null) return { action: 'none', overridden: [] };
    const ids = this.#collect('plain', c);
    ids.push(...this.#documentAllows(c));
    if (ids.length === 0) return { action: 'none', overridden: [] };
    const [first, ...rest] = this.#sortByTier(ids) as [number, ...number[]];
    const decidedBy = this.#match(first);
    const overridden = rest.map((id) => this.#match(id));
    if (this.#isException(first)) return { action: 'allow', decidedBy, overridden };
    const redirect = this.#pickRedirect(c);
    if (redirect) return { action: 'redirect', decidedBy, redirect, overridden };
    return { action: 'block', decidedBy, overridden };
  }

  #pickRedirect(c: Ctx): { resource: string; rule: NetworkRule } | undefined {
    const mods = this.#collect('modifiers', c).filter((id) => this.#opts(id)?.redirect !== undefined);
    if (mods.length === 0) return undefined;
    const disabled = new Set<string>();
    for (const id of mods) if (this.#isException(id)) disabled.add(this.#opts(id)?.redirect?.resource ?? '');
    if (disabled.has('')) return undefined;
    const candidates = this.#sortByTier(
      mods.filter((id) => !this.#isException(id) && !disabled.has(this.#opts(id)?.redirect?.resource ?? '')),
    );
    const best = candidates[0];
    if (best === undefined) return undefined;
    const rule = this.ruleAt(best);
    return rule.redirect ? { resource: rule.redirect.resource, rule } : undefined;
  }

  /**
   * `$urlskip` for a top-level page: the address to go to instead, and the
   * rule. `blocked`: another rule blocks the page. `trusted`: lists whose
   * `$urlskip` rules count (uBO's own lists and NoAd's, as uBO trusts only its own).
   */
  urlSkip(
    req: FilterRequest,
    blocked: boolean,
    trusted: (listId: string) => boolean,
    skipLists?: ReadonlySet<string>,
  ): { url: string; rule: NetworkRule } | null {
    return this.#without(skipLists, () => {
      const c = this.#context(req.url, req.type, req.initiator, req.method);
      if (c === null) return null;
      const mods = this.#collect('modifiers', c).filter((id) => this.#opts(id)?.urlskip !== undefined);
      if (mods.length === 0) return null;
      if (mods.some((id) => this.#isException(id))) return null;
      for (const id of this.#sortByTier(mods)) {
        const rule = this.ruleAt(id);
        if (!trusted(rule.origin.listId) || rule.urlskip === undefined) continue;
        const url = applyUrlSkip(req.url, rule.urlskip, blocked);
        if (url !== null && url !== req.url) return { url, rule };
      }
      return null;
    });
  }

  /** `$removeparam` for an allowed request (used by the webRequest backend). */
  removeParams(req: FilterRequest, skipLists?: ReadonlySet<string>): RemoveParamResult | null {
    return this.#without(skipLists, () => this.#removeParams(req));
  }

  #removeParams(req: FilterRequest): RemoveParamResult | null {
    const c = this.#context(req.url, req.type, req.initiator, req.method);
    if (c === null) return null;
    const mods = this.#collect('modifiers', c).filter((id) => this.#opts(id)?.removeparam !== undefined);
    if (mods.length === 0) return null;
    const exempt = new Set<string>();
    let exemptAll = false;
    for (const id of mods) {
      if (!this.#isException(id)) continue;
      const v = this.#opts(id)?.removeparam;
      if (v === true) exemptAll = true;
      else exempt.add(typeof v === 'string' ? v : `/${v?.regex ?? ''}/`);
    }
    if (exemptAll) return null;
    const result: RemoveParamResult = { all: false, names: [], patterns: [], rules: [] };
    for (const id of mods) {
      const v = this.#opts(id)?.removeparam;
      if (this.#isException(id) || v === undefined) continue;
      if (v === true) result.all = true;
      else if (typeof v === 'string') {
        if (exempt.has(v)) continue;
        result.names.push(v);
      } else {
        if (exempt.has(`/${v.regex}/`)) continue;
        result.patterns.push(new RegExp(v.regex, 'i'));
      }
      result.rules.push(this.ruleAt(id));
    }
    return result.rules.length > 0 ? result : null;
  }

  /** `$csp` directives to add to a document or frame response. */
  cspDirectives(
    req: FilterRequest,
    skipLists?: ReadonlySet<string>,
  ): { directives: string[]; rules: NetworkRule[] } {
    return this.#without(skipLists, () => this.#cspDirectives(req));
  }

  #cspDirectives(req: FilterRequest): { directives: string[]; rules: NetworkRule[] } {
    const c = this.#context(req.url, req.type, req.initiator, req.method);
    const none = { directives: [], rules: [] };
    if (c === null) return none;
    const mods = this.#collect('modifiers', c).filter((id) => this.#opts(id)?.csp !== undefined);
    const exempt = new Set(mods.filter((id) => this.#isException(id)).map((id) => this.#opts(id)?.csp ?? ''));
    if (exempt.has('')) return none;
    const kept = mods.filter((id) => !this.#isException(id) && !exempt.has(this.#opts(id)?.csp ?? ''));
    return {
      directives: [...new Set(kept.map((id) => this.#opts(id)?.csp ?? ''))],
      rules: kept.map((id) => this.ruleAt(id)),
    };
  }

  /**
   * Which cosmetic filtering is switched off on a page. `$document` exceptions
   * imply `elemhide`. Type and party options are ignored here: the page is
   * matched as a first-party document.
   */
  cosmeticExemptions(pageUrl: string): CosmeticExemptions {
    const out: CosmeticExemptions = { elemhide: false, generichide: false, specifichide: false };
    const c = this.#context(pageUrl, 'document');
    if (c === null) return out;
    c.typeBit = -1; // every type bit set
    for (const id of [...this.#collect('cosmetic', c), ...this.#collect('documents', c)]) {
      const [s, r] = this.#loc(id);
      const kind = COSMETIC_KINDS[((s.recs[r + R_FLAGS] as number) >> COSMETIC_SHIFT) & 3];
      out[kind ?? 'elemhide'] = true;
    }
    return out;
  }
}
