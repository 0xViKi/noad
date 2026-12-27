/** Start of this background run (Dashboard → Performance: start-up time). */
const STARTED_AT = { perf: performance.now(), epoch: Date.now() };
import {
  type BlockingIdIndex,
  DnrBackend,
  isTopFrameQuirk,
  DnrBlockPoller,
  RecentEngineBlocks,
  SITE_SETTINGS_LIST,
  type EnforcementBackend,
  LayeredBackend,
  type UserAgentEnv,
  WebRequestBackend,
  browserStorageArea,
  createDeltaProvider,
  describeSiteBlock,
  type DomainUse,
  domainRuleFor,
  getExtensionApi,
  getHostAccess,
  watchDnrBlocks,
} from '@noad/browser-adapters';
import {
  generatedList,
  blockCategory,
  isCatalogList,
  listCategory,
  listOfRuleset,
  trustsScriptlets,
} from '@noad/catalog';
import { filterHtml } from '@noad/cosmetic-engine/html';
import type { WebRequestDetails } from '@noad/browser-adapters';
import {
  type ActivityLog,
  BlockedPageService,
  PageReports,
  CosmeticService,
  type DnrRuleInfo,
  RequestLogger,
  StatsRecorder,
  WithCosmetics,
  describeDnrRule,
  SESSION_LIST_ID,
  startBackground,
  Toolbar,
  UrlSkipService,
  ForgetService,
  PasswordSites,
  HttpsUpgrade,
} from '@noad/core';
import { type CosmeticBundle, compileListCosmetics, emptyBundle, isBundle } from '@noad/cosmetic-engine';
import { type Decision, registrableDomain } from '@noad/filter-engine';
import {
  type BlockReason,
  type Config,
  type DnsCheck,
  type NetworkRule,
  type DnsVerdict,
  type DnrVerdict,
  type SimRequest,
  type SimulationResult,
  annoyancesFor,
  deniedSiteFor,
  resolveSitePolicies,
} from '@noad/shared-types';
import { ListManager, ListStore } from '@noad/filter-list-manager';
import { type DnrRule, type SourcedDnrRule, matchDnr, rankDnr } from '@noad/rule-compiler';
import {
  DRAFT_LIST_ID,
  compileChromium,
  dnrRequest,
  enforcementNotes,
  engineVerdict as simEngineVerdict,
  parseDraft,
  withDraft,
} from '@noad/simulator';
import { ConfigRepository, IdbBlobStore } from '@noad/storage';

const api = getExtensionApi();
const uaData = (navigator as Navigator & { userAgentData?: { brands?: UserAgentEnv['brands'] } })
  .userAgentData;
const env: UserAgentEnv = uaData?.brands
  ? { userAgent: navigator.userAgent, brands: uaData.brands }
  : { userAgent: navigator.userAgent };

/** The snapshot of a catalogue list shipped with the extension (Firefox and Chromium Full). */
async function loadBundled(id: string): Promise<string> {
  const res = await fetch(api.runtime.getURL(`lists/${id}.txt`));
  if (!res.ok) throw new Error(`Bundled list "${id}" is missing (HTTP ${res.status}).`);
  return res.text();
}

interface LockEntry {
  id: string;
  sha256: string;
  fetchedAt: string;
}
/** lists.lock.json, read once. */
let lock: Promise<Map<string, LockEntry>> | null = null;
function bundledInfo(id: string): Promise<LockEntry | null> {
  lock ??= fetch(api.runtime.getURL('lists.lock.json'))
    .then((r) => r.json() as Promise<LockEntry[]>)
    .then((entries) => new Map(entries.map((e) => [e.id, e])));
  return lock.then((m) => m.get(id) ?? null);
}

// Downloaded list versions live in IndexedDB next to the compiled segments.
const blobs = new IdbBlobStore();
const listManager = new ListManager({
  store: new ListStore(blobs),
  fetch: (input, init) => fetch(input, init),
  loadBundled,
  bundledSha: async (id) => {
    const e = await bundledInfo(id);
    if (!e) throw new Error(`No bundled version of "${id}".`);
    return e.sha256;
  },
  // Enforcement picks up the new version; rejects (and the manager rolls back) if it cannot.
  activate: (ids) => backend.refresh(ids),
});
const listSource = (id: string) => ({ id, url: null, bundled: isCatalogList(id) });

