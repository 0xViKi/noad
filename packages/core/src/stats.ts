import type { KeyValueArea } from '@noad/browser-adapters';
import {
  PAGE_DOMAINS_PER_TAB,
  RECENT_BLOCKS_PER_TAB,
  STATS_DOMAINS_PER_DAY,
  STATS_MAX_BYTES,
  STATS_RETENTION_DAYS,
  parseStatsStore,
  parseTabCounts,
  sumCounts,
  zeroCounts,
  type BlockCategory,
  type Counts,
  type DomainCount,
  type StatsDay,
  type StatsDetails,
  type StatsOverview,
  type TrackerGraph,
  type StatsStore,
  type StatsSummary,
  type RecentBlock,
  type PageDomain,
} from '@noad/shared-types';

export const STATS_KEY = 'stats';
export const TAB_STATS_KEY = 'tabStats';

export interface BlockEvent {
  tabId: number;
  category: BlockCategory;
  /** Registrable domain of the blocked request, or null when unknown. */
  domain: string | null;
  /** The list whose rule blocked it (catalogue id, custom list id, or a NoAd source). */
  list?: string | null;
  /** Registrable domain of the page (top frame), or null when unknown. */
  site?: string | null;
}

/** Per-site breakdown limits (only kept while the user has it on). */
export const STATS_SITES_PER_DAY = 200;
export const STATS_DOMAINS_PER_SITE = 40;
/** Graph size limits. */
export const GRAPH_MAX_SITES = 30;
export const GRAPH_MAX_TRACKERS = 40;

export interface StatsRecorderDeps {
  local: KeyValueArea;
  /** Mirrors per-tab counters so they survive a service-worker restart. */
  session?: KeyValueArea | null;
  now?: () => number;
  flushDelayMs?: number;
  /** Called whenever a tab's page counter changes (the toolbar badge). */
  onTabCount?: (tabId: number, blocked: number) => void;
}

/** `YYYY-MM-DD` in local time: days follow the user's clock. */
export function localDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Calendar arithmetic on `YYYY-MM-DD` keys. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

const emptyStore = (now: number): StatsStore => ({
  schemaVersion: 1,
  since: now,
  total: zeroCounts(),
  days: [],
});

/** Adds one to `rec[key]`; `__proto__` would hit the prototype setter on a plain object. */
function bump(rec: Record<string, number>, key: string): void {
  if (key === '__proto__') return;
  rec[key] = (Object.hasOwn(rec, key) ? rec[key]! : 0) + 1;
}

/** Keeps the `keep` largest entries once a record holds twice that many. */
function cap(rec: Record<string, number>, keep: number): Record<string, number> {
  const keys = Object.keys(rec);
  if (keys.length <= keep * 2) return rec;
  return Object.fromEntries(
    Object.entries(rec)
      .sort((a, b) => b[1] - a[1])
      .slice(0, keep),
  );
}

function top(records: readonly Record<string, number>[], n: number): [string, number][] {
  const merged = new Map<string, number>();
  for (const rec of records)
    for (const [k, c] of Object.entries(rec)) merged.set(k, (merged.get(k) ?? 0) + c);
  return [...merged].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

function topDomains(days: readonly StatsDay[], n: number): DomainCount[] {
  const merged = new Map<string, number>();
  for (const day of days) {
    for (const [domain, count] of Object.entries(day.domains)) {
      merged.set(domain, (merged.get(domain) ?? 0) + count);
    }
  }
  return [...merged]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([domain, count]) => ({ domain, count }));
}

/**
 * Counts blocked requests: per tab (in memory, mirrored to session storage)
 * and per day (local storage, ADR-0007). Writes are debounced; recording is
 * synchronous so it can run inside a blocking webRequest listener.
 */
export class StatsRecorder {
  readonly #deps: StatsRecorderDeps;
  readonly #now: () => number;
  readonly #ready: Promise<void>;
  #store: StatsStore | null = null;
  readonly #tabs = new Map<number, Counts>();
  /** Latest blocks per tab, newest first: memory only (the popup's live feed). */
  readonly #recent = new Map<number, RecentBlock[]>();
  /** Blocked domains per tab (the popup's list): memory only. */
  readonly #domains = new Map<number, { byDomain: Map<string, PageDomain>; unlisted: number }>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #dirtyLocal = false;
  #dirtySession = false;
  #siteBreakdown = false;
  #retention = STATS_RETENTION_DAYS;

  constructor(deps: StatsRecorderDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
    this.#ready = this.#load();
  }

