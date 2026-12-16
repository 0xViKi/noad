import * as v from 'valibot';

/**
 * Blocking statistics (ADR-0007): aggregates only, no URLs, no page history.
 * A day keeps counts per category plus the blocked *registrable domains*
 * (e.g. `doubleclick.net`), capped, so "top blocked domain" can be shown.
 */
export const BLOCK_CATEGORIES = ['ads', 'trackers', 'threats', 'other'] as const;
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];
export type Counts = Record<BlockCategory, number>;

export const STATS_RETENTION_DAYS = 30;
/** Domains kept per day; once a day holds twice this many, the smallest are dropped. */
export const STATS_DOMAINS_PER_DAY = 200;
/** Serialised size above which per-domain detail is dropped, oldest day first. */
export const STATS_MAX_BYTES = 512 * 1024;

const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
/** Added in Phase 6; stores written before it have none. */
const ThreatCount = v.optional(Count, 0);

export const CountsSchema = v.object({ ads: Count, trackers: Count, threats: ThreatCount, other: Count });

export const StatsDaySchema = v.object({
  date: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/)),
  ads: Count,
  trackers: Count,
  threats: ThreatCount,
  other: Count,
  domains: v.record(v.pipe(v.string(), v.maxLength(253)), Count),
});
export type StatsDay = v.InferOutput<typeof StatsDaySchema>;

export const StatsStoreSchema = v.object({
  schemaVersion: v.literal(1),
  /** When counting started (first install or last clear), epoch ms. */
  since: v.number(),
  /** Every block since `since`, including days already trimmed away. */
  total: CountsSchema,
  /** Oldest first, at most STATS_RETENTION_DAYS. */
  days: v.pipe(v.array(StatsDaySchema), v.maxLength(STATS_RETENTION_DAYS + 1)),
});
export type StatsStore = v.InferOutput<typeof StatsStoreSchema>;

export interface DomainCount {
  domain: string;
  count: number;
}

/** What the popup shows. */
export interface StatsSummary {
  /** Blocked on the given tab since its last page load; null without a tab. */
  page: Counts | null;
  today: Counts;
  total: Counts;
  since: number;
  /** The last 7 days, oldest first, today last. */
  last7: { date: string; blocked: number }[];
  /** Most blocked domain over the last 7 days. */
  topDomain: DomainCount | null;
}

/** What the dashboard Overview shows. */
export interface StatsOverview {
  /** The last STATS_RETENTION_DAYS days, oldest first, zero-filled. */
  days: ({ date: string } & Counts)[];
  total: Counts;
  since: number;
  /** Top 10 over the retained days. */
  topDomains: DomainCount[];
  retentionDays: number;
  /** Size of the stored aggregates. */
  bytes: number;
}

export const sumCounts = (c: Counts): number => c.ads + c.trackers + c.threats + c.other;
export const zeroCounts = (): Counts => ({ ads: 0, trackers: 0, threats: 0, other: 0 });

/** Validates stored aggregates; null when absent or unreadable (stats then restart from zero). */
export function parseStatsStore(raw: unknown): StatsStore | null {
  const r = v.safeParse(StatsStoreSchema, raw);
  return r.success ? r.output : null;
}

const TabCountsSchema = v.record(v.pipe(v.string(), v.regex(/^\d{1,10}$/)), CountsSchema);

/** Validates the per-tab counters mirrored to session storage. */
export function parseTabCounts(raw: unknown): Record<string, Counts> | null {
  const r = v.safeParse(TabCountsSchema, raw);
  return r.success ? r.output : null;
}
