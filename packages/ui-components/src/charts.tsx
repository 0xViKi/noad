import { useState } from 'react';
import { BLOCK_CATEGORIES, sumCounts, type BlockCategory, type Counts } from '@noad/shared-types';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

export const SERIES: Record<BlockCategory, { label: string; className: string; color: string }> = {
  ads: { label: 'Ads', className: 'bg-series-ads', color: 'var(--noad-seriesAds)' },
  trackers: { label: 'Trackers', className: 'bg-series-trackers', color: 'var(--noad-seriesTrackers)' },
  threats: { label: 'Threats', className: 'bg-series-threats', color: 'var(--noad-seriesThreats)' },
  other: { label: 'Other', className: 'bg-series-other', color: 'var(--noad-seriesOther)' },
};

const fmt = new Intl.NumberFormat();
export const formatCount = (n: number): string => fmt.format(n);

/** `2026-12-15` → `Dec 15`, in the user's locale, without time-zone shifts. */
export function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Daily blocked totals as a 2px line with an end marker and a per-day hover
 * readout. One series, so no legend; the caption names it.
 */
export function Sparkline({ points }: { points: { date: string; blocked: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 300;
  const H = 36;
  const pad = 4;
  const max = Math.max(1, ...points.map((p) => p.blocked));
  const x = (i: number) => pad + (i * (W - 2 * pad)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.blocked).toFixed(1)}`)
    .join('');
  const active = hover ?? points.length - 1;
  const shown = points[active];
  return (
    <figure className="flex flex-col gap-1">
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-9 w-full overflow-visible"
          role="img"
          aria-label={`Blocked per day, last ${points.length} days: ${points
            .map((p) => `${shortDate(p.date)} ${formatCount(p.blocked)}`)
            .join(', ')}`}
          onMouseLeave={() => setHover(null)}
        >
          <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke="var(--noad-line)" strokeWidth="1" />
          <path
            d={path}
            fill="none"
            stroke="var(--noad-seriesAds)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {shown && (
            <circle
              cx={x(active)}
              cy={y(shown.blocked)}
              r="3.5"
              fill="var(--noad-seriesAds)"
              stroke="var(--noad-surface)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {/* Hit targets wider than the marks. */}
          {points.map((p, i) => (
            <rect
              key={p.date}
              x={x(i) - (W - 2 * pad) / Math.max(1, points.length - 1) / 2}
              y={0}
              width={(W - 2 * pad) / Math.max(1, points.length - 1)}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}
        </svg>
      </div>
      <figcaption className="text-muted flex justify-between font-mono text-[10px]">
        <span>{shown ? (hover === null ? 'Today' : shortDate(shown.date)) : ''}</span>
        <span className="text-text">{shown ? `${formatCount(shown.blocked)} blocked` : ''}</span>
      </figcaption>
    </figure>
  );
}

export function Legend({ className }: { className?: string }) {
  return (
    <ul className={cx('flex flex-wrap gap-x-4 gap-y-1 text-xs', className)}>
      {BLOCK_CATEGORIES.map((c) => (
        <li key={c} className="text-muted flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cx('inline-block size-2.5 rounded-[2px]', SERIES[c].className)}
          />
          {SERIES[c].label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Stacked daily bars (ads, trackers, threats, other) with a legend, per-day hover
 * readout and a table view.
 */
export function DailyBars({ days }: { days: ({ date: string } & Counts)[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const total = (d: Counts) => sumCounts(d);
  const max = Math.max(1, ...days.map(total));
  const focus = hover === null ? null : days[hover];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <Legend />
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="text-muted hover:text-text font-mono text-[11px] underline-offset-2 hover:underline"
          aria-pressed={table}
        >
          {table ? 'Show chart' : 'Show table'}
        </button>
      </div>
      {table ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 font-normal">Day</th>
                {BLOCK_CATEGORIES.map((c) => (
                  <th key={c} className="py-1 text-right font-normal">
                    {SERIES[c].label}
                  </th>
                ))}
                <th className="py-1 text-right font-normal">Total</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {[...days].reverse().map((d) => (
                <tr key={d.date} className="border-line border-t">
                  <td className="py-1">{shortDate(d.date)}</td>
                  {BLOCK_CATEGORIES.map((c) => (
                    <td key={c} className="py-1 text-right">
                      {formatCount(d[c])}
                    </td>
                  ))}
                  <td className="py-1 text-right">{formatCount(total(d))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="text-muted flex h-4 items-center justify-between font-mono text-[11px]">
            <span>{formatCount(max)}</span>
            {focus && (
              <span className="text-text" data-testid="bars-readout">
                {shortDate(focus.date)} ·{' '}
                {BLOCK_CATEGORIES.map((c) => `${SERIES[c].label} ${formatCount(focus[c])}`).join(' · ')}
              </span>
            )}
          </div>
          <div
            className="border-line relative flex h-40 items-end gap-[2px] border-b"
            role="img"
            aria-label={`Blocked per day over ${days.length} days, peak ${formatCount(max)}. Use “Show table” for the numbers.`}
            onMouseLeave={() => setHover(null)}
          >
            {days.map((d, i) => {
              const t = total(d);
              return (
                <div
                  key={d.date}
                  className={cx('flex h-full flex-1 flex-col justify-end', hover === i && 'bg-surface2')}
                  onMouseEnter={() => setHover(i)}
                >
                  {t > 0 && (
                    <div
                      className="flex flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px]"
                      style={{ height: `${(t / max) * 100}%` }}
                    >
                      {BLOCK_CATEGORIES.map((c) =>
                        d[c] > 0 ? (
                          <div
                            key={c}
                            className={cx('min-h-px', SERIES[c].className)}
                            style={{ flexGrow: d[c] }}
                          />
                        ) : null,
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-muted flex justify-between font-mono text-[10px]">
            <span>{days[0] ? shortDate(days[0].date) : ''}</span>
            <span>Today</span>
          </div>
        </div>
      )}
    </div>
  );
}
