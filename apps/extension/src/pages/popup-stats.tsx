import { useEffect, useState, type ReactNode } from 'react';
import type { ListCount, LoadedDomain, SiteLayout, StatsSummary } from '@noad/shared-types';
import { BLOCK_CATEGORIES, sumCounts } from '@noad/shared-types';
import { SERIES, formatCount } from '@noad/ui-components';
import { listTitle } from './shared/reason.tsx';
import { WeekBars, dayName } from './popup-site.tsx';
import { rpc } from './shared/rpc.ts';
import { versusAverage } from './popup-logic.ts';

function Tile({
  label,
  value,
  sub,
  testId,
  layout,
}: {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  testId: string;
  layout: SiteLayout;
}) {
  if (layout === 'chips')
    return (
      <span
        className="bg-surface border-line inline-flex items-baseline gap-1.5 border px-2 py-1"
        data-testid={testId}
        title={typeof sub === 'string' ? sub : undefined}
      >
        <span className="text-muted text-[10px] tracking-[0.12em] uppercase">{label}</span>
        <span className="text-text font-mono text-xs font-semibold tabular-nums">{value}</span>
      </span>
    );
  if (layout === 'tiles')
    return (
      <div
        className="noad-tile chamfer-sm bg-surface border-line flex flex-col items-center gap-0.5 border px-1 py-2"
        data-testid={testId}
        title={typeof sub === 'string' ? sub : undefined}
      >
        <span className="text-text noad-tile-value font-display text-lg leading-tight tabular-nums">
          {value}
        </span>
        <span className="text-muted text-[9.5px] tracking-[0.12em] uppercase">{label}</span>
      </div>
    );
  return (
    <div
      className="noad-tile chamfer-sm bg-surface border-line border-l-volt flex flex-col gap-0.5 border border-l-2 px-2.5 py-2"
      data-testid={testId}
    >
      <span className="text-muted text-[9.5px] tracking-[0.14em] uppercase">{label}</span>
      <span className="text-text noad-tile-value font-mono text-lg leading-tight tabular-nums">{value}</span>
      <span className="text-muted truncate text-[10.5px]">{sub}</span>
    </div>
  );
}

function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <p className="flex items-baseline justify-between gap-2">
      <span className="text-muted text-[11px] tracking-wider uppercase">{children}</span>
      {aside !== undefined && <span className="text-muted text-[11px]">{aside}</span>}
    </p>
  );
}

/**
 * The Stats tab's summary: four tiles, today by kind, other sites on this
 * page, the last 7 days, the most blocked domain and the lists that blocked
 * most. Every number comes from NoAd's own counters.
 */
/** A section's box in each popup style. */
const BOX: Record<SiteLayout, string> = {
  cards: 'bg-surface border-line border p-2.5',
  tiles: 'bg-surface border-line border p-2.5',
  chips: '',
};

