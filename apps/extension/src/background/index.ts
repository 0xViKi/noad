import {
  type BlockingIdIndex,
  DnrBackend,
  DnrBlockPoller,
  RecentEngineBlocks,
  type EnforcementBackend,
  LayeredBackend,
  type UserAgentEnv,
  WebRequestBackend,
  browserStorageArea,
  getExtensionApi,
  watchDnrBlocks,
} from '@noad/browser-adapters';
import { AGGRESSIVE_RULES, blockCategory } from '@noad/catalog';
import { StatsRecorder, startBackground } from '@noad/core';
import { registrableDomain } from '@noad/filter-engine';
import { ConfigRepository, IdbBlobStore } from '@noad/storage';

const api = getExtensionApi();
const uaData = (navigator as Navigator & { userAgentData?: { brands?: UserAgentEnv['brands'] } })
  .userAgentData;
const env: UserAgentEnv = uaData?.brands
  ? { userAgent: navigator.userAgent, brands: uaData.brands }
  : { userAgent: navigator.userAgent };

async function loadList(id: string): Promise<string> {
  const res = await fetch(api.runtime.getURL(`lists/${id}.txt`));
  if (!res.ok) throw new Error(`Bundled list "${id}" is missing (HTTP ${res.status}).`);
  return res.text();
}

/** Bundled list hashes from lists.lock.json, read once. */
let lockHashes: Promise<Map<string, string>> | null = null;
async function listVersion(id: string): Promise<string> {
  lockHashes ??= fetch(api.runtime.getURL('lists.lock.json'))
    .then((r) => r.json() as Promise<{ id: string; sha256: string }[]>)
    .then((entries) => new Map(entries.map((e) => [e.id, e.sha256])));
  // The engine build id makes a parser or engine change invalidate every cached segment.
  if (id === AGGRESSIVE_RULES.id) return __NOAD_ENGINE_BUILD__;
  const sha = (await lockHashes).get(id);
  if (sha === undefined) throw new Error(`No version for list "${id}".`);
  return `${__NOAD_ENGINE_BUILD__}:${sha}`;
}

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
function engineBackend(t: 'firefox' | 'chromium-full'): WebRequestBackend {
  return new WebRequestBackend({
    api,
    target: t,
    loadList,
    listVersion,
    segmentCache: new IdbBlobStore(),
    onDecision: (details, decision) => {
      if ((decision.action === 'block' || decision.action === 'redirect') && decision.decidedBy) {
        recordBlock(details.tabId, details.url, decision.decidedBy.rule.origin.listId);
        noteEngineBlock(details.tabId, details.timeStamp ?? Date.now());
      }
    },
  });
}
const backend: EnforcementBackend =
  target === 'chromium'
    ? new DnrBackend(api)
    : target === 'chromium-full'
      ? new LayeredBackend(new DnrBackend(api), engineBackend(target))
      : engineBackend(target);

if (target === 'chromium') {
  watchDnrBlocks(api, loadBlockingIds, (r) => recordBlock(r.tabId, r.url, r.listId));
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
});
