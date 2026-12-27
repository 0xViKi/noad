/**
 * Dashboard Statistics section: blocks by category and by day, the domains
 * and trackers blocked most, how much each filter list contributed, and the
 * opt-in tracker graph (sites you visited → domains blocked on them). Every
 * number comes from NoAd's local aggregates; nothing is estimated.
 */
import { useEffect, useState } from 'react';
import type { Config, StatsDetails, TrackerGraph } from '@noad/shared-types';
import { blockCategory, generatedList, catalogEntry } from '@noad/catalog';
import {
  DailyBars,
  ForceGraph,
  Panel,
  PowerSwitch,
  RankBars,
  ShareBar,
  formatCount,
} from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A readable name for a list id the stats recorded. */
export function listName(id: string, config: Config | null): string {
  if (id === 'site-settings') return 'Your site settings';
  if (id === 'noad-popup-guard') return 'Pop-up guard';
  if (id === 'custom-myfilters') return 'My filters';
  const known = catalogEntry(id)?.title ?? generatedList(id)?.title;
  if (known) return known;
  return config?.lists.custom.find((c) => c.id === id)?.title ?? id;
}

function TrackerGraphPanel({
  details,
  config,
  onBreakdown,
  busy,
}: {
  details: StatsDetails;
  config: Config | null;
  onBreakdown: (on: boolean) => void;
  busy: boolean;
}) {
  const [graph, setGraph] = useState<TrackerGraph | null>(null);
  const on = config?.stats.perSiteBreakdown ?? details.siteBreakdown;
  useEffect(() => {
    if (!on) return;
    rpc.call('stats.graph').then(setGraph, () => setGraph(null));
  }, [on, details]);
  return (
    <Panel title="Tracker graph">
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <p className="text-muted max-w-2xl text-sm">
            Which domains NoAd blocked on which sites. To draw this, NoAd keeps a per-site count of blocked
            domains on this device. It never leaves the device. Turn this off to delete that data.
          </p>
          <PowerSwitch
            on={on}
            disabled={busy || config === null}
            label={on ? 'Stop keeping per-site data' : 'Keep per-site data for the tracker graph'}
            onChange={onBreakdown}
          />
        </div>
        {!on ? (
          <p className="text-muted text-sm" data-testid="graph-off">
            Off. No per-site data is kept.
          </p>
        ) : graph === null ? (
          <p className="noad-loading text-muted text-sm">Loading…</p>
        ) : graph.nodes.length === 0 ? (
          <p className="text-muted text-sm" data-testid="graph-empty">
            No data yet. Visit some sites; links appear when NoAd blocks something on them.
          </p>
        ) : (
          <>
            <ForceGraph nodes={graph.nodes} edges={graph.edges} />
            {graph.truncated && (
              <p className="text-muted text-xs">
                Only the busiest sites and domains are shown. The tables above list the totals.
              </p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

export function StatisticsPage() {
  const [details, setDetails] = useState<StatsDetails | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rpc.call('stats.details').then(setDetails, (e: unknown) => setError(errorText(e)));
    rpc.call('config.get').then(
      (s) => setConfig(s.config),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const setBreakdown = (perSiteBreakdown: boolean) => {
    setBusy(true);
    rpc
      .call('config.update', { stats: { perSiteBreakdown } })
      .then(async (next) => {
        setConfig(next);
        setDetails(await rpc.call('stats.details'));
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Statistics</h1>
        <p className="text-muted text-sm">
          Counted on this device only
          {details && ` · last ${details.retentionDays} days · ${formatCount(details.bytes)} bytes stored`}.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      {details === null ? (
        !error && <p className="noad-loading text-muted text-sm">Loading…</p>
      ) : (
        <>
          <Panel
            title={`Blocked by category · ${formatCount(Object.values(details.total).reduce((a, b) => a + b, 0))}`}
          >
            <div data-testid="stats-share">
              <ShareBar counts={details.total} />
            </div>
          </Panel>
          <Panel title="Blocked per day">
            <DailyBars days={details.days} />
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Top blocked domains">
              <RankBars
                rows={details.topDomains.map((d) => ({ name: d.domain, value: d.count }))}
                barClass="bg-series-other"
                label="Blocks per domain"
                empty="Nothing blocked yet."
                testId="stats-top-domains"
              />
            </Panel>
            <Panel title="Top trackers">
              <RankBars
                rows={details.topTrackers.map((d) => ({ name: d.domain, value: d.count }))}
                barClass="bg-series-trackers"
                label="Blocks per tracker domain"
                empty="No trackers blocked yet."
                testId="stats-top-trackers"
              />
            </Panel>
          </div>
          <Panel title="Filter list contribution">
            <div className="flex flex-col gap-3">
              <p className="text-muted text-xs">
                Blocks each list caused. When two lists have the same rule, the one that matched first gets
                the count.
              </p>
              <RankBars
                rows={details.lists.map((l) => ({
                  name: listName(l.list, config),
                  value: l.count,
                  kind: blockCategory(l.list),
                }))}
                barClass="bg-muted"
                label="Blocks per filter list"
                empty="No list has blocked anything yet."
                testId="stats-lists"
              />
            </div>
          </Panel>
          <TrackerGraphPanel details={details} config={config} onBreakdown={setBreakdown} busy={busy} />
        </>
      )}
    </div>
  );
}
