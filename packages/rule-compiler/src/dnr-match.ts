/**
 * A model of Chromium's declarativeNetRequest matching, for the rule
 * simulator and the CLI (Chromium Standard decisions without a browser).
 *
 * It follows the documented semantics: `urlFilter` syntax (`*`, `|`, `||`,
 * `^`), `regexFilter`, domain, resource-type, method and party conditions,
 * then the highest priority wins, with ties broken by action
 * (allow and allowAllRequests > block > upgradeScheme > redirect >
 * modifyHeaders). `allowAllRequests` on the request's frame (the `frameUrl`
 * given) allows the request at that rule's priority.
 *
 * A browser test checks the model against `declarativeNetRequest.testMatchOutcome`.
 * Not modelled: tab ids (session rules for one tab), `responseHeaders`
 * conditions, and Chromium's regex engine (RE2; JavaScript RegExp is used).
 */
import { registrableDomain } from '@noad/filter-engine';
import type { DnrAction, DnrResourceType, DnrRule } from './dnr-types.ts';

export interface DnrRequest {
  url: string;
  type: DnrResourceType;
  /** Origin or URL of the frame that made the request; absent for typed navigations. */
  initiator?: string | undefined;
  method?: string | undefined;
  /** URL of the top-level page (for `topDomains`); defaults to the initiator, or the URL for main_frame. */
  topUrl?: string | undefined;
  /** URL of the frame the request belongs to (for `allowAllRequests`); defaults to the initiator. */
  frameUrl?: string | undefined;
}

/** A rule with the ruleset it came from (`_dynamic`, `_session` or a static ruleset id). */
export type SourcedDnrRule = DnrRule & { rulesetId?: string };

export interface DnrOutcome {
  /** The action applied (`none` when no rule matched). */
  action: DnrAction['type'] | 'none';
  /** The deciding rule. For `allowAllRequests` on the frame, that rule. */
  rule: SourcedDnrRule | null;
  /** Every matching rule, best first. */
  matched: SourcedDnrRule[];
}

const ACTION_RANK: Record<DnrAction['type'], number> = {
  allow: 0,
  allowAllRequests: 0,
  block: 1,
  redirect: 3,
  modifyHeaders: 4,
};

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const h = new URL(url).hostname;
    return h === '' ? null : h.replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

const escapeRe = (s: string) => s.replace(/[.+?${}()[\]\\/|]/g, '\\$&');

const urlFilterCache = new Map<string, RegExp>();

/** Chromium's urlFilter syntax as a RegExp. */
export function urlFilterRegExp(filter: string, caseSensitive: boolean): RegExp {
  const key = `${caseSensitive ? 1 : 0}${filter}`;
  let re = urlFilterCache.get(key);
  if (re) return re;
  let f = filter;
  let prefix = '';
  let suffix = '';
  if (f.startsWith('||')) {
    // The start of the host, or of one of its labels.
    prefix = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^/?#@]*@)?(?:[^/?#:]*\\.)?';
    f = f.slice(2);
  } else if (f.startsWith('|')) {
    prefix = '^';
    f = f.slice(1);
  }
  if (f.endsWith('|')) {
    suffix = '$';
    f = f.slice(0, -1);
  }
  let body = '';
  for (const ch of f) {
    if (ch === '*') body += '.*';
    else if (ch === '^') body += '(?:[^a-zA-Z0-9_\\-.%]|$)';
    else body += escapeRe(ch);
  }
  re = new RegExp(prefix + body + suffix, caseSensitive ? '' : 'i');
  if (urlFilterCache.size > 50_000) urlFilterCache.clear();
  urlFilterCache.set(key, re);
  return re;
}

const regexCache = new Map<string, RegExp | null>();
function regexOf(source: string, caseSensitive: boolean): RegExp | null {
  const key = `${caseSensitive ? 1 : 0}${source}`;
  if (regexCache.has(key)) return regexCache.get(key)!;
  let re: RegExp | null;
  try {
    re = new RegExp(source, caseSensitive ? '' : 'i');
  } catch {
    re = null;
  }
  if (regexCache.size > 20_000) regexCache.clear();
  regexCache.set(key, re);
  return re;
}