/** The version of a list enforcement should use: downloaded if any, else bundled. */
function loadList(id: string): Promise<string> {
  return listManager.activeText(listSource(id));
}

async function listVersion(id: string): Promise<string> {
  // The engine build id makes a parser or engine change invalidate every cached segment.
  if (generatedList(id)) return __NOAD_ENGINE_BUILD__;
  return `${__NOAD_ENGINE_BUILD__}:${await listManager.activeSha(listSource(id))}`;
}

// Chromium: a downloaded list version is enforced as a delta against its static ruleset.
const dnrDelta = createDeltaProvider({
  api,
  activeVersion: async (id) => {
    const st = await listManager.state(id);
    if (st.active === null) return null; // bundled (or, for a custom list, nothing yet)
    return { version: await listVersion(id), text: () => loadList(id) };
  },
  loadStatic: async (id) => {
    if (!isCatalogList(id)) return [];
    const res = await fetch(api.runtime.getURL(`rulesets/${id}.json`));
    if (!res.ok) throw new Error(`rulesets/${id}.json is missing (HTTP ${res.status}).`);
    return (await res.json()) as DnrRule[];
  },
  cache: blobs,
});

async function loadBlockingIds(): Promise<BlockingIdIndex> {
  const res = await fetch(api.runtime.getURL('rulesets/blocking-ids.json'));
  if (!res.ok) throw new Error(`rulesets/blocking-ids.json is missing (HTTP ${res.status}).`);
  return (await res.json()) as BlockingIdIndex;
}

// ----------------------------------------------------------- badge ----
// The toolbar button follows the accent, pauses and the global switch (core/toolbar.ts).
// One badge update per tab per frame of time: a page can block hundreds of requests.
const toolbar = new Toolbar(api);
const badgeCounts = new Map<number, number>();
let badgeTimer: ReturnType<typeof setTimeout> | null = null;
function flushBadges(): void {
  badgeTimer = null;
  for (const [tabId, n] of badgeCounts) toolbar.setCount(tabId, n);
  badgeCounts.clear();
}
api.webNavigation?.onCommitted.addListener((nav) => {
  if (nav.frameId === 0) toolbar.onCommitted(nav.tabId, nav.url);
});
api.tabs.onRemoved?.addListener((tabId) => toolbar.forget(tabId));

const stats = new StatsRecorder({
  local: browserStorageArea(api.storage.local),
  session: api.storage.session ? browserStorageArea(api.storage.session) : null,
  onTabCount: (tabId, n) => {
    badgeCounts.set(tabId, n);
    badgeTimer ??= setTimeout(flushBadges, 250);
  },
});

/** Per-tab page reports: content-script cost, paywall mark, breakage signs. */
const pages = new PageReports();

/** The site (registrable domain) of each tab's top page, for the opt-in per-site breakdown. */
const tabSites = new Map<number, string>();
api.webNavigation?.onCommitted.addListener((nav) => {
  if (nav.frameId !== 0) return;
  try {
    const u = new URL(nav.url);
    if (u.protocol === 'http:' || u.protocol === 'https:')
      tabSites.set(nav.tabId, registrableDomain(u.hostname));
    else tabSites.delete(nav.tabId);
  } catch {
    tabSites.delete(nav.tabId);
  }
});
api.tabs.onRemoved?.addListener((tabId) => tabSites.delete(tabId));

function recordBlock(tabId: number, url: string, listId: string, topHost?: string | null): void {
  let domain: string | null = null;
  try {
    domain = registrableDomain(new URL(url).hostname);
  } catch {
    // Unparseable URL: count it without a domain.
  }
  const site = topHost ? registrableDomain(topHost) : (tabSites.get(tabId) ?? null);
  if (domain !== null && site !== null) pages.noteBlock(tabId, domain === site);
  stats.record({ tabId, category: blockCategory(listId), domain, list: listId, site });
}

