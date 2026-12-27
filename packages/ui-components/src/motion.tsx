import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  BRAND,
  RELEASE_CODENAME,
  BLOCK_CATEGORIES,
  sumCounts,
  type BlockCategory,
  type Counts,
} from '@noad/shared-types';
import { cx } from './components.tsx';
import { wakeMotion } from './rest.ts';
import { formatCount, SERIES } from './charts.tsx';

/** The author's handle and profile (credit in the dashboard and setup footers). */
export const AUTHOR = { handle: '0xViKi', url: 'https://github.com/0xViKi' } as const;

/**
 * Reduced motion: Appearance → Motion "Reduced" or "Off" (`data-motion` on
 * the root), or the system setting, which always wins over "Full".
 */
export function reducedMotion(): boolean {
  const choice = globalThis.document?.documentElement.dataset['motion'];
  if (choice === 'reduced' || choice === 'off') return true;
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * A count that animates to new values. Assistive technology and tests read
 * the final value: the animated digits are hidden from them.
 */
export function CountUp({
  value,
  className,
  testId,
  title,
}: {
  value: number;
  className?: string;
  testId?: string;
  title?: string;
}) {
  const text = formatCount(value);
  const shown = useRef<HTMLSpanElement>(null);
  const from = useRef(value);
  // The count changes the text node directly on each frame: React draws the number once.
  useLayoutEffect(() => {
    const start = from.current;
    from.current = value;
    const node = shown.current?.firstChild;
    if (!(node instanceof Text)) return;
    if (start === value || reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    const duration = 600;
    const frameText = (k: number): string =>
      formatCount(Math.round(start + (value - start) * (1 - (1 - k) ** 3)));
    node.nodeValue = frameText(0);
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      node.nodeValue = k < 1 ? frameText(k) : text;
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      node.nodeValue = text;
    };
  }, [value, text]);
  return (
    <span className={cx('relative inline-block tabular-nums', className)} title={title}>
      <span aria-hidden="true" ref={shown}>
        {text}
      </span>
      <span className="sr-only" data-testid={testId}>
        {text}
      </span>
    </span>
  );
}

/** Hexagon outline, pointy top, in a 100 x 104 box. Segments start at the top and run clockwise. */
const HEX_PATH = 'M50 3 L93 27 L93 77 L50 101 L7 77 L7 27 Z';

const HEX_POINTS: readonly [number, number][] = [
  [50, 3],
  [93, 27],
  [93, 77],
  [50, 101],
  [7, 77],
  [7, 27],
];

/** The hexagon scaled about its centre (50, 52): the inner core and the thin outer edge. */
const hexScaled = (f: number) =>
  `M${HEX_POINTS.map(([x, y]) => `${+(50 + (x - 50) * f).toFixed(2)} ${+(52 + (y - 52) * f).toFixed(2)}`).join(' L')} Z`;
const HEX_CORE = hexScaled(0.8);
const HEX_EDGE = hexScaled(1.11);

/** Width of the category band, in drawing units. */
const HEX_BAND = 5.25;

/**
 * The comet that runs along the outer edge, back to front: a tail that fades,
 * the glow, the head and its bright centre. `lag` is where the part starts
 * (of 100), so that all parts end near the front of the head.
 */
const COMET: readonly {
  dash: number;
  width: number;
  opacity: number;
  lag: number;
  spark?: true;
  part?: 'halo' | 'head';
}[] = [
  { dash: 24, width: 2, opacity: 0.22, lag: 0 },
  { dash: 18, width: 2.4, opacity: 0.3, lag: 6 },
  { dash: 12, width: 3, opacity: 0.5, lag: 12 },
  { dash: 7, width: 11, opacity: 0.13, lag: 17, part: 'halo' },
  { dash: 7, width: 7.5, opacity: 0.26, lag: 17, part: 'halo' },
  { dash: 7, width: 4.4, opacity: 0.95, lag: 17, part: 'head' },
  { dash: 5, width: 1.6, opacity: 0.95, lag: 18, spark: true },
];

/**
 * Where a point lies along the hexagon outline: 0–100 from the top, clockwise
 * (the segments' own measure), with its distance from the outline.
 */
export function hexPosition(x: number, y: number): { at: number; distance: number } {
  const sides = HEX_POINTS.map((p, i) => [p, HEX_POINTS[(i + 1) % HEX_POINTS.length]!] as const);
  const lengths = sides.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const perimeter = lengths.reduce((n, l) => n + l, 0);
  let best = { at: 0, distance: Infinity };
  let walked = 0;
  sides.forEach(([a, b], i) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
    if (distance < best.distance) best = { at: ((walked + t * lengths[i]!) / perimeter) * 100, distance };
    walked += lengths[i]!;
  });
  return best;
}