function methodOf(req: DnrRequest): string {
  const m = (req.method ?? 'get').toLowerCase();
  return ['connect', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put'].includes(m) ? m : 'other';
}

function better(a: SourcedDnrRule, b: SourcedDnrRule): number {
  return (
    b.priority - a.priority ||
    ACTION_RANK[a.action.type] - ACTION_RANK[b.action.type] ||
    // Chromium does not specify ties; a fixed order keeps answers stable.
    (a.rulesetId ?? '').localeCompare(b.rulesetId ?? '') ||
    a.id - b.id
  );
}

/** Per-request facts, computed once. */
interface Ctx {
  url: string;
  type: DnrResourceType;
  method: string;
  host: string;
  /** The host and each parent domain (`a.b.c`, `b.c`, `c`). */
  hostSuffixes: string[];
  initiatorSuffixes: string[] | null;
  topSuffixes: string[] | null;
  thirdParty: boolean;
}

function suffixes(host: string | null): string[] | null {
  if (host === null) return null;
  const out = [host];
  for (let i = host.indexOf('.'); i !== -1; i = host.indexOf('.', i + 1)) out.push(host.slice(i + 1));
  return out;
}

function context(req: DnrRequest): Ctx | null {
  const host = hostOf(req.url);
  if (host === null) return null;
  const initiatorHost = hostOf(req.initiator);
  const top = hostOf(req.topUrl ?? (req.type === 'main_frame' ? req.url : req.initiator));
  return {
    url: req.url,
    type: req.type,
    method: methodOf(req),
    host,
    hostSuffixes: suffixes(host)!,
    initiatorSuffixes: suffixes(initiatorHost),
    topSuffixes: suffixes(top),
    // Chromium compares with an opaque origin when there is no initiator (a typed address, a
    // bookmark): such a request is third-party, so `$third-party` rules match it.
    thirdParty: initiatorHost === null || registrableDomain(host) !== registrableDomain(initiatorHost),
  };
}

/** A rule's condition in a form that is fast to test (domain lists as sets). */
interface Prepared {
  rule: SourcedDnrRule;
  types: Set<string> | null;
  excludedTypes: Set<string> | null;
  methods: Set<string> | null;
  excludedMethods: Set<string> | null;
  requestDomains: Set<string> | null;
  excludedRequestDomains: Set<string> | null;
  initiatorDomains: Set<string> | null;
  excludedInitiatorDomains: Set<string> | null;
  topDomains: Set<string> | null;
  excludedTopDomains: Set<string> | null;
  url: RegExp | null;
  /** False when the rule can never match (bad regex, tab ids). */
  possible: boolean;
}

const setOf = (xs: readonly string[] | undefined): Set<string> | null => (xs ? new Set(xs) : null);
const anyIn = (keys: readonly string[], set: Set<string>) => keys.some((k) => set.has(k));

function prepare(rule: SourcedDnrRule): Prepared {
  const c = rule.condition;
  const caseSensitive = c.isUrlFilterCaseSensitive === true;
  let url: RegExp | null = null;
  let possible = c.tabIds === undefined; // session rules for one tab: not modelled
  if (c.urlFilter !== undefined) url = urlFilterRegExp(c.urlFilter, caseSensitive);
  else if (c.regexFilter !== undefined) {
    url = regexOf(c.regexFilter, caseSensitive);
    if (url === null) possible = false;
  }
  return {
    rule,
    types: setOf(c.resourceTypes),
    excludedTypes: setOf(c.excludedResourceTypes),
    methods: setOf(c.requestMethods),
    excludedMethods: setOf(c.excludedRequestMethods),
    requestDomains: setOf(c.requestDomains),
    excludedRequestDomains: setOf(c.excludedRequestDomains),
    initiatorDomains: setOf(c.initiatorDomains),
    excludedInitiatorDomains: setOf(c.excludedInitiatorDomains),
    topDomains: setOf(c.topDomains),
    excludedTopDomains: setOf(c.excludedTopDomains),
    url,
    possible,
  };
}

function matches(p: Prepared, x: Ctx): boolean {
  if (!p.possible) return false;
  if (p.types) {
    if (!p.types.has(x.type)) return false;
  } else if (p.excludedTypes) {
    if (p.excludedTypes.has(x.type)) return false;
  } else if (x.type === 'main_frame') {
    // Without resource types, every type except main_frame.
    return false;
  }
  if (p.methods && !p.methods.has(x.method)) return false;
  if (p.excludedMethods?.has(x.method)) return false;
  if (p.requestDomains && !anyIn(x.hostSuffixes, p.requestDomains)) return false;
  if (p.excludedRequestDomains && anyIn(x.hostSuffixes, p.excludedRequestDomains)) return false;
  if (p.initiatorDomains && (x.initiatorSuffixes === null || !anyIn(x.initiatorSuffixes, p.initiatorDomains)))
    return false;
  if (
    x.initiatorSuffixes !== null &&
    p.excludedInitiatorDomains &&
    anyIn(x.initiatorSuffixes, p.excludedInitiatorDomains)
  )
    return false;
  const dt = p.rule.condition.domainType;
  if (dt && (dt === 'thirdParty') !== x.thirdParty) return false;
  if (p.topDomains && (x.topSuffixes === null || !anyIn(x.topSuffixes, p.topDomains))) return false;
  if (x.topSuffixes !== null && p.excludedTopDomains && anyIn(x.topSuffixes, p.excludedTopDomains))
    return false;
  if (p.url && !p.url.test(x.url)) return false;
  return true;
}

/** The host a `||host^…` filter names exactly, if any (for the index). */
function anchoredHost(filter: string | undefined): string | null {
  if (filter === undefined || !filter.startsWith('||')) return null;
  const m = /^\|\|([a-z0-9.-]+)(?:[\^/]|\|?$)/i.exec(filter);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Rules prepared and indexed by request domain, so a request looks at a few
 * hundred candidates instead of every rule.
 */
export class DnrMatcher {
  readonly #byHost = new Map<string, Prepared[]>();
  readonly #generic: Prepared[] = [];
  readonly #allowAll: Prepared[] = [];

  constructor(rules: readonly SourcedDnrRule[]) {
    for (const rule of rules) {
      const p = prepare(rule);
      if (!p.possible) continue;
      if (rule.action.type === 'allowAllRequests') {
        this.#allowAll.push(p);
        continue;
      }
      const keys =
        rule.condition.requestDomains ??
        (() => {
          const h = anchoredHost(rule.condition.urlFilter);
          return h === null ? null : [h];
        })();
      if (keys === null) this.#generic.push(p);
      else
        for (const k of keys) {
          const list = this.#byHost.get(k);
          if (list) list.push(p);
          else this.#byHost.set(k, [p]);
        }
    }
  }

  match(req: DnrRequest): DnrOutcome {
    const x = context(req);
    if (x === null) return { action: 'none', rule: null, matched: [] };
    const seen = new Set<Prepared>();
    const matched: SourcedDnrRule[] = [];
    const test = (p: Prepared, c: Ctx) => {
      if (seen.has(p)) return;
      seen.add(p);
      if (matches(p, c)) matched.push(p.rule);
    };
    for (const s of x.hostSuffixes) for (const p of this.#byHost.get(s) ?? []) test(p, x);
    for (const p of this.#generic) test(p, x);
    // allowAllRequests: rules matching the request's frame (or the frame being loaded) allow it.
    const frameUrl =
      req.type === 'main_frame' || req.type === 'sub_frame' ? req.url : (req.frameUrl ?? req.initiator);
    if (frameUrl !== undefined && this.#allowAll.length > 0) {
      const fx = context({
        ...req,
        url: frameUrl,
        type: req.type === 'sub_frame' ? 'sub_frame' : 'main_frame',
      });
      if (fx) for (const p of this.#allowAll) test(p, fx);
    }
    return rankDnr(matched);
  }
}

/** Does one rule's condition match the request? */
export function dnrConditionMatches(rule: DnrRule, req: DnrRequest): boolean {
  const x = context(req);
  return x !== null && matches(prepare(rule), x);
}

const matchers = new WeakMap<readonly SourcedDnrRule[], DnrMatcher>();

/** Chromium's decision for one request (the matcher is kept per rules array). */
export function matchDnr(rules: readonly SourcedDnrRule[], req: DnrRequest): DnrOutcome {
  let m = matchers.get(rules);
  if (!m) {
    m = new DnrMatcher(rules);
    matchers.set(rules, m);
  }
  return m.match(req);
}

/**
 * The deciding rule among rules known to match (for example the ones
 * `testMatchOutcome` reports): highest priority, then the action order.
 */
export function rankDnr(matched: readonly SourcedDnrRule[]): DnrOutcome {
  const sorted = [...matched].sort(better);
  const decisive = sorted.find((r) => r.action.type !== 'modifyHeaders') ?? sorted[0] ?? null;
  return { action: decisive?.action.type ?? 'none', rule: decisive, matched: sorted };
}