// Chromium Full: engine blocks the DNR poller must not count a second time. Kept in
// storage.session, because the worker often stops before the next poll.
const engineBlocks = __NOAD_TARGET__ === 'chromium-full' ? new RecentEngineBlocks() : null;
const ENGINE_BLOCKS_KEY = 'engineBlocks';
let engineBlocksTimer: ReturnType<typeof setTimeout> | undefined;
function saveEngineBlocks(): void {
  engineBlocksTimer ??= setTimeout(() => {
    engineBlocksTimer = undefined;
    void api.storage.session?.set({ [ENGINE_BLOCKS_KEY]: engineBlocks?.snapshot() ?? [] });
  }, 100);
}
function noteEngineBlock(tabId: number, timeStamp: number): void {
  if (!engineBlocks) return;
  engineBlocks.add(tabId, timeStamp);
  saveEngineBlocks();
}

// Created synchronously: webRequest listeners must exist before the first await.
const target = __NOAD_TARGET__;

// ---------------------------------------------------------- logger ----
// DNR rules reported by onRuleMatchedDebug (Chromium Standard), looked up in
// the ruleset files while the logger is open, then forgotten.
const dnrRuleCache = new Map<string, Promise<Map<number, DnrRule>>>();
async function describeDnr(rulesetId: string, ruleId: number): Promise<DnrRuleInfo | null> {
  let rule: DnrRule | undefined;
  let listId: string;
  if (rulesetId === '_dynamic') {
    const dnr = api.declarativeNetRequest as unknown as {
      getDynamicRules(f?: { ruleIds?: number[] }): Promise<DnrRule[]>;
    };
    [rule] = await dnr.getDynamicRules({ ruleIds: [ruleId] });
    const site = dnrBackend?.siteRule(ruleId) ?? null;
    if (site && rule) return { text: describeSiteBlock(site), listId: SITE_SETTINGS_LIST, action: 'block' };
    listId = dnrBackend?.dynamicRuleList(ruleId) ?? (ruleId === 1 ? 'site pause' : 'NoAd (dynamic)');
  } else if (rulesetId === '_session') {
    const dnr = api.declarativeNetRequest as unknown as {
      getSessionRules(f?: { ruleIds?: number[] }): Promise<DnrRule[]>;
    };
    [rule] = await dnr.getSessionRules({ ruleIds: [ruleId] });
    listId = dnrBackend?.isSessionRule(ruleId) ? SESSION_LIST_ID : 'blocked page: proceed once';
  } else {
    rule = (await rulesetRules(rulesetId)).get(ruleId);
    listId = listOfRuleset(rulesetId);
  }
  if (!rule) return null;
  return { text: describeDnrRule(rule), listId, action: rule.action.type };
}
const isOwnUrl = (url: string) => url.startsWith('chrome-extension:') || url.startsWith('moz-extension:');
let engine: WebRequestBackend | null = null;
const logger = new RequestLogger({
  isOwnUrl,
  describeDnr,
  infer: (req) => engine?.explain(req) ?? null,
  onIdle: () => dnrRuleCache.clear(),
});

// NoAd's blocked page. "Proceed once" goes through the backend (set up below).
let backendRef: EnforcementBackend | null = null;
const blocked = new BlockedPageService({
  api,
  allowDocument: (tabId, host) => {
    if (!backendRef?.allowDocument) return Promise.reject(new Error('Not available.'));
    return backendRef.allowDocument(tabId, host);
  },
});

/** Firefox `dns.resolve`: the canonical name of a host, for CNAME uncloaking. */
type DnsApi = { resolve(host: string, flags: string[]): Promise<{ canonicalName?: string }> };
const dnsApi = api.dns as unknown as DnsApi | undefined;
const resolveCname = dnsApi
  ? async (host: string): Promise<string | null> => {
      const r = await dnsApi.resolve(host, ['canonical_name']);
      const c = r.canonicalName?.toLowerCase().replace(/\.$/, '') ?? '';
      return c === '' || c === host ? null : c;
    }
  : undefined;