export function StatsOverviewPanel({
  stats,
  tabId,
  layout = 'cards',
}: {
  stats: StatsSummary;
  tabId: number | null;
  layout?: SiteLayout;
}) {
  const [lists, setLists] = useState<{ lists: ListCount[]; days: number } | null>(null);
  const [loaded, setLoaded] = useState<{ available: boolean; domains: LoadedDomain[] } | null>(null);
  useEffect(() => {
    rpc.call('stats.details').then(
      (d) => setLists({ lists: d.lists.slice(0, 3), days: d.retentionDays }),
      () => setLists(null),
    );
  }, []);
  const blockedKey = stats.pageDomains.map((d) => d.domain).join(' ');
  useEffect(() => {
    if (tabId === null) return;
    rpc.call('page.loaded', { tabId }).then(setLoaded, () => setLoaded({ available: false, domains: [] }));
  }, [tabId, blockedKey]);

  const page = stats.page === null ? null : sumCounts(stats.page);
  const today = sumCounts(stats.today);
  const week = stats.last7.reduce((n, d) => n + d.blocked, 0);
  const vs = versusAverage(stats.last7);
  const busiest = stats.last7.reduce<StatsSummary['last7'][number] | null>(
    (best, d) => (best === null || d.blocked > best.blocked ? d : best),
    null,
  );
  const blockedSites = stats.pageDomains.length;
  const otherLoaded =
    loaded?.available === true
      ? loaded.domains.filter((d) => !stats.pageDomains.some((b) => b.domain === d.domain)).length
      : null;
  const otherTotal = otherLoaded === null ? null : blockedSites + otherLoaded;

  return (
    <div className="flex flex-col gap-3" data-testid="stats-overview" data-layout={layout}>
      <div
        className={
          layout === 'cards'
            ? 'grid grid-cols-2 gap-1.5'
            : layout === 'tiles'
              ? 'grid grid-cols-4 gap-1.5'
              : 'flex flex-wrap gap-1.5'
        }
      >
        <Tile
          label={layout === 'cards' ? 'This page' : 'Page'}
          value={page === null ? '–' : formatCount(page)}
          sub={
            page === null
              ? 'not a web page'
              : `from ${blockedSites} ${blockedSites === 1 ? 'domain' : 'domains'}`
          }
          testId="tile-page"
          layout={layout}
        />
        <Tile
          label="Today"
          value={<span data-testid="today-blocked">{formatCount(today)}</span>}
          sub={
            vs === null ? (
              'no earlier days yet'
            ) : (
              <span data-testid="today-vs">
                <span className={vs > 0 ? 'text-amber' : 'text-lime'}>
                  {vs > 0 ? '+' : ''}
                  {vs}%
                </span>{' '}
                vs 6-day average
              </span>
            )
          }
          testId="tile-today"
          layout={layout}
        />
        <Tile
          label="7 days"
          value={formatCount(week)}
          sub={`${formatCount(Math.round(week / 7))} a day on average`}
          testId="tile-week"
          layout={layout}
        />
        <Tile
          label={layout === 'cards' ? 'All time' : 'All'}
          value={<span data-testid="total-blocked">{formatCount(sumCounts(stats.total))}</span>}
          sub={`since ${new Date(stats.since).toLocaleDateString()}`}
          testId="tile-total"
          layout={layout}
        />
      </div>

      <section className={`flex flex-col gap-1.5 ${BOX[layout]}`} aria-label="Today by kind">
        <Heading aside={formatCount(today)}>Today by kind</Heading>
        {layout === 'tiles' ? (
          <ul className="grid grid-cols-4 gap-1.5" data-testid="today-kinds">
            {BLOCK_CATEGORIES.map((c) => (
              <li
                key={c}
                className="bg-surface2 border-line flex flex-col items-center border border-t-2 py-1.5"
                style={{ borderTopColor: SERIES[c].color }}
              >
                <span className="text-text font-display text-sm font-semibold tabular-nums">
                  {formatCount(stats.today[c])}
                </span>
                <span className="text-muted text-[9.5px] tracking-[0.1em] uppercase">{SERIES[c].label}</span>
              </li>
            ))}
          </ul>
        ) : today === 0 ? (
          <p className="text-muted text-xs">Nothing blocked today yet.</p>
        ) : (
          <>
            <div
              className="flex h-2.5 gap-[2px]"
              role="img"
              aria-label={BLOCK_CATEGORIES.map((c) => `${SERIES[c].label} ${stats.today[c]}`).join(', ')}
              data-testid="today-kinds"
            >
              {BLOCK_CATEGORIES.filter((c) => stats.today[c] > 0).map((c) => (
                <span key={c} className={SERIES[c].className} style={{ flex: stats.today[c] }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-3 text-[11px]">
              {BLOCK_CATEGORIES.map((c) => (
                <li key={c} className="flex items-center gap-1">
                  <span aria-hidden="true" className={`inline-block size-1.5 ${SERIES[c].className}`} />
                  <span className="text-muted">{SERIES[c].label}</span>
                  <span className="text-text font-semibold tabular-nums">{formatCount(stats.today[c])}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {page !== null && otherTotal !== null && otherTotal > 0 && (
        <section
          className={`flex flex-col gap-1.5 ${BOX[layout]}`}
          aria-label="Other sites on this page"
          data-testid="other-sites"
        >
          <Heading aside={`${blockedSites} of ${otherTotal} blocked`}>Other sites on this page</Heading>
          <div
            className="bg-surface2 h-2.5"
            role="img"
            aria-label={`${blockedSites} of ${otherTotal} other sites blocked`}
          >
            <span
              className="bg-magenta block h-full"
              style={{ width: `${(blockedSites / otherTotal) * 100}%` }}
            />
          </div>
          <p className={`text-muted text-[11px] ${layout === 'chips' ? 'sr-only' : ''}`}>
            The page loaded from {otherTotal} other {otherTotal === 1 ? 'site' : 'sites'}; NoAd blocked{' '}
            {blockedSites}.
          </p>
        </section>
      )}

      <section className={`flex flex-col gap-1.5 ${BOX[layout]}`} aria-label="Last 7 days">
        <Heading
          aside={
            busiest && busiest.blocked > 0
              ? `busiest: ${dayName(busiest.date)} ${formatCount(busiest.blocked)}`
              : undefined
          }
        >
          Last 7 days
        </Heading>
        <WeekBars days={stats.last7} height={layout === 'chips' ? 18 : 34} labels={layout !== 'chips'} />
      </section>

      <p className={`flex justify-between gap-3 text-xs ${BOX[layout]}`} data-testid="top-domain">
        <span className="text-muted shrink-0">Most blocked · 7 days</span>
        <span className="text-text truncate font-mono">{stats.topDomain?.domain ?? 'none yet'}</span>
        {stats.topDomain && (
          <span className="text-muted font-mono">{formatCount(stats.topDomain.count)}</span>
        )}
      </p>

      {lists !== null && lists.lists.length > 0 && (
        <section
          className={`flex flex-col gap-1 ${BOX[layout]}`}
          aria-label="Lists that blocked most"
          data-testid="top-lists"
        >
          <Heading aside={`${lists.days} days`}>Lists that blocked most</Heading>
          <ul className="flex flex-col gap-1">
            {lists.lists.map((l) => {
              const max = lists.lists[0]!.count || 1;
              return (
                <li key={l.list} className="grid grid-cols-[1fr_auto] items-center gap-x-2 text-xs">
                  <span className="text-text truncate">{listTitle(l.list) ?? l.list}</span>
                  <span className="text-muted font-mono tabular-nums">{formatCount(l.count)}</span>
                  <span className="bg-surface2 col-span-2 h-1">
                    <span className="bg-cyan block h-full" style={{ width: `${(l.count / max) * 100}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
