import { memoryStorageArea } from '@noad/browser-adapters';
import {
  PAGE_DOMAINS_PER_TAB,
  RECENT_BLOCKS_PER_TAB,
  STATS_DOMAINS_PER_DAY,
  STATS_RETENTION_DAYS,
  sumCounts,
} from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { STATS_KEY, StatsRecorder, TAB_STATS_KEY, addDays, localDate } from './stats.ts';

const DAY = 86_400_000;
const T0 = new Date(2026, 11, 15, 12).getTime();

function setup(initial: Record<string, unknown> = {}) {
  let now = T0;
  const local = memoryStorageArea(initial);
  const session = memoryStorageArea();
  const badges: [number, number][] = [];
  const rec = new StatsRecorder({
    local,
    session,
    now: () => now,
    flushDelayMs: 1_000_000,
    onTabCount: (tab, n) => badges.push([tab, n]),
  });
  return { rec, local, session, badges, advance: (ms: number) => (now += ms) };
}

describe('StatsRecorder', () => {
  it('counts per page, per day and in total, and reports the top domain', async () => {
    const { rec, badges } = setup();
    rec.record({ tabId: 1, category: 'ads', domain: 'doubleclick.net' });
    rec.record({ tabId: 1, category: 'trackers', domain: 'google-analytics.com' });
    rec.record({ tabId: 1, category: 'ads', domain: 'doubleclick.net' });
    rec.record({ tabId: 2, category: 'other', domain: null });
    expect(badges.at(-2)).toEqual([1, 3]);
    const s = await rec.summary(1);
    expect(s.page).toEqual({ ads: 2, trackers: 1, threats: 0, other: 0 });
    expect(s.today).toEqual({ ads: 2, trackers: 1, threats: 0, other: 1 });
    expect(sumCounts(s.total)).toBe(4);
    expect(s.topDomain).toEqual({ domain: 'doubleclick.net', count: 2 });
    expect(s.last7).toHaveLength(7);
    expect(s.last7.at(-1)).toEqual({ date: localDate(T0), blocked: 4 });
    expect((await rec.summary()).page).toBeNull();
  });

  it('follows the retention setting: longer keeps more days, shorter deletes older ones', async () => {
    const { rec, local, advance } = setup();
    await rec.setRetention(90);
    rec.record({ tabId: 1, category: 'ads', domain: 'a.example' });
    advance(60 * DAY);
    rec.record({ tabId: 1, category: 'ads', domain: 'b.example' });
    let o = await rec.overview();
    expect(o.retentionDays).toBe(90);
    expect(o.days).toHaveLength(90);
    expect(
      sumCounts(
        o.days.reduce((a, d) => ({ ads: a.ads + d.ads, trackers: 0, threats: 0, other: 0 }), {
          ads: 0,
          trackers: 0,
          threats: 0,
          other: 0,
        }),
      ),
    ).toBe(2);
    await rec.setRetention(7);
    o = await rec.overview();
    expect(o.days).toHaveLength(7);
    expect(((await local.get(STATS_KEY)) as { days: unknown[] }).days).toHaveLength(1);
    expect(sumCounts(o.total)).toBe(2); // the running total stays
  });

  it('resets a page counter on navigation and clears the badge', async () => {
    const { rec, badges } = setup();
    rec.record({ tabId: 7, category: 'ads', domain: 'a.example' });
    rec.resetTab(7);
    expect(badges.at(-1)).toEqual([7, 0]);
    expect((await rec.summary(7)).page).toEqual({ ads: 0, trackers: 0, threats: 0, other: 0 });
    expect((await rec.summary(7)).today.ads).toBe(1);
  });

  it('keeps the latest blocks per tab for the live feed, newest first, capped', async () => {
    const { rec, advance } = setup();
    for (let i = 0; i < RECENT_BLOCKS_PER_TAB + 5; i++) {
      rec.record({ tabId: 3, category: 'trackers', domain: `t${i}.example`, list: 'easyprivacy' });
      advance(10);
    }
    rec.record({ tabId: 4, category: 'ads', domain: 'other.example' });
    const recent = (await rec.summary(3)).recent;
    expect(recent).toHaveLength(RECENT_BLOCKS_PER_TAB);
    expect(recent[0]).toMatchObject({ domain: `t${RECENT_BLOCKS_PER_TAB + 4}.example`, list: 'easyprivacy' });
    expect(recent[0]!.at).toBeGreaterThan(recent[1]!.at);
    expect((await rec.summary()).recent).toEqual([]);
    rec.resetTab(3);
    expect((await rec.summary(3)).recent).toEqual([]);
    expect((await rec.summary(4)).recent).toMatchObject([{ domain: 'other.example', list: null }]);
  });

  it('counts blocked domains per page, most blocked first; unknown domains apart', async () => {
    const { rec } = setup();
    rec.record({ tabId: 5, category: 'ads', domain: 'a.example' });
    rec.record({ tabId: 5, category: 'trackers', domain: 'b.example' });
    rec.record({ tabId: 5, category: 'trackers', domain: 'b.example' });
    rec.record({ tabId: 5, category: 'ads', domain: null });
    const s = await rec.summary(5);
    expect(s.pageDomains).toEqual([
      { domain: 'b.example', count: 2, category: 'trackers' },
      { domain: 'a.example', count: 1, category: 'ads' },
    ]);
    expect(s.pageUnlisted).toBe(1);
    for (let i = 0; i < PAGE_DOMAINS_PER_TAB + 3; i++)
      rec.record({ tabId: 6, category: 'ads', domain: `d${i}.example` });
    const big = await rec.summary(6);
    expect(big.pageDomains).toHaveLength(PAGE_DOMAINS_PER_TAB);
    expect(big.pageUnlisted).toBe(3);
    rec.resetTab(5);
    expect((await rec.summary(5)).pageDomains).toEqual([]);
  });

  it('keeps 30 days, zero-fills the overview and keeps the running total', async () => {
    const { rec, advance } = setup();
    for (let i = 0; i < 40; i++) {
      rec.record({ tabId: -1, category: 'trackers', domain: `d${i}.example` });
      advance(DAY);
    }
    rec.record({ tabId: -1, category: 'ads', domain: 'today.example' });
    const o = await rec.overview();
    expect(o.days).toHaveLength(STATS_RETENTION_DAYS);
    expect(o.days.at(-1)).toMatchObject({ ads: 1, trackers: 0 });
    expect(o.days.reduce((n, d) => n + d.trackers, 0)).toBe(STATS_RETENTION_DAYS - 1);
    expect(o.total).toEqual({ ads: 1, trackers: 40, threats: 0, other: 0 });
    expect(o.topDomains).toHaveLength(10);
  });

  it('caps the domains kept per day', async () => {
    const { rec, local } = setup();
    rec.record({ tabId: -1, category: 'ads', domain: 'big.example' });
    rec.record({ tabId: -1, category: 'ads', domain: 'big.example' });
    for (let i = 0; i <= STATS_DOMAINS_PER_DAY * 2; i++) {
      rec.record({ tabId: -1, category: 'ads', domain: `d${i}.example` });
    }
    await rec.flush();
    const stored = (await local.get<{ days: { domains: Record<string, number> }[] }>(STATS_KEY))!;
    const domains = stored.days[0]!.domains;
    expect(Object.keys(domains).length).toBeLessThanOrEqual(STATS_DOMAINS_PER_DAY + 1);
    expect(domains['big.example']).toBe(2);
  });

  it('persists, reloads, and restores page counters from session storage', async () => {
    const { rec, local, session } = setup();
    rec.record({ tabId: 3, category: 'ads', domain: 'x.example' });
    await rec.flush();
    const again = new StatsRecorder({ local, session, now: () => T0 });
    const s = await again.summary(3);
    expect(s.page).toEqual({ ads: 1, trackers: 0, threats: 0, other: 0 });
    expect(s.today.ads).toBe(1);
    expect(await session.get(TAB_STATS_KEY)).toEqual({ 3: { ads: 1, trackers: 0, threats: 0, other: 0 } });
  });

  it('counts threats, and reads counts stored before the threats bucket existed', async () => {
    const day = { date: localDate(T0), ads: 2, trackers: 1, other: 0, domains: {} };
    const { rec } = setup({
      [STATS_KEY]: { schemaVersion: 1, since: T0, total: { ads: 2, trackers: 1, other: 0 }, days: [day] },
    });
    rec.record({ tabId: 5, category: 'threats', domain: 'malware.example' });
    const s = await rec.summary(5);
    expect(s.page).toEqual({ ads: 0, trackers: 0, threats: 1, other: 0 });
    expect(s.today).toEqual({ ads: 2, trackers: 1, threats: 1, other: 0 });
    expect(s.total.threats).toBe(1);
  });

  it('starts over from unreadable data instead of failing', async () => {
    const { rec } = setup({ [STATS_KEY]: { schemaVersion: 1, days: 'nope' } });
    rec.record({ tabId: -1, category: 'other', domain: '__proto__' });
    const s = await rec.summary();
    expect(s.today.other).toBe(1);
    expect(s.topDomain).toBeNull();
  });

  it('clears everything', async () => {
    const { rec, badges } = setup();
    rec.record({ tabId: 4, category: 'ads', domain: 'x.example' });
    const o = await rec.clear();
    expect(sumCounts(o.total)).toBe(0);
    expect(badges.at(-1)).toEqual([4, 0]);
    expect((await rec.summary(4)).page).toEqual({ ads: 0, trackers: 0, threats: 0, other: 0 });
  });

  it('does calendar arithmetic across month ends', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('counts blocks per list and tracker domains', async () => {
    const { rec } = setup();
    rec.record({ tabId: 1, category: 'ads', domain: 'ads.example', list: 'easylist' });
    rec.record({ tabId: 1, category: 'trackers', domain: 'track.example', list: 'easyprivacy' });
    rec.record({ tabId: 1, category: 'trackers', domain: 'track.example', list: 'easyprivacy' });
    rec.record({ tabId: 1, category: 'other', domain: null, list: '__proto__' });
    const d = await rec.details();
    expect(d.lists).toEqual([
      { list: 'easyprivacy', count: 2 },
      { list: 'easylist', count: 1 },
    ]);
    expect(d.topTrackers).toEqual([{ domain: 'track.example', count: 2 }]);
    expect(d.siteBreakdown).toBe(false);
  });

  it('keeps sites only while the per-site breakdown is on, and deletes them when it is turned off', async () => {
    const { rec, local } = setup();
    rec.record({ tabId: 1, category: 'trackers', domain: 't.example', site: 'news.example' });
    expect((await rec.graph()).nodes).toEqual([]);
    await rec.setSiteBreakdown(true);
    for (const site of ['a.example', 'b.example', 'c.example']) {
      rec.record({ tabId: 1, category: 'trackers', domain: 't1.example', site });
      rec.record({ tabId: 1, category: 'trackers', domain: 't2.example', site });
    }
    rec.record({ tabId: 1, category: 'ads', domain: 'a.example', site: 'a.example' }); // first party: no edge
    const g = await rec.graph();
    expect(g.siteBreakdown).toBe(true);
    expect(
      g.nodes
        .filter((n) => n.kind === 'site')
        .map((n) => n.id)
        .sort(),
    ).toEqual(['a.example', 'b.example', 'c.example']);
    expect(g.edges.filter((e) => e.kind === 'observed')).toHaveLength(6);
    expect(g.edges.filter((e) => e.kind === 'inferred')).toEqual([
      { source: 't1.example', target: 't2.example', count: 3, kind: 'inferred' },
    ]);
    await rec.flush();
    expect(JSON.stringify(await local.get(STATS_KEY))).toContain('b.example');
    await rec.setSiteBreakdown(false);
    expect((await rec.graph()).nodes).toEqual([]);
    expect(JSON.stringify(await local.get(STATS_KEY))).not.toContain('b.example');
  });

  it('reads stores written before Phase 8', async () => {
    const date = localDate(T0);
    const { rec } = setup({
      [STATS_KEY]: {
        schemaVersion: 1,
        since: T0,
        total: { ads: 1, trackers: 0, threats: 0, other: 0 },
        days: [{ date, ads: 1, trackers: 0, threats: 0, other: 0, domains: { 'x.example': 1 } }],
      },
    });
    const d = await rec.details();
    expect(d.lists).toEqual([]);
    expect(d.topDomains).toEqual([{ domain: 'x.example', count: 1 }]);
  });
});