function engineBackend(t: 'firefox' | 'chromium-full'): WebRequestBackend {
  engine = new WebRequestBackend({
    onUrlSkip: (details, rule, to) => noteUrlSkip(details.tabId, details.url, to, rule),
    onDocumentBlocked: (details, reason) =>
      blocked.record(details.tabId, details.url, reason) ? blocked.pageUrl() : null,
    api,
    target: t,
    loadList,
    listVersion,
    segmentCache: blobs,
    onDecision: (details, decision, topHost) => {
      if ((decision.action === 'block' || decision.action === 'redirect') && decision.decidedBy) {
        recordBlock(details.tabId, details.url, decision.decidedBy.rule.origin.listId, topHost);
        noteEngineBlock(details.tabId, details.timeStamp ?? Date.now());
      }
      if (logger.capturing) logger.decision(details, decision, topHost);
    },
    ...(t === 'firefox' && resolveCname ? { resolveCname } : {}),
    ...(t === 'firefox'
      ? {
          htmlFilter: async (details: WebRequestDetails) => {
            const filters = await cosmetics.htmlFilters({
              tabId: details.tabId,
              frameId: details.frameId,
              url: details.url,
              tabUrl: details.type === 'main_frame' ? details.url : details.frameAncestors?.at(-1)?.url,
            });
            if (filters.length === 0) return null;
            return (html: string) => {
              const r = filterHtml(html, filters);
              if (r === null) return null;
              logger.htmlFiltered(details, r.removed, r.rules);
              return r.html;
            };
          },
        }
      : {}),
    onCnameBlock: (details, decision, cname, topHost) => {
      if (decision.decidedBy)
        recordBlock(details.tabId, details.url, decision.decidedBy.rule.origin.listId, topHost);
      if (logger.capturing) logger.cnameBlock(details, decision, cname, topHost);
    },
    onSiteBlock: (details, block, topHost) => {
      recordBlock(details.tabId, details.url, SITE_SETTINGS_LIST, topHost);
      noteEngineBlock(details.tabId, details.timeStamp ?? Date.now());
      if (logger.capturing) logger.siteBlock(details, describeSiteBlock(block), topHost);
    },
  });
  return engine;
}
const dnrBackend =
  target === 'chromium'
    ? new DnrBackend(api, { delta: dnrDelta, deltaMode: 'full' })
    : target === 'chromium-full'
      ? // The engine enforces updates in full; the backstop only drops what lists removed.
        new DnrBackend(api, { delta: dnrDelta, deltaMode: 'disable-only' })
      : null;
// Cosmetic bundles: built with the extension for bundled list versions;
// compiled here (and cached per version) for downloaded and custom lists.
const COSMETIC_PREFIX = 'cosmetic/';
async function loadBundle(id: string): Promise<CosmeticBundle> {
  // Generated lists are tiny: compiled here (their `$popup` rules work like any list's).
  const generated = generatedList(id);
  if (generated) return compileListCosmetics(id, generated.text, target);
  const st = await listManager.state(id);
  if (st.active === null) {
    if (!isCatalogList(id)) return emptyBundle(id); // custom list not downloaded yet
    const res = await fetch(api.runtime.getURL(`cosmetics/${id}.json`));
    if (!res.ok) throw new Error(`cosmetics/${id}.json is missing (HTTP ${res.status}).`);
    const b: unknown = await res.json();
    if (!isBundle(b)) throw new Error(`cosmetics/${id}.json is not a cosmetic bundle.`);
    return b;
  }
  const key = `${COSMETIC_PREFIX}${id}/${await listVersion(id)}/${target}`;
  const cached = await blobs.get(key).catch(() => undefined);
  if (cached) {
    try {
      const b: unknown = JSON.parse(new TextDecoder().decode(cached));
      if (isBundle(b)) return b;
    } catch {
      // Corrupt cache entry: compile again.
    }
  }
  const bundle = compileListCosmetics(id, await loadList(id), target, {
    trustedScriptlets: trustsScriptlets(id),
  });
  void (async () => {
    for (const old of await blobs.keys(`${COSMETIC_PREFIX}${id}/`)) if (old !== key) await blobs.delete(old);
    await blobs.put(key, new TextEncoder().encode(JSON.stringify(bundle)).buffer);
  })().catch(() => undefined); // the cache is an optimisation only
  return bundle;
}
const cosmetics = new CosmeticService({
  api,
  loadBundle,
  scriptletKey: __NOAD_SCRIPTLET_KEY__,
  annoyances: async (host) => annoyancesFor((await configRepo.load()).config.hiding.annoyances, host),
});

const backend: EnforcementBackend = new WithCosmetics(
  target === 'chromium'
    ? dnrBackend!
    : target === 'chromium-full'
      ? new LayeredBackend(dnrBackend!, engineBackend(target))
      : engineBackend(target),
  cosmetics,
);
backendRef = backend;

