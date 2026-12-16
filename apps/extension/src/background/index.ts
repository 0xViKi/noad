import {
  type BlockingIdIndex,
  DnrBackend,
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
  getExtensionApi,
  watchDnrBlocks,
} from '@noad/browser-adapters';
import {
  AGGRESSIVE_RULES,
  blockCategory,
  isCatalogList,
  listOfRuleset,
  trustsScriptlets,
} from '@noad/catalog';
import {
  CosmeticService,
  type DnrRuleInfo,
  RequestLogger,
  StatsRecorder,
  WithCosmetics,
  describeDnrRule,
  startBackground,
} from '@noad/core';
import { type CosmeticBundle, compileListCosmetics, emptyBundle, isBundle } from '@noad/cosmetic-engine';
import { registrableDomain } from '@noad/filter-engine';
import { ListManager, ListStore } from '@noad/filter-list-manager';
import type { DnrRule } from '@noad/rule-compiler';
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
  if (id === AGGRESSIVE_RULES.id) return __NOAD_ENGINE_BUILD__;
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
// One update per tab per frame of time: a page can block hundreds of requests.
const badgeCounts = new Map<number, number>();
let badgeTimer: ReturnType<typeof setTimeout> | null = null;
function flushBadges(): void {
  badgeTimer = null;
  for (const [tabId, n] of badgeCounts) {
    const text = n === 0 ? '' : n > 999 ? '999+' : String(n);
    void api.action?.setBadgeText({ tabId, text }).catch(() => undefined);
  }
  badgeCounts.clear();
}
void api.action?.setBadgeBackgroundColor({ color: '#ff2a6d' }).catch(() => undefined);
void api.action?.setBadgeTextColor?.({ color: '#ffffff' }).catch(() => undefined);

const stats = new StatsRecorder({
  local: browserStorageArea(api.storage.local),
  session: api.storage.session ? browserStorageArea(api.storage.session) : null,
  onTabCount: (tabId, n) => {
    badgeCounts.set(tabId, n);
    badgeTimer ??= setTimeout(flushBadges, 250);
  },
});

function recordBlock(tabId: number, url: string, listId: string): void {
  let domain: string | null = null;
  try {
    domain = registrableDomain(new URL(url).hostname);
  } catch {
    // Unparseable URL: count it without a domain.
  }
  stats.record({ tabId, category: blockCategory(listId), domain });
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
  } else {
    let rules = dnrRuleCache.get(rulesetId);
    if (!rules) {
      rules = fetch(api.runtime.getURL(`rulesets/${rulesetId}.json`))
        .then((r) => (r.ok ? (r.json() as Promise<DnrRule[]>) : []))
        .then((all) => new Map(all.map((r) => [r.id, r])));
      dnrRuleCache.set(rulesetId, rules);
    }
    rule = (await rules).get(ruleId);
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

function engineBackend(t: 'firefox' | 'chromium-full'): WebRequestBackend {
  engine = new WebRequestBackend({
    api,
    target: t,
    loadList,
    listVersion,
    segmentCache: blobs,
    onDecision: (details, decision, topHost) => {
      if ((decision.action === 'block' || decision.action === 'redirect') && decision.decidedBy) {
        recordBlock(details.tabId, details.url, decision.decidedBy.rule.origin.listId);
        noteEngineBlock(details.tabId, details.timeStamp ?? Date.now());
      }
      if (logger.capturing) logger.decision(details, decision, topHost);
    },
    onSiteBlock: (details, block, topHost) => {
      recordBlock(details.tabId, details.url, SITE_SETTINGS_LIST);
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
  if (id === AGGRESSIVE_RULES.id) return emptyBundle(id);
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
const cosmetics = new CosmeticService({ api, loadBundle, scriptletKey: __NOAD_SCRIPTLET_KEY__ });

const backend: EnforcementBackend = new WithCosmetics(
  target === 'chromium'
    ? dnrBackend!
    : target === 'chromium-full'
      ? new LayeredBackend(dnrBackend!, engineBackend(target))
      : engineBackend(target),
  cosmetics,
);

if (target === 'chromium') {
  watchDnrBlocks(
    api,
    loadBlockingIds,
    (r) => recordBlock(r.tabId, r.url, r.listId),
    (ruleId) => dnrBackend!.dynamicRuleList(ruleId),
    (info, blocking) => {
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
      stats.record({ tabId, category: blockCategory(b.listId), domain: null });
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

startBackground({
  api,
  target,
  config: new ConfigRepository(browserStorageArea(api.storage.local)),
  env,
  backend,
  stats,
  cosmetics,
  lists: { manager: listManager, bundledInfo },
  logger,
});