const seriesVar = (k: BlockCategory) => `var(--noad-series${k[0]!.toUpperCase()}${k.slice(1)})`;

/** Lengths (of 100) for each non-zero category, with a small gap between segments. */
export function shieldSegments(counts: Counts): { k: BlockCategory; dash: number; offset: number }[] {
  const total = sumCounts(counts);
  if (total <= 0) return [];
  const shown = BLOCK_CATEGORIES.filter((k) => counts[k] > 0);
  const gap = shown.length > 1 ? 2 : 0;
  let offset = 0;
  return shown.map((k) => {
    const share = (counts[k] / total) * 100;
    const seg = { k, dash: Math.max(0.4, share - gap), offset };
    offset += share;
    return seg;
  });
}

/** The category whose count rose most recently (it glows), or null. */
function useNewest(counts: Counts): BlockCategory | null {
  const prev = useRef(counts);
  const [newest, setNewest] = useState<BlockCategory | null>(null);
  useEffect(() => {
    const rose = BLOCK_CATEGORIES.find((k) => counts[k] > prev.current[k]);
    prev.current = counts;
    if (rose) setNewest(rose);
  }, [counts]);
  return newest;
}

export type ShieldTone = 'lime' | 'amber' | 'crimson' | 'muted';

/**
 * Blocked counts as a hexagon shield. The outline is split by category share
 * (as a ring would be); the inside is tinted with the status colour. Hover a
 * segment: it thickens, the others fade, the centre shows that category's
 * count and a tooltip gives its share. Assistive technology reads the counts
 * from the accessible name.
 */
