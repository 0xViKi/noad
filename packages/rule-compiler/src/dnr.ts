/**
 * IR → chrome.declarativeNetRequest compiler (Chromium Standard flavour).
 *
 * Precedence tiers become priority bands (ARCHITECTURE §5.4). Pure
 * `||hostname^` rules with identical options are packed into one DNR rule
 * via `requestDomains`, which is how ~100k hosts entries fit in a few rules.
 * Anything DNR cannot express is reported, never silently weakened.
 */
import { type Tier, tierOf } from '@noad/filter-engine';
import { applyBadfilters } from '@noad/rule-parser';
import {
  type DiagnosticCode,
  type DomainList,
  type NetworkRule,
  type ResourceType,
  typeBit,
  typesFromMask,
  urlSkipsBlocked,
} from '@noad/shared-types';
import type { DnrAction, DnrCondition, DnrRequestMethod, DnrResourceType, DnrRule } from './dnr-types.ts';

export const PRIORITY: Readonly<Record<Tier, number>> = {
  'user-exception': 6000,
  'user-block': 5000,
  'important-exception': 4000,
  'important-block': 3000,
  exception: 2000,
  block: 1000,
};
/** Redirects sit above plain blocks of their tier; modifiers below them. */
export const REDIRECT_OFFSET = 100;
export const MODIFIER_OFFSET = -100;
/** `allowAllRequests` used for "site paused" and "protection off" (tier 0). */
export const PAUSE_PRIORITY = 9000;
/** Per-site settings (tier 2). */
export const SITE_POLICY_PRIORITY = 7000;

export const TYPE_MAP: Readonly<Record<ResourceType, DnrResourceType[]>> = {
  document: ['main_frame'],
  subdocument: ['sub_frame'],
  stylesheet: ['stylesheet'],
  script: ['script'],
  image: ['image'],
  font: ['font'],
  object: ['object'],
  xmlhttprequest: ['xmlhttprequest'],
  ping: ['ping'],
  media: ['media'],
  websocket: ['websocket'],
  webtransport: ['webtransport'],
  other: ['other', 'csp_report', 'webbundle'],
  popup: [], // not a request: the background closes matching pop-ups
};

/** Public suffixes `example.*` is expanded to; DNR has no entity syntax. */
export const ENTITY_SUFFIXES = [
  'com', 'net', 'org', 'info', 'io', 'co', 'eu', 'me', 'tv', 'cc', 'to', 'ws', 'xyz', 'top',
  'de', 'fr', 'it', 'es', 'nl', 'be', 'at', 'ch', 'pl', 'cz', 'sk', 'pt', 'gr', 'ro', 'hu', 'dk',
  'no', 'se', 'fi', 'ie', 'uk', 'co.uk', 'ru', 'ua', 'com.ua', 'tr', 'com.tr', 'il', 'co.il',
  'in', 'co.in', 'id', 'co.id', 'vn', 'ph', 'my', 'sg', 'hk', 'tw', 'com.tw', 'cn', 'jp', 'co.jp',
  'kr', 'co.kr', 'au', 'com.au', 'nz', 'co.nz', 'za', 'co.za', 'ca', 'us', 'mx', 'com.mx',
  'br', 'com.br', 'ar', 'com.ar', 'cl',
]; // prettier-ignore

const MAX_PACKED_DOMAINS = 10_000;

export interface CompileOptions {
  /** Redirect resources bundled as web-accessible files: resource name → extension path. */
  redirectResources?: ReadonlyMap<string, string>;
  maxRules: number;
  maxRegexRules: number;
  firstId?: number;
  /**
   * Verdict from `declarativeNetRequest.isRegexSupported` (RE2 syntax and its
   * 2 KB compiled-memory limit can only be checked by the browser). `false`
   * drops the rule with NOAD-K002; `undefined` means "not checked yet".
   * Chromium rejects a whole `updateDynamicRules` batch for one bad regex, so
   * callers adding dynamic rules must check every regex first.
   */
  regexVerdict?: (source: string, caseSensitive: boolean) => boolean | undefined;
  /** Lists whose `$urlskip` rules count (uBO trusts only its own); none by default. */
  trustsUrlSkip?: (listId: string) => boolean;
}

