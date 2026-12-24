import { useEffect, useState } from 'react';
import type { LoadedDomain, SiteLayout, StatsSummary } from '@noad/shared-types';
import { sumCounts } from '@noad/shared-types';
import { formatCount } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

/**
 * The Page tab's summary (3.1.1): what NoAd blocked on this page and how many
 * of the other sites the page loaded from were blocked. Today, 7 days and all
 * time are on the Site tab's strip and in Dashboard → Statistics.
 */
export function PageSummary({
  stats,
  tabId,
  layout = 'cards',
}: {
  stats: StatsSummary;
  tabId: number | null;
  layout?: SiteLayout;
}) {
  const [loaded, setLoaded] = useState<{ available: boolean; domains: LoadedDomain[] } | null>(null);
  const blockedKey = stats.pageDomains.map((d) => d.domain).join(' ');
  useEffect(() => {
    if (tabId === null) return;
    rpc.call('page.loaded', { tabId }).then(setLoaded, () => setLoaded({ available: false, domains: [] }));
  }, [tabId, blockedKey]);

  if (stats.page === null)
    return (
      <p className="text-muted text-sm" data-testid="page-summary">
        NoAd counts blocks on web pages only.
      </p>
    );
  const page = sumCounts(stats.page);
  const blockedSites = stats.pageDomains.length;
  const otherLoaded =
    loaded?.available === true
      ? loaded.domains.filter((d) => !stats.pageDomains.some((b) => b.domain === d.domain)).length
      : null;
  const otherTotal = otherLoaded === null ? null : blockedSites + otherLoaded;
  const share = otherTotal ? blockedSites / otherTotal : 0;
  const others =
    otherTotal === null || otherTotal === 0
      ? null
      : `${formatCount(blockedSites)} of ${formatCount(otherTotal)}`;

  if (layout === 'chips')
    return (
      <p className="flex items-baseline gap-2" data-testid="page-summary" data-layout={layout}>
        <span
          className="font-display text-text text-2xl leading-none tabular-nums"
          data-testid="page-summary-blocked"
        >
          {formatCount(page)}
        </span>
        <span className="text-muted text-xs">blocked here{others && ` · ${others} other sites`}</span>
      </p>
    );
  return (
    <section
      className={`bg-surface border-line flex items-center gap-3 border p-2.5 ${layout === 'cards' ? 'chamfer border-l-volt border-l-2' : 'chamfer-sm'}`}
      aria-label="This page"
      data-testid="page-summary"
      data-layout={layout}
    >
      <div className="flex shrink-0 flex-col">
        <span
          className="font-display text-text text-2xl leading-none tabular-nums"
          data-testid="page-summary-blocked"
        >
          {formatCount(page)}
        </span>
        <span className="text-muted text-[9px] tracking-[0.14em] uppercase">blocked here</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1" data-testid="other-sites">
        <p className="flex justify-between gap-2 text-xs">
          <span className="text-muted">Other sites on this page</span>
          <span className="text-text font-semibold tabular-nums">{others ?? '–'}</span>
        </p>
        <div
          className="bg-surface2 h-1.5"
          role="img"
          aria-label={
            others ? `${blockedSites} of ${otherTotal} other sites blocked` : 'No other sites loaded yet'
          }
        >
          <span className="bg-volt block h-full" style={{ width: `${share * 100}%` }} />
        </div>
      </div>
    </section>
  );
}