export function CategoryShield({
  counts,
  label,
  size = 96,
  tone = 'lime',
  children,
  onHover,
  testId,
  tooltip = 'right',
  caption,
}: {
  /** A small word under the centre content (e.g. "Blocked"), shown from 50 px up. */
  caption?: string;
  /** Where the hover tooltip goes (beside or under the shield). */
  tooltip?: 'right' | 'bottom';
  counts: Counts;
  /** Accessible name, e.g. "Blocked on this page". */
  label: string;
  /** Width in pixels; the height follows the hexagon. */
  size?: number;
  tone?: ShieldTone;
  /** Centre content when no segment is hovered. */
  children?: ReactNode;
  onHover?: (k: BlockCategory | null) => void;
  testId?: string;
}) {
  const [hover, setHover] = useState<BlockCategory | null>(null);
  const newest = useNewest(counts);
  const total = sumCounts(counts);
  useEffect(() => wakeMotion(), [total]);
  const segments = shieldSegments(counts);
  const enter = (k: BlockCategory | null) => {
    if (k === hover) return;
    setHover(k);
    onHover?.(k);
  };
  // The segment under the pointer: the nearest point on the outline, if the
  // pointer is within 9 units of it (a dashed stroke is not hit-tested reliably).
  const move = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 112 - 6;
    const y = ((e.clientY - box.top) / box.height) * 116 - 6;
    const { at, distance } = hexPosition(x, y);
    const seg =
      distance <= 9 ? segments.find((s) => at >= s.offset && at <= s.offset + s.dash + 1.2) : undefined;
    enter(seg?.k ?? null);
  };
  const id = useId();
  const glow = `${id}-glow`;
  const core = `${id}-core`;
  const toneVar = `var(--noad-${tone})`;
  const height = Math.round(size * 1.04);
  return (
    <figure
      className="relative m-0 grid shrink-0 place-items-center"
      data-wakes=""
      style={{ width: size, height }}
      data-testid={testId}
      onMouseLeave={() => enter(null)}
    >
      <svg
        viewBox="-6 -6 112 116"
        width={size}
        height={height}
        role="img"
        aria-label={`${label}: ${BLOCK_CATEGORIES.map((k) => `${SERIES[k].label} ${formatCount(counts[k])}`).join(', ')}`}
        className="absolute inset-0 overflow-visible"
        onMouseMove={move}
      >
        <defs>
          <filter id={glow} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.2" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id={core} cx="50%" cy="50%" r="55%">
            <stop offset="0" stopColor={toneVar} stopOpacity={0.26} />
            <stop offset="1" stopColor={toneVar} stopOpacity={0.04} />
          </radialGradient>
        </defs>
        {/* The core glows in the site's tone; it pulses once when a block arrives (key = total). */}
        <path key={total} d={HEX_CORE} fill={`url(#${core})`} className="noad-shield-core" />
        <path
          d={HEX_EDGE}
          fill="none"
          stroke="var(--noad-line)"
          strokeWidth={1}
          className="noad-shield-edge"
        />
        <path
          d={HEX_PATH}
          pathLength={100}
          fill="none"
          stroke="var(--noad-surface2)"
          strokeWidth={HEX_BAND}
        />
        {segments.map((s) => {
          const lit = hover === null ? newest === s.k : hover === s.k;
          return (
            <path
              key={s.k}
              className="noad-ring-seg noad-shield-seg"
              data-hot={hover === s.k || undefined}
              d={HEX_PATH}
              pathLength={100}
              fill="none"
              stroke={seriesVar(s.k)}
              strokeWidth={hover === s.k ? 8 : lit ? 6 : HEX_BAND}
              strokeOpacity={hover !== null && hover !== s.k ? 0.35 : 1}
              strokeDasharray={`${s.dash} ${100 - s.dash}`}
              strokeDashoffset={-s.offset}
              filter={`url(#${glow})`}
            />
          );
        })}
        {tone !== 'muted' &&
          COMET.map((c, i) => (
            <path
              key={i}
              d={HEX_EDGE}
              pathLength={100}
              fill="none"
              stroke={c.spark ? '#fff' : 'var(--noad-accent)'}
              strokeWidth={c.width}
              strokeOpacity={c.opacity}
              strokeLinecap="round"
              strokeDasharray={`${c.dash} ${100 - c.dash}`}
              data-part={c.part}
              className={cx('noad-shield-comet', c.spark && 'noad-shield-spark')}
              style={{ '--comet-lag': `${-c.lag}px` } as CSSProperties}
            />
          ))}
      </svg>
      <div className="pointer-events-none relative flex flex-col items-center text-center">
        {hover ? (
          <>
            <span className="font-display text-text text-2xl leading-none font-bold tabular-nums">
              {formatCount(counts[hover])}
            </span>
            <span
              className="font-display mt-1 text-[8px] font-semibold tracking-[0.2em] uppercase"
              style={{ color: seriesVar(hover) }}
            >
              {SERIES[hover].label}
            </span>
          </>
        ) : (
          <>
            {children}
            {caption !== undefined && size >= 50 && (
              <span
                className="font-display text-muted mt-0.5 font-bold tracking-[0.2em] uppercase"
                style={{ fontSize: Math.max(7, Math.round(size * 0.09)) }}
              >
                {caption}
              </span>
            )}
          </>
        )}
      </div>
      {hover && (
        <div
          role="tooltip"
          className={cx(
            'bg-surface2 text-text pointer-events-none absolute z-20 border px-2 py-1 text-[11px] whitespace-nowrap',
            tooltip === 'right' ? 'top-1 left-full ml-2' : 'top-full left-1/2 mt-1 -translate-x-1/2',
          )}
          style={{ borderColor: seriesVar(hover) }}
        >
          <span className="font-semibold" style={{ color: seriesVar(hover) }}>
            {SERIES[hover].label}
          </span>{' '}
          {formatCount(counts[hover])} of {formatCount(total)} ·{' '}
          {Math.round((counts[hover] / Math.max(1, total)) * 100)}%
        </div>
      )}
    </figure>
  );
}

/** "v4.0.1 · ZENITH", the codename in the accent colour: under the dashboard's logo and in the setup header. */
export function ReleaseName({ version }: { version: string }) {
  return (
    <>
      v{version} · <span className="text-accent font-semibold">{RELEASE_CODENAME}</span>
    </>
  );
}

/** "NoAd v1.0.0 · by 0xViKi" with the brand line: the dashboard and setup footer. */
export function BrandFooter({ version, className }: { version?: string | undefined; className?: string }) {
  return (
    <footer
      className={cx(
        'border-line text-muted flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t pt-4 text-xs',
        className,
      )}
      data-testid="brand-footer"
    >
      <span>
        <span className="font-display text-text font-semibold tracking-wider">
          {BRAND.name.toUpperCase()}
        </span>
        {version !== undefined && (
          <span className="font-mono">
            {' '}
            v{version} · {RELEASE_CODENAME}
          </span>
        )}
        <span aria-hidden="true" className="text-volt px-2">
          ·
        </span>
        by{' '}
        <a
          href={AUTHOR.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent font-semibold underline-offset-2 hover:underline"
          data-testid="author-link"
        >
          {AUTHOR.handle}
        </a>
      </span>
      <span className="font-display tracking-wide">{BRAND.tagline}</span>
    </footer>
  );
}