  async #load(): Promise<void> {
    const raw = await this.#deps.local.get(STATS_KEY).catch(() => undefined);
    const store = parseStatsStore(raw);
    this.#store = store ?? emptyStore(this.#now());
    if (!store) this.#dirtyLocal = true;
    const session = this.#deps.session;
    if (!session) return;
    const tabs = parseTabCounts(await session.get(TAB_STATS_KEY).catch(() => undefined));
    for (const [key, saved] of Object.entries(tabs ?? {})) {
      const tabId = Number(key);
      const live = this.#tabs.get(tabId);
      // Anything recorded while loading is newer than the snapshot: add, don't replace.
      const merged = live
        ? {
            ads: live.ads + saved.ads,
            trackers: live.trackers + saved.trackers,
            threats: live.threats + saved.threats,
            other: live.other + saved.other,
          }
        : { ...saved };
      this.#tabs.set(tabId, merged);
    }
  }

  record(e: BlockEvent): void {
    if (e.tabId >= 0) {
      const tab = this.#tabs.get(e.tabId) ?? zeroCounts();
      tab[e.category]++;
      this.#tabs.set(e.tabId, tab);
      const recent = this.#recent.get(e.tabId) ?? [];
      recent.unshift({ at: this.#now(), domain: e.domain, category: e.category, list: e.list ?? null });
      if (recent.length > RECENT_BLOCKS_PER_TAB) recent.length = RECENT_BLOCKS_PER_TAB;
      this.#recent.set(e.tabId, recent);
      const page = this.#domains.get(e.tabId) ?? { byDomain: new Map<string, PageDomain>(), unlisted: 0 };
      const known = e.domain === null ? undefined : page.byDomain.get(e.domain);
      if (known) {
        known.count++;
        known.category = e.category;
      } else if (e.domain !== null && page.byDomain.size < PAGE_DOMAINS_PER_TAB) {
        page.byDomain.set(e.domain, { domain: e.domain, count: 1, category: e.category });
      } else page.unlisted++;
      this.#domains.set(e.tabId, page);
      this.#dirtySession = true;
      this.#deps.onTabCount?.(e.tabId, sumCounts(tab));
    }
    // Stamp now: an event queued behind the initial load still counts on its own day.
    const at = this.#now();
    if (this.#store) this.#apply(e, at);
    else void this.#ready.then(() => this.#apply(e, at));
    this.#schedule();
  }

  /** A new page started loading in the tab. */
  resetTab(tabId: number): void {
    this.#recent.delete(tabId);
    this.#domains.delete(tabId);
    if (!this.#tabs.delete(tabId)) return;
    this.#dirtySession = true;
    this.#deps.onTabCount?.(tabId, 0);
    this.#schedule();
  }

  removeTab(tabId: number): void {
    this.#recent.delete(tabId);
    this.#domains.delete(tabId);
    if (this.#tabs.delete(tabId)) {
      this.#dirtySession = true;
      this.#schedule();
    }
  }

  page(tabId: number): Counts {
    return { ...(this.#tabs.get(tabId) ?? zeroCounts()) };
  }

  async summary(tabId?: number): Promise<StatsSummary> {
    await this.#ready;
    const store = this.#current();
    const today = localDate(this.#now());
    const byDate = new Map(store.days.map((d) => [d.date, d]));
    const last7 = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      const day = byDate.get(date);
      return { date, blocked: day ? sumCounts(day) : 0 };
    });
    const week = store.days.filter((d) => d.date > addDays(today, -7));
    const todayDay = byDate.get(today);
    return {
      page: tabId === undefined ? null : this.page(tabId),
      recent: tabId === undefined ? [] : (this.#recent.get(tabId) ?? []).map((r) => ({ ...r })),
      pageDomains:
        tabId === undefined
          ? []
          : [...(this.#domains.get(tabId)?.byDomain.values() ?? [])]
              .map((d) => ({ ...d }))
              .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain)),
      pageUnlisted: tabId === undefined ? 0 : (this.#domains.get(tabId)?.unlisted ?? 0),
      today: todayDay
        ? { ads: todayDay.ads, trackers: todayDay.trackers, threats: todayDay.threats, other: todayDay.other }
        : zeroCounts(),
      total: { ...store.total },
      since: store.since,
      last7,
      topDomain: topDomains(week, 1)[0] ?? null,
    };
  }

  async overview(): Promise<StatsOverview> {
    await this.#ready;
    const store = this.#current();
    const today = localDate(this.#now());
    const byDate = new Map(store.days.map((d) => [d.date, d]));
    const days = Array.from({ length: this.#retention }, (_, i) => {
      const date = addDays(today, i - (this.#retention - 1));
      const day = byDate.get(date);
      return {
        date,
        ads: day?.ads ?? 0,
        trackers: day?.trackers ?? 0,
        threats: day?.threats ?? 0,
        other: day?.other ?? 0,
      };
    });
    return {
      days,
      total: { ...store.total },
      since: store.since,
      topDomains: topDomains(store.days, 10),
      retentionDays: this.#retention,
      bytes: JSON.stringify(store).length,
    };
  }

  /**
   * Turns the per-site breakdown on or off. Off deletes what was kept, so no
   * record of visited sites stays behind.
   */
  /** Days of statistics kept (Settings). Shortening it deletes the older days at once. */
  async setRetention(days: number): Promise<void> {
    const next = Math.max(1, Math.min(365, Math.floor(days)));
    if (next === this.#retention) return;
    const shorter = next < this.#retention;
    this.#retention = next;
    if (!shorter) return;
    await this.#ready;
    const store = this.#current();
    const cutoff = addDays(localDate(this.#now()), -next);
    const kept = store.days.filter((d) => d.date > cutoff);
    if (kept.length === store.days.length) return;
    store.days = kept;
    this.#dirtyLocal = true;
    await this.flush();
  }

  async setSiteBreakdown(on: boolean): Promise<void> {
    this.#siteBreakdown = on;
    if (on) return;
    await this.#ready;
    let changed = false;
    for (const day of this.#current().days) {
      if (Object.keys(day.sites).length > 0) {
        day.sites = {};
        changed = true;
      }
    }
    if (changed) {
      this.#dirtyLocal = true;
      await this.flush();
    }
  }

  async details(): Promise<StatsDetails> {
    const overview = await this.overview();
    const days = this.#current().days;
    return {
      ...overview,
      lists: top(
        days.map((d) => d.lists),
        50,
      ).map(([list, count]) => ({ list, count })),
      topTrackers: top(
        days.map((d) => d.trackerDomains),
        10,
      ).map(([domain, count]) => ({ domain, count })),
      siteBreakdown: this.#siteBreakdown,
    };
  }

  /**
   * Sites and the domains blocked on them (observed), plus pairs of trackers
   * found on mostly the same sites (inferred: Jaccard similarity of their
   * site sets ≥ 0.5 over at least 2 shared sites).
   */
  async graph(): Promise<TrackerGraph> {
    await this.#ready;
    const pairs = new Map<string, Map<string, number>>();
    for (const day of this.#current().days) {
      for (const [site, domains] of Object.entries(day.sites)) {
        const m = pairs.get(site) ?? new Map<string, number>();
        for (const [d, c] of Object.entries(domains)) if (d !== site) m.set(d, (m.get(d) ?? 0) + c);
        pairs.set(site, m);
      }
    }
    const siteTotals = [...pairs].map(
      ([site, m]) => [site, [...m.values()].reduce((a, b) => a + b, 0)] as const,
    );
    siteTotals.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const sites = siteTotals.slice(0, GRAPH_MAX_SITES);
    const trackerTotals = new Map<string, number>();
    const trackerSites = new Map<string, Set<string>>();
    for (const [site] of sites) {
      for (const [d, c] of pairs.get(site)!) {
        trackerTotals.set(d, (trackerTotals.get(d) ?? 0) + c);
        trackerSites.set(d, (trackerSites.get(d) ?? new Set()).add(site));
      }
    }
    const trackers = [...trackerTotals]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, GRAPH_MAX_TRACKERS);
    const kept = new Set(trackers.map(([d]) => d));
    const edges: TrackerGraph['edges'] = [];
    for (const [site] of sites) {
      for (const [d, c] of pairs.get(site)!)
        if (kept.has(d)) edges.push({ source: site, target: d, count: c, kind: 'observed' });
    }
    for (let i = 0; i < trackers.length; i++) {
      for (let j = i + 1; j < trackers.length; j++) {
        const a = trackerSites.get(trackers[i]![0])!;
        const b = trackerSites.get(trackers[j]![0])!;
        let shared = 0;
        for (const s of a) if (b.has(s)) shared++;
        const union = a.size + b.size - shared;
        if (shared >= 2 && shared / union >= 0.5) {
          edges.push({ source: trackers[i]![0], target: trackers[j]![0], count: shared, kind: 'inferred' });
        }
      }
    }
    return {
      siteBreakdown: this.#siteBreakdown,
      nodes: [
        ...sites.map(([id, count]) => ({ id, kind: 'site' as const, count })),
        ...trackers
          .filter(([d]) => !sites.some(([s]) => s === d))
          .map(([id, count]) => ({ id, kind: 'tracker' as const, count })),
      ],
      edges,
      truncated: siteTotals.length > sites.length || trackerTotals.size > trackers.length,
    };
  }

  /** Forgets every aggregate and page counter. */
  async clear(): Promise<StatsOverview> {
    await this.#ready;
    this.#store = emptyStore(this.#now());
    for (const tabId of this.#tabs.keys()) this.#deps.onTabCount?.(tabId, 0);
    this.#tabs.clear();
    this.#dirtyLocal = true;
    this.#dirtySession = true;
    await this.flush();
    return this.overview();
  }

  /** Writes pending changes now. */
  async flush(): Promise<void> {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    await this.#ready;
    const writes: Promise<void>[] = [];
    if (this.#dirtyLocal) {
      this.#dirtyLocal = false;
      writes.push(this.#deps.local.set(STATS_KEY, this.#fitBudget(this.#current())));
    }
    if (this.#dirtySession && this.#deps.session) {
      this.#dirtySession = false;
      writes.push(this.#deps.session.set(TAB_STATS_KEY, Object.fromEntries(this.#tabs)));
    }
    await Promise.all(writes);
  }

  #schedule(): void {
    if (this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.flush().catch(() => undefined);
    }, this.#deps.flushDelayMs ?? 2000);
  }

  #apply(e: BlockEvent, at: number): void {
    const store = this.#current();
    store.total[e.category]++;
    this.#dirtyLocal = true;
    const day = this.#day(store, localDate(at));
    if (!day) return; // older than retention
    day[e.category]++;
    if (e.list) {
      bump(day.lists, e.list);
      day.lists = cap(day.lists, STATS_DOMAINS_PER_DAY);
    }
    if (e.domain !== null) {
      bump(day.domains, e.domain);
      day.domains = cap(day.domains, STATS_DOMAINS_PER_DAY);
      if (e.category === 'trackers') {
        bump(day.trackerDomains, e.domain);
        day.trackerDomains = cap(day.trackerDomains, STATS_DOMAINS_PER_DAY);
      }
      if (this.#siteBreakdown && e.site && e.site !== '__proto__') {
        const per = Object.hasOwn(day.sites, e.site) ? day.sites[e.site]! : {};
        bump(per, e.domain);
        day.sites[e.site] = cap(per, STATS_DOMAINS_PER_SITE);
        day.sites = pruneSites(day.sites);
      }
    }
    this.#dirtyLocal = true;
  }

  #current(): StatsStore {
    if (!this.#store) throw new Error('Statistics are not loaded yet.');
    return this.#store;
  }

  /** The bucket for `date`, created if needed; drops days past retention. Null if `date` is too old. */
  #day(store: StatsStore, date: string): StatsDay | null {
    const last = store.days.at(-1);
    if (last?.date === date) return last;
    const existing = store.days.find((d) => d.date === date);
    if (existing) return existing;
    const newest = last && last.date > date ? last.date : date;
    const cutoff = addDays(newest, -this.#retention);
    if (date <= cutoff) return null;
    const day: StatsDay = { date, ...zeroCounts(), domains: {}, lists: {}, trackerDomains: {}, sites: {} };
    store.days = [...store.days.filter((d) => d.date > cutoff), day].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
    return day;
  }

  /** Drops detail, oldest day first (per-site first, then per-domain), until the store fits STATS_MAX_BYTES. */
  #fitBudget(store: StatsStore): StatsStore {
    let size = JSON.stringify(store).length;
    for (const key of ['sites', 'trackerDomains', 'domains'] as const) {
      for (const day of store.days) {
        if (size <= STATS_MAX_BYTES) return store;
        const before = JSON.stringify(day[key]).length;
        day[key] = {};
        size -= before - 2;
      }
    }
    return store;
  }
}

/** Keeps the STATS_SITES_PER_DAY sites with the most blocks once a day holds twice that many. */
function pruneSites(sites: Record<string, Record<string, number>>): Record<string, Record<string, number>> {
  const entries = Object.entries(sites);
  if (entries.length <= STATS_SITES_PER_DAY * 2) return sites;
  const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
  return Object.fromEntries(entries.sort((a, b) => total(b[1]) - total(a[1])).slice(0, STATS_SITES_PER_DAY));
}
