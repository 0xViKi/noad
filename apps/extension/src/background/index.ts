import {
  type BlockingIdIndex,
  DnrBackend,
  type EnforcementBackend,
  type UserAgentEnv,
  WebRequestBackend,
  browserStorageArea,
  getExtensionApi,
  watchDnrBlocks,
} from '@noad/browser-adapters';
import { blockCategory } from '@noad/catalog';
import { StatsRecorder, startBackground } from '@noad/core';
import { registrableDomain } from '@noad/filter-engine';
import { ConfigRepository } from '@noad/storage';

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

// Created synchronously: webRequest listeners must exist before the first await.
const target = __NOAD_TARGET__;
const backend: EnforcementBackend =
  target === 'chromium'
    ? new DnrBackend(api)
    : new WebRequestBackend({
        api,
        target,
        loadList,
        onDecision: (details, decision) => {
          if ((decision.action === 'block' || decision.action === 'redirect') && decision.decidedBy) {
            recordBlock(details.tabId, details.url, decision.decidedBy.rule.origin.listId);
          }
        },
      });
if (target === 'chromium') {
  watchDnrBlocks(api, loadBlockingIds, (r) => recordBlock(r.tabId, r.url, r.listId));
}

startBackground({
  api,
  target,
  config: new ConfigRepository(browserStorageArea(api.storage.local)),
  env,
  backend,
  stats,
});
