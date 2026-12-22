/**
 * "Loaded on this page" (popup → Stats): the other sites a page loaded
 * resources from, read from the page's own Resource Timing entries. Blocked
 * requests have no entry, so these are the loads NoAd let through.
 *
 * The top frame's entries only (a frame's own loads are not listed), and the
 * browser keeps at most its buffer (250 entries by default; a page can raise
 * it). Needs access to the tab: site access or the popup's `activeTab`.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import type { LoadedDomain } from '@noad/shared-types';
import { analyzeHostname } from '@noad/security-engine';

/** Most domains returned. */
export const MAX_LOADED_DOMAINS = 100;

/** Runs in the page (serialised by `executeScript`): host names and counts. */
export function resourceHosts(): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of performance.getEntriesByType('resource')) {
    try {
      const u = new URL(e.name);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      counts.set(u.hostname, (counts.get(u.hostname) ?? 0) + 1);
    } catch {
      // not a URL
    }
  }
  return [...counts];
}

/** Other-site hosts from `pairs`, most loads first. */
export function thirdPartyHosts(pageHost: string, pairs: readonly [string, number][]): LoadedDomain[] {
  const site = analyzeHostname(pageHost).registrable;
  const out: LoadedDomain[] = [];
  for (const [domain, count] of pairs) {
    if (typeof domain !== 'string' || typeof count !== 'number') continue;
    if (!/^[a-z0-9.-]{1,253}$/.test(domain) || analyzeHostname(domain).registrable === site) continue;
    out.push({ domain, count });
  }
  return out
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, MAX_LOADED_DOMAINS);
}

interface Scripting {
  executeScript(d: { target: { tabId: number; frameIds: number[] }; func: () => unknown }): Promise<unknown>;
}

/** The tab's loaded third-party domains; `available: false` without access to the tab. */
export async function loadedDomains(
  api: ExtensionApi,
  tabId: number,
): Promise<{ available: boolean; domains: LoadedDomain[] }> {
  const tab = await api.tabs.get?.(tabId).catch(() => undefined);
  let host: string | null = null;
  try {
    const u = new URL(tab?.url ?? '');
    if (u.protocol === 'http:' || u.protocol === 'https:') host = u.hostname;
  } catch {
    host = null;
  }
  const scripting = api.scripting as unknown as Scripting | undefined;
  if (host === null || !scripting) return { available: false, domains: [] };
  try {
    const res = (await scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: resourceHosts,
    })) as { result?: unknown }[];
    const pairs = res[0]?.result;
    return {
      available: true,
      domains: Array.isArray(pairs) ? thirdPartyHosts(host, pairs as [string, number][]) : [],
    };
  } catch {
    return { available: false, domains: [] };
  }
}
