import { useState } from 'react';
import { BLOCK_CATEGORIES, sumCounts, type BlockCategory, type Counts } from '@noad/shared-types';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

export const SERIES: Record<BlockCategory, { label: string; className: string; color: string }> = {
  ads: { label: 'Ads', className: 'bg-series-ads', color: 'var(--noad-seriesAds)' },
  trackers: { label: 'Trackers', className: 'bg-series-trackers', color: 'var(--noad-seriesTrackers)' },
  threats: { label: 'Threats', className: 'bg-series-threats', color: 'var(--noad-seriesThreats)' },
  other: { label: 'Other', className: 'bg-series-other', color: 'var(--noad-seriesOther)' },
};

const FULL = new Intl.NumberFormat();
const SHORT = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
let fmt = FULL;
/** Appearance → Number style: 1,284 (full) or 1.3K (short). */
export function setNumberStyle(style: 'full' | 'short'): void {
  fmt = style === 'short' ? SHORT : FULL;
}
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
                  className={cx(
                    'flex h-full flex-1 flex-col justify-end transition-[filter] duration-150',
                    hover === i && 'bg-surface2 brightness-125',
                  )}
                  onMouseEnter={() => setHover(i)}
                >
                  {t > 0 && (
                    <div
                      className="noad-bar-v flex flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px]"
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

/**
 * Ranked horizontal bars: one series, so one hue and no legend. Each row is
 * text first (name and value in text inks); the bar beside it is decoration.
 */
export function RankBars({
  rows,
  barClass,
  label,
  empty,
  testId,
}: {
  rows: { name: string; value: number; hint?: string }[];
  barClass: string;
  /** What the numbers are, for screen readers and the table caption. */
  label: string;
  empty: string;
  testId?: string;
}) {
  if (rows.length === 0) return <p className="text-muted text-sm">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="flex flex-col gap-1.5" aria-label={label} data-testid={testId}>
      {rows.map((r) => (
        <li
          key={r.name}
          className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 text-xs"
        >
          <span className="text-text truncate font-mono" title={r.hint ? `${r.name} · ${r.hint}` : r.name}>
            {r.name}
            {r.hint && <span className="text-muted ml-1.5 font-sans">{r.hint}</span>}
          </span>
          <span className="text-text text-right font-mono">{formatCount(r.value)}</span>
          <span
            className="bg-surface2 col-span-2 block h-1.5 overflow-hidden rounded-[4px]"
            aria-hidden="true"
          >
            <span
              className={cx(
                'noad-bar-h block h-full rounded-[4px] transition-[filter] group-hover:brightness-125',
                barClass,
              )}
              style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
            />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** One bar split by category, with every category named and counted beside it. */
export function ShareBar({ counts }: { counts: Counts }) {
  const total = sumCounts(counts);
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]"
        role="img"
        aria-label={BLOCK_CATEGORIES.map((c) => `${SERIES[c].label} ${formatCount(counts[c])}`).join(', ')}
      >
        {total === 0 ? (
          <div className="bg-surface2 h-full w-full" />
        ) : (
          BLOCK_CATEGORIES.map((c) =>
            counts[c] > 0 ? (
              <div
                key={c}
                className={cx('h-full', SERIES[c].className)}
                style={{ flexGrow: counts[c] }}
                title={`${SERIES[c].label}: ${formatCount(counts[c])}`}
              />
            ) : null,
          )
        )}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        {BLOCK_CATEGORIES.map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cx('inline-block size-2.5 rounded-[2px]', SERIES[c].className)}
            />
            <span className="text-muted">{SERIES[c].label}</span>
            <span className="text-text ml-auto font-mono">
              {formatCount(counts[c])}
              {total > 0 && <span className="text-muted"> · {Math.round((counts[c] / total) * 100)}%</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface GraphNode {
  id: string;
  kind: 'site' | 'tracker';
  count: number;
}
export interface GraphEdge {
  source: string;
  target: string;
  count: number;
  kind: 'observed' | 'inferred';
}

/**
 * Deterministic force layout (Fruchterman–Reingold with a fixed start on a
 * circle): the same data always gives the same picture. Positions are in
 * [pad, w - pad] × [pad, h - pad].
 */
export function layoutGraph(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  w: number,
  h: number,
  iterations = 300,
  pad = 24,
): Map<string, { x: number; y: number }> {
  const n = nodes.length;
  const pos = nodes.map((_, i) => ({
    x: w / 2 + (Math.cos((2 * Math.PI * i) / Math.max(1, n)) * w) / 3,
    y: h / 2 + (Math.sin((2 * Math.PI * i) / Math.max(1, n)) * h) / 3,
  }));
  const index = new Map(nodes.map((nd, i) => [nd.id, i]));
  const links = edges
    .map((e) => [index.get(e.source), index.get(e.target)] as const)
    .filter((l): l is readonly [number, number] => l[0] !== undefined && l[1] !== undefined);
  const k = Math.sqrt(((w - 2 * pad) * (h - 2 * pad)) / Math.max(1, n));
  let temp = w / 8;
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i]!.x - pos[j]!.x;
        let dy = pos[i]!.y - pos[j]!.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = 0.01 * (i - j);
          dy = 0.01;
          d = Math.hypot(dx, dy);
        }
        const f = (k * k) / d;
        disp[i]!.x += (dx / d) * f;
        disp[i]!.y += (dy / d) * f;
        disp[j]!.x -= (dx / d) * f;
        disp[j]!.y -= (dy / d) * f;
      }
    }
    for (const [a, b] of links) {
      const dx = pos[a]!.x - pos[b]!.x;
      const dy = pos[a]!.y - pos[b]!.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d * d) / k;
      disp[a]!.x -= (dx / d) * f;
      disp[a]!.y -= (dy / d) * f;
      disp[b]!.x += (dx / d) * f;
      disp[b]!.y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      const d = Math.max(0.01, Math.hypot(disp[i]!.x, disp[i]!.y));
      pos[i]!.x = Math.min(w - pad, Math.max(pad, pos[i]!.x + (disp[i]!.x / d) * Math.min(d, temp)));
      pos[i]!.y = Math.min(h - pad, Math.max(pad, pos[i]!.y + (disp[i]!.y / d) * Math.min(d, temp)));
    }
    temp = Math.max(0.5, temp * 0.97);
  }
  return new Map(nodes.map((nd, i) => [nd.id, pos[i]!]));
}

/**
 * Sites (squares) and the trackers blocked on them (circles). Observed links
 * are solid; inferred links (trackers found on mostly the same sites) are
 * dashed. Hover or focus a node to highlight its links; a table view lists
 * every link with its kind.
 */
export function ForceGraph({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const W = 720;
  const H = 420;
  const [focus, setFocus] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const pos = layoutGraph(nodes, edges, W, H);
  const max = Math.max(1, ...nodes.map((nd) => nd.count));
  const size = (c: number) => 5 + 9 * Math.sqrt(c / max);
  const linked = (id: string) =>
    focus === null ||
    id === focus ||
    edges.some((e) => (e.source === focus && e.target === id) || (e.target === focus && e.source === id));
  const focused = focus === null ? null : nodes.find((nd) => nd.id === focus);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <ul className="text-muted flex flex-wrap gap-x-4 gap-y-1">
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-muted inline-block size-2.5" />
            Site you visited
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-series-trackers inline-block size-2.5 rounded-full" />
            Blocked domain
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden="true">
              <line x1="0" x2="22" y1="3" y2="3" stroke="var(--noad-muted)" strokeWidth="2" />
            </svg>
            Observed: blocked on that site
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden="true">
              <line
                x1="0"
                x2="22"
                y1="3"
                y2="3"
                stroke="var(--noad-muted)"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            </svg>
            Inferred: found on mostly the same sites
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="text-muted hover:text-text font-mono text-[11px] underline-offset-2 hover:underline"
          aria-pressed={table}
        >
          {table ? 'Show graph' : 'Show table'}
        </button>
      </div>
      {table ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left text-xs" data-testid="graph-table">
            <thead className="text-muted">
              <tr>
                <th className="py-1 font-normal">From</th>
                <th className="py-1 font-normal">To</th>
                <th className="py-1 font-normal">Link</th>
                <th className="py-1 text-right font-normal">Count</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {edges.map((e) => (
                <tr key={`${e.source}>${e.target}`} className="border-line border-t">
                  <td className="py-1">{e.source}</td>
                  <td className="py-1">{e.target}</td>
                  <td className="py-1 font-sans">
                    {e.kind === 'observed' ? 'Observed (blocks)' : 'Inferred (shared sites)'}
                  </td>
                  <td className="py-1 text-right">{formatCount(e.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="bg-surface2 block h-auto w-full rounded-[4px]"
            role="img"
            aria-label={`${nodes.filter((nd) => nd.kind === 'site').length} sites and ${nodes.filter((nd) => nd.kind === 'tracker').length} blocked domains, ${edges.length} links. Use “Show table” for the list.`}
            data-testid="tracker-graph"
          >
            {edges.map((e) => {
              const a = pos.get(e.source);
              const b = pos.get(e.target);
              if (!a || !b) return null;
              const on = focus === null || e.source === focus || e.target === focus;
              return (
                <line
                  key={`${e.source}>${e.target}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="var(--noad-muted)"
                  strokeWidth={on && focus !== null ? 2 : 1}
                  strokeDasharray={e.kind === 'inferred' ? '5 4' : undefined}
                  opacity={on ? 0.8 : 0.12}
                />
              );
            })}
            {nodes.map((nd) => {
              const p = pos.get(nd.id)!;
              const r = size(nd.count);
              const on = linked(nd.id);
              return (
                <g
                  key={nd.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${nd.id}, ${nd.kind === 'site' ? 'site' : 'blocked domain'}, ${formatCount(nd.count)} blocks`}
                  onMouseEnter={() => setFocus(nd.id)}
                  onMouseLeave={() => setFocus(null)}
                  onFocus={() => setFocus(nd.id)}
                  onBlur={() => setFocus(null)}
                  opacity={on ? 1 : 0.25}
                  className="cursor-default outline-none"
                >
                  <circle cx={p.x} cy={p.y} r={r + 8} fill="transparent" />
                  {nd.kind === 'site' ? (
                    <rect
                      x={p.x - r}
                      y={p.y - r}
                      width={2 * r}
                      height={2 * r}
                      rx={2}
                      fill="var(--noad-muted)"
                      stroke="var(--noad-surface2)"
                      strokeWidth={2}
                    />
                  ) : (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={r}
                      fill="var(--noad-seriesTrackers)"
                      stroke="var(--noad-surface2)"
                      strokeWidth={2}
                    />
                  )}
                  {(focus === nd.id || nd.kind === 'site' || nd.count >= max / 3) && (
                    <text
                      x={p.x}
                      y={p.y - r - 5}
                      textAnchor="middle"
                      fontSize="11"
                      fill="var(--noad-text)"
                      className="font-mono"
                    >
                      {nd.id}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <p
            className="text-muted mt-1 h-4 font-mono text-[11px]"
            aria-live="polite"
            data-testid="graph-readout"
          >
            {focused &&
              `${focused.id} · ${focused.kind === 'site' ? 'site' : 'blocked domain'} · ${formatCount(focused.count)} blocks · ${
                edges.filter((e) => e.source === focused.id || e.target === focused.id).length
              } links`}
          </p>
        </div>
      )}
    </div>
  );
}