/** NoAd's page that sends a skipped tracking redirect on to its target (Chromium). */
export const URLSKIP_PAGE = '/skip.html';

export interface CompileDiagnostic {
  code: DiagnosticCode;
  detail: string;
  rule: NetworkRule;
}

export interface CompileResult {
  /** Every rule except redirects to bundled resources; those are blocks here. */
  rules: DnrRule[];
  /**
   * Redirects to bundled resources, ids from 1, each also a block in `rules`.
   * Chromium applies a redirect only with host access to the request and
   * then never falls back to a lower-priority block, so callers install these
   * only with all-sites access.
   */
  redirects: DnrRule[];
  /** Rules not enforced (warnings) and approximations (info). */
  diagnostics: CompileDiagnostic[];
  stats: {
    input: number;
    cancelledByBadfilter: number;
    emitted: number;
    regexRules: number;
    packedHostnames: number;
    /** Rules folded into others by `mergeRules` (same effect, fewer rules). */
    mergedRules: number;
    notEnforced: number;
  };
}

interface Proto {
  priority: number;
  action: DnrAction;
  condition: DnrCondition;
  /** Set for pure hostname rules that can be packed with others. */
  packHost?: string;
  source: NetworkRule;
}

const RE2_UNSUPPORTED = /\(\?[=!<]|\\[1-9]|\\[pP]\{/;

function convertDomains(
  list: DomainList,
  diag: (code: DiagnosticCode, detail: string) => void,
): { include: string[]; exclude: string[] } {
  const expand = (names: string[]): string[] =>
    names.flatMap((n) => {
      if (!n.endsWith('.*')) return [n];
      diag('NOAD-K006', n);
      const base = n.slice(0, -2);
      return ENTITY_SUFFIXES.map((s) => `${base}.${s}`);
    });
  return { include: expand(list.include), exclude: expand(list.exclude) };
}

function convertMethods(methods: string[]): DnrRequestMethod[] {
  return methods as DnrRequestMethod[];
}

function resourceTypes(mask: number): DnrResourceType[] {
  return typesFromMask(mask).flatMap((t) => TYPE_MAP[t]);
}

type Fail = { code: DiagnosticCode; detail: string };

/** Pattern and request-side conditions shared by every action. */
function baseCondition(
  rule: NetworkRule,
  diag: (code: DiagnosticCode, detail: string) => void,
  regexVerdict: CompileOptions['regexVerdict'],
): { condition: DnrCondition; packHost?: string } | Fail {
  const c: DnrCondition = {};
  let packHost: string | undefined;
  const p = rule.pattern;
  if (p.kind === 'hostname') {
    c.requestDomains = [p.hostname];
    packHost = p.hostname;
  } else if (p.kind === 'wildcard') {
    const filter =
      (p.anchor === 'hostname' ? '||' : p.anchor === 'start' ? '|' : '') + p.value + (p.anchorEnd ? '|' : '');
    // eslint-disable-next-line no-control-regex
    if (/[^\x00-\x7f]/.test(filter)) return { code: 'NOAD-K003', detail: filter };
    c.urlFilter = filter;
    if (rule.matchCase) c.isUrlFilterCaseSensitive = true;
  } else if (p.kind === 'regex') {
    if (RE2_UNSUPPORTED.test(p.source)) return { code: 'NOAD-K002', detail: p.source };
    if (regexVerdict?.(p.source, rule.matchCase) === false) {
      return { code: 'NOAD-K002', detail: `rejected by the browser: ${p.source}` };
    }
    c.regexFilter = p.source;
    c.isUrlFilterCaseSensitive = rule.matchCase;
  }

  if (rule.party !== 'any') c.domainType = rule.party === 'third' ? 'thirdParty' : 'firstParty';
  if (rule.requestDomains) {
    const d = convertDomains(rule.requestDomains, diag);
    if (d.include.length > 0) {
      if (c.requestDomains) return { code: 'NOAD-K001', detail: '$to= on a hostname rule' };
      c.requestDomains = d.include;
      packHost = undefined;
    }
    if (d.exclude.length > 0) c.excludedRequestDomains = d.exclude;
  }
  if (rule.denyallow) c.excludedRequestDomains = [...(c.excludedRequestDomains ?? []), ...rule.denyallow];
  if (rule.methods) {
    if (rule.methods.include.length > 0) c.requestMethods = convertMethods(rule.methods.include);
    if (rule.methods.exclude.length > 0) c.excludedRequestMethods = convertMethods(rule.methods.exclude);
  }
  return packHost === undefined ? { condition: c } : { condition: c, packHost };
}

function actionFor(
  rule: NetworkRule,
  opts: CompileOptions,
  diag: (code: DiagnosticCode, detail: string) => void,
): { action: DnrAction; offset: number } | Fail {
  if (rule.exception) {
    if (rule.redirect || rule.removeparam !== undefined || rule.csp !== undefined || rule.urlskip) {
      return { code: 'NOAD-K001', detail: 'modifier exception' };
    }
    return { action: rule.document ? { type: 'allowAllRequests' } : { type: 'allow' }, offset: 0 };
  }
  if (rule.urlskip !== undefined) {
    if (opts.trustsUrlSkip?.(rule.origin.listId) !== true) {
      return { code: 'NOAD-K001', detail: '$urlskip from a list NoAd does not trust for it' };
    }
    // Below the tier's blocks (a blocked page is not skipped), above $removeparam;
    // `-blocked` puts it above the blocks.
    return {
      action: { type: 'redirect', redirect: { extensionPath: URLSKIP_PAGE } },
      offset: urlSkipsBlocked(rule.urlskip) ? 1 : MODIFIER_OFFSET + 1,
    };
  }
  if (rule.removeparam !== undefined) {
    const v = rule.removeparam;
    if (typeof v === 'object') return { code: 'NOAD-K001', detail: '$removeparam with regex' };
    const transform = v === true ? { query: '' } : { queryTransform: { removeParams: [v] } };
    return { action: { type: 'redirect', redirect: { transform } }, offset: MODIFIER_OFFSET };
  }
  if (rule.csp !== undefined) {
    return {
      action: {
        type: 'modifyHeaders',
        responseHeaders: [{ header: 'content-security-policy', operation: 'append', value: rule.csp }],
      },
      offset: MODIFIER_OFFSET,
    };
  }
  if (rule.redirect) {
    if (rule.redirect.onlyIfBlocked) return { code: 'NOAD-K001', detail: '$redirect-rule' };
    const path = opts.redirectResources?.get(rule.redirect.resource);
    if (path !== undefined)
      return { action: { type: 'redirect', redirect: { extensionPath: path } }, offset: REDIRECT_OFFSET };
    diag('NOAD-K007', rule.redirect.resource);
  }
  return { action: { type: 'block' }, offset: 0 };
}

function toProtos(
  rule: NetworkRule,
  opts: CompileOptions,
  diag: (code: DiagnosticCode, detail: string) => void,
): Proto[] | Fail {
  // `$popup` is enforced by the background (it closes the new tab), not by DNR.
  if ((rule.types & ~typeBit('popup')) === 0) return [];
  const act = actionFor(rule, opts, diag);
  if ('code' in act) return act;
  const base = baseCondition(rule, diag, opts.regexVerdict);
  if ('code' in base) return base;
  const priority = PRIORITY[tierOf(rule)] + act.offset;

  let mask = rule.types & ~typeBit('popup');
  if (act.action.type === 'allowAllRequests') {
    // allowAllRequests only accepts frame types.
    mask &= typeBit('document') | typeBit('subdocument');
  }
  const docBit = typeBit('document');
  const protos: Proto[] = [];
  const initiator = rule.initiatorDomains ? convertDomains(rule.initiatorDomains, diag) : undefined;

  // ABP `$domain` on a document request names the document itself, while DNR
  // initiatorDomains names the page that navigated. Express it as requestDomains.
  if (initiator && (mask & docBit) !== 0 && act.action.type !== 'allowAllRequests') {
    if (base.condition.requestDomains || base.condition.excludedRequestDomains) {
      // Cannot intersect two request-domain lists: keep the other types, drop the document part.
      diag('NOAD-K001', 'document part of a $domain rule with request-domain conditions');
      mask &= ~docBit;
    } else {
      const docCond: DnrCondition = { ...base.condition, resourceTypes: ['main_frame'] };
      if (initiator.include.length > 0) docCond.requestDomains = initiator.include;
      if (initiator.exclude.length > 0) docCond.excludedRequestDomains = initiator.exclude;
      protos.push({ priority, action: act.action, condition: docCond, source: rule });
      mask &= ~docBit;
    }
  }
  if (mask !== 0) {
    const cond: DnrCondition = { ...base.condition, resourceTypes: resourceTypes(mask) };
    if (initiator && initiator.include.length > 0) cond.initiatorDomains = initiator.include;
    if (initiator && initiator.exclude.length > 0) cond.excludedInitiatorDomains = initiator.exclude;
    const proto: Proto = { priority, action: act.action, condition: cond, source: rule };
    if (base.packHost !== undefined) proto.packHost = base.packHost;
    protos.push(proto);
  }
  // A redirect only applies where NoAd has access to the request's site, and
  // goes to `redirects`; this block twin stays in the list's own rules.
  if (
    act.action.type === 'redirect' &&
    'extensionPath' in act.action.redirect &&
    rule.urlskip === undefined
  ) {
    for (const p of [...protos])
      protos.push({ ...p, priority: p.priority - act.offset, action: { type: 'block' } });
  }
  return protos;
}

/** Packs hostname protos that differ only in their hostname. */
function pack(protos: Proto[]): { packed: Proto[]; packedHostnames: number } {
  const groups = new Map<string, Proto[]>();
  const out: Proto[] = [];
  let packedHostnames = 0;
  for (const p of protos) {
    if (p.packHost === undefined) {
      out.push(p);
      continue;
    }
    const { requestDomains: _r, ...rest } = p.condition;
    const key = JSON.stringify([p.priority, p.action, rest]);
    const g = groups.get(key);
    if (g) g.push(p);
    else groups.set(key, [p]);
  }
  for (const group of groups.values()) {
    const first = group[0];
    if (first === undefined) continue;
    const hosts = [...new Set(group.map((p) => p.packHost ?? ''))].sort();
    packedHostnames += hosts.length;
    for (let i = 0; i < hosts.length; i += MAX_PACKED_DOMAINS) {
      out.push({
        ...first,
        condition: { ...first.condition, requestDomains: hosts.slice(i, i + MAX_PACKED_DOMAINS) },
      });
    }
  }
  return { packed: out, packedHostnames };
}

type ListField = 'initiatorDomains' | 'requestDomains' | 'topDomains' | 'resourceTypes';

/**
 * Folds rules that differ in one list condition only into one rule with the
 * union of the lists: `||x.com/ad.js$domain=a.com` and the same filter for
 * `b.com` become one rule for both sites. A DNR list condition matches when
 * any entry matches, so the union matches the same requests. A rule without
 * a domain list already matches every domain, so it absorbs the rules that
 * name some. Lists stay sorted, and no longer than a packed hostname rule.
 * Fewer rules make the browser's index smaller and quicker to load.
 */
function mergeRules(protos: Proto[]): { merged: Proto[]; mergedRules: number } {
  const fields: ListField[] = ['initiatorDomains', 'requestDomains', 'topDomains', 'resourceTypes'];
  let current = protos;
  for (let changed = true; changed;) {
    changed = false;
    for (const field of fields) {
      const next = mergeOn(current, field);
      if (next.length < current.length) changed = true;
      current = next;
    }
  }
  return { merged: current, mergedRules: protos.length - current.length };
}

function mergeOn(protos: Proto[], field: ListField): Proto[] {
  const keyOf = (p: Proto): string => {
    const { [field]: _omit, ...rest } = p.condition;
    return JSON.stringify([p.priority, p.action, rest]);
  };
  // A rule without the list matches all of it (except resourceTypes, whose
  // absence leaves out main_frame), so it absorbs the rules that have one.
  const absorbing = new Set<string>();
  if (field !== 'resourceTypes') {
    for (const p of protos) if (p.condition[field] === undefined) absorbing.add(keyOf(p));
  }
  // Each merged rule takes the place of the first rule of its group, so the
  // order (and the ids) of the rules around it stay as before.
  const groups = new Map<string, Proto[]>();
  const slots: (Proto | Proto[])[] = [];
  for (const p of protos) {
    if (p.condition[field] === undefined) {
      slots.push(p);
      continue;
    }
    const key = keyOf(p);
    if (absorbing.has(key)) continue;
    const g = groups.get(key);
    if (g) g.push(p);
    else {
      const group = [p];
      groups.set(key, group);
      slots.push(group);
    }
  }
  return slots.flatMap((slot) => {
    if (!Array.isArray(slot)) return [slot];
    const first = slot[0]!;
    if (slot.length === 1) return [first];
    const values = [...new Set(slot.flatMap((p) => p.condition[field] as string[]))].sort();
    const out: Proto[] = [];
    for (let i = 0; i < values.length; i += MAX_PACKED_DOMAINS) {
      out.push({
        ...first,
        condition: { ...first.condition, [field]: values.slice(i, i + MAX_PACKED_DOMAINS) },
      });
    }
    return out;
  });
}

/** The parameter names a `$removeparam` redirect removes, or null for any other action. */
function removedParams(action: DnrAction): readonly string[] | null {
  if (action.type !== 'redirect' || !('transform' in action.redirect)) return null;
  return action.redirect.transform.queryTransform?.removeParams ?? null;
}

/** Regexes (source, case sensitivity) a compile would emit: what to ask the browser about. */
export function regexesToCheck(rules: readonly NetworkRule[]): { source: string; caseSensitive: boolean }[] {
  const seen = new Set<string>();
  const out: { source: string; caseSensitive: boolean }[] = [];
  for (const r of rules) {
    if (r.pattern.kind !== 'regex' || RE2_UNSUPPORTED.test(r.pattern.source)) continue;
    const key = `${r.matchCase ? 1 : 0}:${r.pattern.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: r.pattern.source, caseSensitive: r.matchCase });
  }
  return out;
}

export function compileDnr(input: readonly NetworkRule[], opts: CompileOptions): CompileResult {
  const { kept, cancelled } = applyBadfilters(input);
  const diagnostics: CompileDiagnostic[] = [];
  const protos: Proto[] = [];
  const seenInfo = new Set<string>();

  for (const rule of kept) {
    if (rule.cosmeticExemption) continue; // enforced by the cosmetic engine, not DNR
    const diag = (code: DiagnosticCode, detail: string): void => {
      const key = `${code}\u0000${rule.raw}\u0000${detail}`;
      if (seenInfo.has(key)) return;
      seenInfo.add(key);
      diagnostics.push({ code, detail, rule });
    };
    const res = toProtos(rule, opts, diag);
    if ('code' in res) diagnostics.push({ ...res, rule });
    else protos.push(...res);
  }

  const { packed, packedHostnames } = pack(protos);

  // Dedupe identical DNR rules, then allocate the budget highest priority first
  // so that exceptions are never the ones dropped.
  const unique = new Map<string, Proto>();
  // Chromium applies one redirect per request, so `$removeparam` rules with the
  // same condition become one rule that removes all their parameters.
  const removers = new Map<string, Proto & { names: Set<string> }>();
  for (const p of packed) {
    const names = removedParams(p.action);
    if (names !== null) {
      const key = JSON.stringify([p.priority, p.condition]);
      const r = removers.get(key);
      if (r === undefined) {
        const merged = { ...p, names: new Set(names) };
        removers.set(key, merged);
        unique.set(`rp\u0000${key}`, merged);
      } else for (const n of names) r.names.add(n);
      continue;
    }
    const key = JSON.stringify([p.priority, p.action, p.condition]);
    if (!unique.has(key)) unique.set(key, p);
  }
  for (const r of removers.values()) {
    r.action = {
      type: 'redirect',
      redirect: { transform: { queryTransform: { removeParams: [...r.names].sort() } } },
    };
  }
  const { merged, mergedRules } = mergeRules([...unique.values()]);
  const ordered = merged.sort((a, b) => b.priority - a.priority);
  const rules: DnrRule[] = [];
  const redirects: DnrRule[] = [];
  let regexRules = 0;
  let id = opts.firstId ?? 1;
  for (const p of ordered) {
    if (p.action.type === 'redirect' && 'extensionPath' in p.action.redirect) {
      // Its block twin is in `rules`; regexes count against the same browser limit.
      if (p.condition.regexFilter !== undefined) {
        if (regexRules >= opts.maxRegexRules) continue;
        regexRules++;
      }
      redirects.push({
        id: redirects.length + 1,
        priority: p.priority,
        action: p.action,
        condition: p.condition,
      });
      continue;
    }
    if (rules.length >= opts.maxRules) {
      diagnostics.push({ code: 'NOAD-K004', detail: `limit ${opts.maxRules}`, rule: p.source });
      continue;
    }
    if (p.condition.regexFilter !== undefined) {
      if (regexRules >= opts.maxRegexRules) {
        diagnostics.push({ code: 'NOAD-K005', detail: `limit ${opts.maxRegexRules}`, rule: p.source });
        continue;
      }
      regexRules++;
    }
    rules.push({ id: id++, priority: p.priority, action: p.action, condition: p.condition });
  }

  const warnings = diagnostics.filter((d) => d.code !== 'NOAD-K006' && d.code !== 'NOAD-K007');
  return {
    rules,
    redirects,
    diagnostics,
    stats: {
      input: input.length,
      cancelledByBadfilter: cancelled,
      emitted: rules.length,
      regexRules,
      packedHostnames,
      mergedRules,
      notEnforced: new Set(warnings.map((d) => d.rule)).size,
    },
  };
}

/** True when the rule stops the request (block, or redirect to a neutered resource). */
export function isBlockingAction(action: DnrAction): boolean {
  return action.type === 'block' || (action.type === 'redirect' && 'extensionPath' in action.redirect);
}

/**
 * Inclusive id ranges of the blocking rules, ascending. Chromium reports
 * matched rules by id only; the background classifies matches with these
 * ranges instead of shipping a per-rule table.
 */
export function blockingIdRanges(rules: readonly DnrRule[]): [number, number][] {
  const ids = rules
    .filter((r) => isBlockingAction(r.action))
    .map((r) => r.id)
    .sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const id of ids) {
    const last = out.at(-1);
    if (last && last[1] + 1 === id) last[1] = id;
    else out.push([id, id]);
  }
  return out;
}

/** Binary search over `blockingIdRanges` output. */
export function inIdRanges(ranges: readonly (readonly [number, number])[], id: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const [start, end] = ranges[mid]!;
    if (id < start) hi = mid - 1;
    else if (id > end) lo = mid + 1;
    else return true;
  }
  return false;
}