// `$urlskip` on Chromium: DNR sends a tracking redirect to NoAd's skip page,
// which asks here where it would have gone (Firefox: the engine redirects).
const urlSkip =
  target === 'firefox'
    ? undefined
    : new UrlSkipService({
        api,
        target: (url) => cosmetics.urlSkipTarget(url),
        allowDocument: (tabId, host) =>
          backend.allowDocument ? backend.allowDocument(tabId, host) : Promise.reject(new Error('n/a')),
        onSkipped: noteUrlSkip,
      });
urlSkip?.start();

// Forget a site (P5): cookies and stored data, by button or when its last tab closes.
const forget = new ForgetService({
  api,
  firefox: target === 'firefox',
  config: async () => (await configRepo.load()).config,
  onForgotten: (r) =>
    void activityLog
      ?.add(
        'settings',
        'info',
        `Forgot ${r.domain}`,
        `Deleted its ${r.types.join(', ')} after its last tab closed.`,
      )
      .catch(() => undefined),
});
forget.start();

// HTTPS upgrade (S4): a DNR session rule, with an http fallback per site.
const https = new HttpsUpgrade({
  api,
  config: async () => (await configRepo.load()).config,
  onFallback: (site) =>
    void activityLog
      ?.add(
        'protection',
        'info',
        `Loaded ${site} over http`,
        'Its https page did not load, so NoAd stopped upgrading it.',
      )
      .catch(() => undefined),
});
https.start();

// Password-field warning (S6): site names where you used a password, local only.
const passwords = new PasswordSites({ api, config: async () => (await configRepo.load()).config });

/** A skipped tracking redirect: counted (its list's category) and logged. */
function noteUrlSkip(tabId: number, from: string, to: string, rule: NetworkRule): void {
  let toHost: string | null = null;
  try {
    toHost = new URL(to).hostname;
  } catch {
    // counted without the site
  }
  recordBlock(tabId, from, rule.origin.listId, toHost);
  logger.urlSkipped(tabId, from, to, rule);
}

/** A ruleset's rules by id, fetched once (until the logger goes idle). */
function rulesetRules(rulesetId: string): Promise<Map<number, DnrRule>> {
  let rules = dnrRuleCache.get(rulesetId);
  if (!rules) {
    rules = fetch(api.runtime.getURL(`rulesets/${rulesetId}.json`))
      .then((r) => (r.ok ? (r.json() as Promise<DnrRule[]>) : []))
      .then((all) => new Map(all.map((r) => [r.id, r])));
    dnrRuleCache.set(rulesetId, rules);
  }
  return rules;
}

/** Every DNR rule in force (Chromium Standard): enabled rulesets minus disabled rules, plus dynamic ones. */
async function activeDnrRules(): Promise<DnrRule[]> {
  const dnr = api.declarativeNetRequest as unknown as {
    getEnabledRulesets(): Promise<string[]>;
    getDisabledRuleIds?(o: { rulesetId: string }): Promise<number[]>;
    getDynamicRules(): Promise<DnrRule[]>;
  };
  const out: DnrRule[] = [];
  for (const id of await dnr.getEnabledRulesets()) {
    const off = new Set((await dnr.getDisabledRuleIds?.({ rulesetId: id })) ?? []);
    for (const r of (await rulesetRules(id)).values())
      if (!off.has(r.id)) out.push({ ...r, rulesetId: id } as DnrRule);
  }
  for (const r of await dnr.getDynamicRules()) out.push({ ...r, rulesetId: '_dynamic' } as DnrRule);
  return out;
}

/** A blocked-page or DNS-view reason from a DNR rule. */
async function dnrReason(rulesetId: string, ruleId: number, inferred: boolean): Promise<BlockReason | null> {
  const info = await describeDnr(rulesetId, ruleId).catch(() => null);
  if (!info) return null;
  return {
    kind: info.listId === SITE_SETTINGS_LIST ? 'site' : 'rule',
    text: info.text,
    listId: info.listId === SITE_SETTINGS_LIST ? null : info.listId,
    line: null,
    inferred,
  };
}

