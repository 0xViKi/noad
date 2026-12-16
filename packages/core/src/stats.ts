import type { KeyValueArea } from '@noad/browser-adapters';
import {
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
  type StatsOverview,
  type StatsStore,
  type StatsSummary,
} from '@noad/shared-types';

export const STATS_KEY = 'stats';
export const TAB_STATS_KEY = 'tabStats';

export interface BlockEvent {
  tabId: number;
  category: BlockCategory;
  /** Registrable domain of the blocked request, or null when unknown. */
  domain: string | null;
}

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
  #timer: ReturnType<typeof setTimeout> | null = null;
  #dirtyLocal = false;
  #dirtySession = false;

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
    if (!this.#tabs.delete(tabId)) return;
    this.#dirtySession = true;
    this.#deps.onTabCount?.(tabId, 0);
    this.#schedule();
  }

  removeTab(tabId: number): void {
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
    const days = Array.from({ length: STATS_RETENTION_DAYS }, (_, i) => {
      const date = addDays(today, i - (STATS_RETENTION_DAYS - 1));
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
      retentionDays: STATS_RETENTION_DAYS,
      bytes: JSON.stringify(store).length,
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
    // `__proto__` would hit the prototype setter on a plain object.
    if (e.domain !== null && e.domain !== '__proto__') {
      day.domains[e.domain] = (Object.hasOwn(day.domains, e.domain) ? day.domains[e.domain]! : 0) + 1;
      const keys = Object.keys(day.domains);
      if (keys.length > STATS_DOMAINS_PER_DAY * 2) {
        day.domains = Object.fromEntries(
          Object.entries(day.domains)
            .sort((a, b) => b[1] - a[1])
            .slice(0, STATS_DOMAINS_PER_DAY),
        );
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
    const cutoff = addDays(newest, -STATS_RETENTION_DAYS);
    if (date <= cutoff) return null;
    const day: StatsDay = { date, ...zeroCounts(), domains: {} };
    store.days = [...store.days.filter((d) => d.date > cutoff), day].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
    return day;
  }

  /** Drops per-domain detail, oldest day first, until the store fits STATS_MAX_BYTES. */
  #fitBudget(store: StatsStore): StatsStore {
    let size = JSON.stringify(store).length;
    for (const day of store.days) {
      if (size <= STATS_MAX_BYTES) break;
      const before = JSON.stringify(day.domains).length;
      day.domains = {};
      size -= before - 2;
    }
    return store;
  }
}
