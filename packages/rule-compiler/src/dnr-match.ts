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

/** `host` is `domain` or a subdomain of it. */
function under(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const escapeRe = (s: string) => s.replace(/[.+?${}()[\]\\/]/g, '\\$&');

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

/** Does one rule's condition match the request? */
export function dnrConditionMatches(rule: DnrRule, req: DnrRequest): boolean {
  const c = rule.condition;
  const host = hostOf(req.url);
  if (host === null) return false;
  const types = c.resourceTypes;
  if (types) {
    if (!types.includes(req.type)) return false;
  } else if (c.excludedResourceTypes) {
    if ((c.excludedResourceTypes as string[]).includes(req.type)) return false;
  } else if (req.type === 'main_frame') {
    // Without resource types, every type except main_frame.
    return false;
  }
  if (c.requestMethods && !(c.requestMethods as string[]).includes(methodOf(req))) return false;
  if (c.excludedRequestMethods && (c.excludedRequestMethods as string[]).includes(methodOf(req)))
    return false;
  if (c.requestDomains && !c.requestDomains.some((d) => under(host, d))) return false;
  if (c.excludedRequestDomains?.some((d) => under(host, d))) return false;
  const initiatorHost = hostOf(req.initiator);
  if (
    c.initiatorDomains &&
    (initiatorHost === null || !c.initiatorDomains.some((d) => under(initiatorHost, d)))
  )
    return false;
  if (initiatorHost !== null && c.excludedInitiatorDomains?.some((d) => under(initiatorHost, d)))
    return false;
  if (c.domainType) {
    const third = initiatorHost !== null && registrableDomain(host) !== registrableDomain(initiatorHost);
    if ((c.domainType === 'thirdParty') !== third) return false;
  }
  if (c.topDomains || c.excludedTopDomains) {
    const top = hostOf(req.topUrl ?? (req.type === 'main_frame' ? req.url : req.initiator));
    if (c.topDomains && (top === null || !c.topDomains.some((d) => under(top, d)))) return false;
    if (top !== null && c.excludedTopDomains?.some((d) => under(top, d))) return false;
  }
  if (c.tabIds) return false; // session rules for one tab: not modelled
  const caseSensitive = c.isUrlFilterCaseSensitive === true;
  if (c.urlFilter !== undefined && !urlFilterRegExp(c.urlFilter, caseSensitive).test(req.url)) return false;
  if (c.regexFilter !== undefined) {
    const re = regexOf(c.regexFilter, caseSensitive);
    if (re === null || !re.test(req.url)) return false;
  }
  return true;
}

function better(a: SourcedDnrRule, b: SourcedDnrRule): number {
  return b.priority - a.priority || ACTION_RANK[a.action.type] - ACTION_RANK[b.action.type];
}

/** The outcome Chromium would give `req` under `rules`. */
export function matchDnr(rules: readonly SourcedDnrRule[], req: DnrRequest): DnrOutcome {
  const matched = rules.filter((r) => r.action.type !== 'allowAllRequests' && dnrConditionMatches(r, req));
  // allowAllRequests: rules matching the request's frame (or the frame being loaded) allow it.
  const frameUrl =
    req.type === 'main_frame' || req.type === 'sub_frame' ? req.url : (req.frameUrl ?? req.initiator);
  if (frameUrl !== undefined) {
    const frameReq: DnrRequest = {
      ...req,
      url: frameUrl,
      type: req.type === 'sub_frame' ? 'sub_frame' : 'main_frame',
    };
    for (const r of rules)
      if (r.action.type === 'allowAllRequests' && dnrConditionMatches(r, frameReq)) matched.push(r);
  }
  return rankDnr(matched);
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
