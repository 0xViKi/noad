import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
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
  /** `kind`: what the row blocks; it colours the bar in the light theme. */
  rows: { name: string; value: number; hint?: string; kind?: BlockCategory }[];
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
              data-kind={r.kind}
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
/** The graph view: the visible part of the graph (x, y, zoom k; viewBox units). */
interface GraphViewBox {
  x: number;
  y: number;
  k: number;
}
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 8;
const HOME: GraphViewBox = { x: 0, y: 0, k: 1 };

/**
 * Move and zoom for the tracker graph: drag to move, the wheel zooms at the
 * pointer, buttons and keys (arrows, + and −, 0) do the same; Fit shows every
 * node; Reset goes back to the first view.
 */
export function useGraphView(w: number, h: number, pos: ReadonlyMap<string, { x: number; y: number }>) {
  const [view, setView] = useState<GraphViewBox>(HOME);
  const [drag, setDrag] = useState<{ id: number; x: number; y: number; from: GraphViewBox } | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const clampK = (k: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, k));
  /** Zoom by f with the graph point (gx, gy) kept where it is on screen. */
  const zoomAt = useCallback((f: number, gx: number, gy: number) => {
    setView((v) => {
      const k = clampK(v.k * f);
      const s = v.k / k;
      return { k, x: gx - (gx - v.x) * s, y: gy - (gy - v.y) * s };
    });
  }, []);
  const centre = (v: GraphViewBox) => ({ gx: v.x + w / v.k / 2, gy: v.y + h / v.k / 2 });
  const zoomBy = (f: number) => {
    const { gx, gy } = centre(viewRef.current);
    zoomAt(f, gx, gy);
  };
  /** Screen pixels to graph units. */
  const scale = () => (svg ? w / viewRef.current.k / svg.getBoundingClientRect().width : 1);
  // The wheel needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const v = viewRef.current;
      const gx = v.x + ((e.clientX - r.left) / r.width) * (w / v.k);
      const gy = v.y + ((e.clientY - r.top) / r.height) * (h / v.k);
      zoomAt(Math.exp(-e.deltaY * 0.0015), gx, gy);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [svg, w, h, zoomAt]);
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: e.pointerId, x: e.clientX, y: e.clientY, from: viewRef.current });
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag || drag.id !== e.pointerId) return;
    const s = scale();
    setView({
      ...drag.from,
      x: drag.from.x - (e.clientX - drag.x) * s,
      y: drag.from.y - (e.clientY - drag.y) * s,
    });
  };
  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (drag?.id === e.pointerId) setDrag(null);
  };
  const fit = () => {
    if (pos.size === 0) return setView(HOME);
    const xs = [...pos.values()].map((p) => p.x);
    const ys = [...pos.values()].map((p) => p.y);
    const pad = 40;
    const x0 = Math.min(...xs) - pad;
    const y0 = Math.min(...ys) - pad;
    const bw = Math.max(...xs) + pad - x0;
    const bh = Math.max(...ys) + pad - y0;
    const k = clampK(Math.min(w / bw, h / bh));
    setView({ k, x: x0 + bw / 2 - w / k / 2, y: y0 + bh / 2 - h / k / 2 });
  };
  const reset = () => setView(HOME);
  const centreOn = (gx: number, gy: number) =>
    setView((v) => {
      const k = clampK(Math.max(v.k, 2.5));
      return { k, x: gx - w / k / 2, y: gy - h / k / 2 };
    });
  const jumpTo = (gx: number, gy: number) =>
    setView((v) => ({ k: v.k, x: gx - w / v.k / 2, y: gy - h / v.k / 2 }));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== frame) return;
    const step = 60 / viewRef.current.k;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (m) setView((v) => ({ ...v, x: v.x + m[0], y: v.y + m[1] }));
    else if (e.key === '+' || e.key === '=') zoomBy(1.4);
    else if (e.key === '-') zoomBy(1 / 1.4);
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  };
  return {
    view,
    drag,
    setFrame,
    setSvg,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onKey,
    zoomBy,
    fit,
    reset,
    centreOn,
    jumpTo,
  };
}