function engineVerdict(decision: Decision | null): DnsVerdict {
  if (!decision || decision.action === 'none' || !decision.decidedBy)
    return { outcome: 'none', reason: null };
  const r = decision.decidedBy.rule;
  return {
    outcome: decision.action === 'allow' ? 'allowed' : 'blocked',
    reason: {
      kind: 'rule',
      text: r.raw,
      listId: r.origin.listId,
      line: r.origin.line > 0 ? r.origin.line : null,
      inferred: false,
    },
  };
}

/** Dashboard → DNS: what NoAd would do with a domain. */
async function dnsCheck(host: string, config: Config): Promise<Omit<DnsCheck, 'host' | 'paused'>> {
  const sites = resolveSitePolicies(config.protection.sites, config.profiles.site);
  const denied = deniedSiteFor(sites, host);
  const deny: DnsVerdict | null = denied
    ? {
        outcome: 'blocked',
        reason: {
          kind: 'site',
          text: describeSiteBlock({ site: denied, setting: 'deny' }),
          listId: null,
          line: null,
          inferred: false,
        },
      }
    : null;
  if (engine) {
    const e = engine;
    const page = engineVerdict(e.explain({ url: `https://${host}/`, type: 'main_frame' }));
    const third = engineVerdict(
      e.explain({ url: `https://${host}/`, type: 'script', documentUrl: 'https://noad-check.invalid/' }),
    );
    return { method: 'engine', page: deny ?? page, thirdParty: deny ?? third };
  }
  const rules = await activeDnrRules();
  const verdict = async (use: DomainUse): Promise<DnsVerdict> => {
    const r = domainRuleFor(rules, host, use);
    if (!r) return { outcome: 'none', reason: null };
    const rulesetId = (r as DnrRule & { rulesetId: string }).rulesetId;
    return {
      outcome: r.action.type === 'block' || r.action.type === 'redirect' ? 'blocked' : 'allowed',
      reason: await dnrReason(rulesetId, r.id, false),
    };
  };
  return { method: 'dnr', page: await verdict('page'), thirdParty: await verdict('thirdParty') };
}

/**
 * Dashboard → Rules → Simulator: this build's rules for one request.
 * Firefox and Chromium Full ask the live engine; Chromium Standard asks
 * Chromium (`testMatchOutcome`), or NoAd's DNR model when draft rules take part.
 */
async function simulateRules(
  request: SimRequest,
  draftText: string | undefined,
  model: boolean,
): Promise<Omit<SimulationResult, 'request' | 'before'>> {
  const simTarget = target === 'chromium' ? 'chromium-standard' : target;
  const draft = draftText === undefined || draftText.trim() === '' ? null : parseDraft(draftText, simTarget);
  const draftInfo = draft ? { rules: draft.rules.length, problems: draft.problems } : null;
  if (engine && simTarget !== 'chromium-standard') {
    const live = await engine.engine();
    if (!live) throw new Error('The filter engine is still starting. Try again in a moment.');
    const e = draft ? withDraft(live, draft) : live;
    const verdict = simEngineVerdict(e, request);
    const d = e.match({
      url: request.url,
      type: request.type,
      ...(request.initiator ? { initiator: request.initiator } : {}),
    });
    const matched = [...(d.decidedBy ? [d.decidedBy.rule] : []), ...d.overridden.map((m) => m.rule)];
    const verdicts = { engine: { [simTarget]: verdict }, chromium: null };
    return {
      engine: verdicts.engine,
      chromium: null,
      notes: enforcementNotes(matched, verdicts),
      draft: draftInfo,
    };
  }
  const rules = (await activeDnrRules()) as SourcedDnrRule[];
  const dreq = dnrRequest(request);
  const dnr = api.declarativeNetRequest as unknown as {
    testMatchOutcome?(r: {
      url: string;
      type: string;
      initiator?: string;
      method?: string;
    }): Promise<{ matchedRules: { ruleId: number; rulesetId: string }[] }>;
  };
  let outcome;
  let source: DnrVerdict['source'] = 'model';
  if (draft === null && !model && dnr.testMatchOutcome) {
    const res = await dnr.testMatchOutcome({
      url: dreq.url,
      type: dreq.type,
      ...(dreq.initiator ? { initiator: new URL(dreq.initiator).origin } : {}),
      ...(request.method ? { method: request.method.toLowerCase() } : {}),
    });
    const keys = new Set(res.matchedRules.map((m) => `${m.rulesetId}\u0000${m.ruleId}`));
    outcome = rankDnr(rules.filter((r) => keys.has(`${r.rulesetId ?? ''}\u0000${r.id}`)));
    source = 'browser';
  } else {
    const extra = draft ? compileChromium([], {}, draft) : [];
    // Chromium applies redirect rules only with access to the site.
    const access = (await getHostAccess(api)).allSites;
    outcome = matchDnr(
      [...rules, ...extra].filter((x) => access || x.action.type !== 'redirect'),
      dreq,
    );
  }
  const r = outcome.rule;
  const info =
    r && r.rulesetId !== undefined && r.rulesetId !== DRAFT_LIST_ID
      ? await describeDnr(r.rulesetId, r.id).catch(() => null)
      : null;
  const chromium: DnrVerdict = {
    action: outcome.action,
    rule: r
      ? {
          rulesetId: info?.listId ?? r.rulesetId ?? '',
          id: r.id,
          priority: r.priority,
          text: info?.text ?? describeDnrRule(r),
        }
      : null,
    source,
  };
  return {
    engine: {},
    chromium,
    notes: draft ? enforcementNotes(draft.rules, { engine: {}, chromium }) : [],
    draft: draftInfo,
  };
}

