import { useEffect, useState } from 'react';
import type { LoadedDomain, StatsSummary } from '@noad/shared-types';
import { BLOCK_CATEGORIES } from '@noad/shared-types';
import { SERIES, formatCount } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

/**
 * The Page view's summary (3.5.0): what NoAd blocked on this page by kind
 * (the only place the popup lists the kinds) and how many of the other sites
 * the page loaded from were blocked. The total is in the header's shield.
 */
export function PageSummary({ stats, tabId }: { stats: StatsSummary; tabId: number | null }) {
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
  const page = stats.page;
  const blockedSites = stats.pageDomains.length;
  const otherLoaded =
    loaded?.available === true
      ? loaded.domains.filter((d) => !stats.pageDomains.some((b) => b.domain === d.domain)).length
      : null;
  const otherTotal = otherLoaded === null ? null : blockedSites + otherLoaded;
  return (
    <section className="flex flex-col gap-1" aria-label="This page" data-testid="page-summary">
      <ul
        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs"
        aria-label="Blocked on this page by kind"
      >
        {BLOCK_CATEGORIES.map((c) => (
          <li key={c} className="flex items-center gap-1 whitespace-nowrap">
            <span aria-hidden="true" className={`inline-block size-1.5 ${SERIES[c].className}`} />
            <span className="text-muted">{SERIES[c].label}</span>
            <span className="text-text font-semibold tabular-nums" data-testid={`page-${c}`}>
              {formatCount(page[c])}
            </span>
          </li>
        ))}
        <li className="text-muted whitespace-nowrap" data-testid="other-sites">
          ·{' '}
          {otherTotal === null || otherTotal === 0 ? (
            'no other sites yet'
          ) : (
            <>
              <span className="text-text font-semibold tabular-nums">{formatCount(blockedSites)}</span> of{' '}
              {formatCount(otherTotal)} other sites blocked
            </>
          )}
        </li>
      </ul>
    </section>
  );
}