function GraphButton({
  label,
  onClick,
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      data-testid={testId}
      className="border-line text-text hover:text-accent focus-visible:text-accent grid size-8 place-items-center border-b text-sm font-bold last:border-b-0"
    >
      {children}
    </button>
  );
}

/** The whole graph, small, with a frame round the part on screen; a click moves there. */
function GraphMiniMap({
  nodes,
  edges,
  pos,
  w,
  h,
  view,
  onJump,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  pos: ReadonlyMap<string, { x: number; y: number }>;
  w: number;
  h: number;
  view: GraphViewBox;
  onJump: (gx: number, gy: number) => void;
}) {
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      data-testid="graph-minimap"
      className="bg-surface border-line absolute top-2 left-2 h-[72px] w-[124px] cursor-pointer border"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onJump(((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h);
      }}
    >
      {edges.map((e) => {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        return a && b ? (
          <line
            key={`${e.source}>${e.target}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--noad-muted)"
            strokeWidth={2}
            opacity={0.4}
          />
        ) : null;
      })}
      {nodes.map((nd) => {
        const p = pos.get(nd.id);
        return p ? (
          <circle
            key={nd.id}
            cx={p.x}
            cy={p.y}
            r={8}
            fill={nd.kind === 'site' ? 'var(--noad-muted)' : 'var(--noad-seriesTrackers)'}
          />
        ) : null;
      })}
      <rect
        x={view.x}
        y={view.y}
        width={w / view.k}
        height={h / view.k}
        fill="none"
        stroke="var(--noad-accent)"
        strokeWidth={8}
      />
    </svg>
  );
}

export function ForceGraph({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const W = 720;
  const H = 420;
  const [focus, setFocus] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const pos = layoutGraph(nodes, edges, W, H);
  const {
    view,
    drag,
    setFrame,
    setSvg,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onKey,
    zoomBy,
    fit,
    reset,
    centreOn,
    jumpTo,
  } = useGraphView(W, H, pos);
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
          <div
            ref={setFrame}
            tabIndex={0}
            className="noad-graph bg-surface2 relative overflow-hidden rounded-[4px]"
            aria-label="Tracker graph view. Arrow keys move, plus and minus zoom, 0 resets."
            onKeyDown={onKey}
            data-testid="tracker-graph-frame"
          >
            <svg
              ref={setSvg}
              viewBox={`${view.x} ${view.y} ${W / view.k} ${H / view.k}`}
              className={`block h-auto w-full touch-none select-none ${drag ? 'cursor-grabbing' : 'cursor-grab'}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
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
                    vectorEffect="non-scaling-stroke"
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
                    onDoubleClick={() => centreOn(p.x, p.y)}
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
                    {(focus === nd.id || nd.kind === 'site' || nd.count >= max / 3 || view.k >= 2) && (
                      <text
                        x={p.x}
                        y={p.y - r - 5 / view.k}
                        textAnchor="middle"
                        fontSize={11 / view.k}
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
            <GraphMiniMap nodes={nodes} edges={edges} pos={pos} w={W} h={H} view={view} onJump={jumpTo} />
            <div className="absolute top-2 right-2 flex items-start gap-1.5">
              <span
                className="bg-surface border-line text-muted border px-1.5 py-1 font-mono text-[10px]"
                data-testid="graph-zoom"
              >
                {Math.round(view.k * 100)}%
              </span>
              <div
                className="bg-surface border-line flex flex-col border"
                role="group"
                aria-label="Graph view"
              >
                <GraphButton label="Zoom in" onClick={() => zoomBy(1.4)} testId="graph-zoom-in">
                  +
                </GraphButton>
                <GraphButton label="Zoom out" onClick={() => zoomBy(1 / 1.4)} testId="graph-zoom-out">
                  −
                </GraphButton>
                <GraphButton label="Fit all" onClick={fit} testId="graph-fit">
                  ⤢
                </GraphButton>
                <GraphButton label="Reset view" onClick={reset} testId="graph-reset">
                  ↺
                </GraphButton>
              </div>
            </div>
            <span className="text-muted pointer-events-none absolute bottom-1.5 left-2 font-mono text-[10px]">
              drag · wheel · double-click a node
            </span>
          </div>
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