// Chromium: a page blocked by DNR shows the browser's error page. NoAd swaps
// in its blocked page when it knows its own rule did it (an
// onRuleMatchedDebug match, or the engine's answer on Chromium Full).
const lastPageMatch = new Map<number, { rulesetId: string; ruleId: number; time: number }>();
if (target !== 'firefox') {
  api.webNavigation?.onErrorOccurred?.addListener((nav) => {
    if (nav.frameId !== 0 || nav.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
    void (async () => {
      // Chromium Full sent a private tab to NoAd's page, which cannot open there.
      if (blocked.isPage(nav.url)) return blocked.show(nav.tabId);
      let reason: BlockReason | null = null;
      if (engine) {
        const v = engineVerdict(engine.explain({ url: nav.url, type: 'main_frame' }));
        if (v.outcome === 'blocked') reason = v.reason && { ...v.reason, inferred: true };
      } else {
        // The match report can come just after the error.
        for (let i = 0; i < 5 && !lastPageMatch.has(nav.tabId); i++)
          await new Promise((r) => setTimeout(r, 60));
        const m = lastPageMatch.get(nav.tabId);
        if (m && Date.now() - m.time < 10_000) reason = await dnrReason(m.rulesetId, m.ruleId, false);
      }
      lastPageMatch.delete(nav.tabId);
      if (!reason) return; // not NoAd's block (another extension), or unknown
      if (blocked.record(nav.tabId, nav.url, reason, true)) await blocked.show(nav.tabId);
    })().catch(() => undefined);
  });
}

// Some Chromium browsers (seen with tabs shown as web views in the browser's
// own interface) report a page in a tab as a frame. Aggressive mode's
// third-party frame block then blocks navigations between sites: on the first
// sign of it, NoAd stops blocking third-party frames and loads the page again.
const NO_FRAME_BLOCK_KEY = 'aggressiveNoFrameBlock';
let activityLog: ActivityLog | null = null;
let noFrameBlock = false;
if (target === 'chromium' && dnrBackend) {
  void api.storage.local.get(NO_FRAME_BLOCK_KEY).then((r) => {
    if (r[NO_FRAME_BLOCK_KEY] === true) {
      noFrameBlock = true;
      void dnrBackend.setNoFrameBlock(true).catch(() => undefined);
    }
  });
}
function onTopFrameQuirk(tabId: number, url: string): void {
  if (noFrameBlock || !dnrBackend) return;
  noFrameBlock = true;
  void (async () => {
    await api.storage.local.set({ [NO_FRAME_BLOCK_KEY]: true });
    await dnrBackend.setNoFrameBlock(true);
    await api.tabs.update?.(tabId, { url });
    await activityLog?.add(
      'protection',
      'warning',
      'Aggressive mode no longer blocks third-party frames',
      'This browser reports pages in tabs as frames, so the block also stopped pages from loading. Third-party scripts are still blocked.',
    );
  })().catch(() => undefined);
}

if (target === 'chromium') {
  watchDnrBlocks(
    api,
    loadBlockingIds,
    (r) => recordBlock(r.tabId, r.url, r.listId),
    (ruleId) => dnrBackend!.dynamicRuleList(ruleId),
    (info, blocking) => {
      if (
        blocking &&
        isTopFrameQuirk(info.request) &&
        dnrBackend?.isAggressiveRule(info.rule.rulesetId, info.rule.ruleId)
      ) {
        onTopFrameQuirk(info.request.tabId, info.request.url);
      }
      // The exact address DNR matched (server redirects included), for the skip page.
      if (info.request.type === 'main_frame') urlSkip?.navigated(info.request.tabId, info.request.url);
      if (blocking && info.request.type === 'main_frame') {
        lastPageMatch.set(info.request.tabId, { ...info.rule, time: Date.now() });
      }
      if (!logger.capturing || info.request.requestId === undefined) return;
      logger.dnrMatch(
        { ...info.request, requestId: info.request.requestId, type: info.request.type ?? 'other' },
        info.rule.rulesetId,
        info.rule.ruleId,
        blocking,
      );
    },
  );
}
if (target === 'chromium-full') {
  // Chromium reports DNR matches only through getMatchedRules here: poll for them.
  // A match the engine also blocked (the worker was running) is skipped; the rest,
  // blocked while the worker was asleep or the engine was loading, come without a
  // URL, so they count for the page and the day but not per domain.
  const pageStart = new Map<number, number>();
  const CURSOR_KEY = 'dnrMatchCursor';
  const engineBlocksRestored = (async () => {
    const stored = (await api.storage.session?.get(ENGINE_BLOCKS_KEY))?.[ENGINE_BLOCKS_KEY];
    engineBlocks?.restore(stored);
  })().catch(() => undefined);
  const poller = new DnrBlockPoller({
    api,
    loadIndex: loadBlockingIds,
    onBlocked: (b) => {
      if (engineBlocks?.consume(b.tabId, b.timeStamp)) {
        saveEngineBlocks();
        return;
      }
      // A late report for a page the tab has since left counts for the day only.
      const tabId = b.tabId >= 0 && b.timeStamp >= (pageStart.get(b.tabId) ?? 0) ? b.tabId : -1;
      stats.record({ tabId, category: blockCategory(b.listId), domain: null, list: b.listId });
    },
    loadCursor: async () => {
      await engineBlocksRestored; // before any match is checked against it
      const v = (await api.storage.session?.get(CURSOR_KEY))?.[CURSOR_KEY];
      return typeof v === 'number' ? v : Date.now() - 5 * 60_000;
    },
    saveCursor: (t) => api.storage.session?.set({ [CURSOR_KEY]: t }) ?? Promise.resolve(),
  });
  api.tabs.onUpdated?.addListener((tabId, info) => {
    if (info.status === 'loading') pageStart.set(tabId, Date.now());
    if (info.status === 'complete') poller.request();
  });
  // Matches for a closed tab may still be polled, so its engine blocks stay until pruned.
  api.tabs.onRemoved?.addListener((tabId) => pageStart.delete(tabId));
  setInterval(() => {
    engineBlocks?.prune(Date.now());
    saveEngineBlocks();
  }, 60_000);
  poller.request();
}

const configRepo = new ConfigRepository(browserStorageArea(api.storage.local));
startBackground({
  onActivity: (log) => {
    activityLog = log;
  },
  startedAt: STARTED_AT,
  toolbar,
  api,
  target,
  config: configRepo,
  env,
  backend,
  stats,
  cosmetics,
  ...(urlSkip ? { urlSkip } : {}),
  forget,
  passwords,
  https,
  lists: { manager: listManager, bundledInfo },
  logger,
  blocked,
  dnsCheck,
  simulateRules,
  // Download checks: is the download host on an enabled threat list?
  threatList: async (host) => {
    const { config } = await configRepo.load();
    const { page } = await dnsCheck(host, config);
    const id = page.outcome === 'blocked' ? (page.reason?.listId ?? null) : null;
    return id !== null && listCategory(id) === 'security' ? id : null;
  },
  pages,
});
