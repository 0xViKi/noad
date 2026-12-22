import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BRAND, BLOCK_CATEGORIES, sumCounts, type Counts } from '@noad/shared-types';
import { cx } from './components.tsx';
import { formatCount, SERIES } from './charts.tsx';

/** The author's handle and profile (credit in the dashboard and setup footers). */
export const AUTHOR = { handle: '0xViKi', url: 'https://github.com/0xViKi' } as const;

function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * A number that counts to its new value (ease-out, about 0.6 s). Shows the
 * value at once with reduced motion, on the first render, and in tests
 * without requestAnimationFrame.
 */
export function useCountUp(value: number, durationMs = 600): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || reducedMotion() || typeof requestAnimationFrame !== 'function') {
      from.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / durationMs);
      const eased = 1 - (1 - k) ** 3;
      const now = Math.round(start + (value - start) * eased);
      from.current = now;
      setShown(now);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);
  return shown;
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
  const shown = useCountUp(value);
  return (
    <span className={cx('relative inline-block tabular-nums', className)} title={title}>
      <span aria-hidden="true">{formatCount(shown)}</span>
      <span className="sr-only" data-testid={testId}>
        {formatCount(value)}
      </span>
    </span>
  );
}

/**
 * Share of each block category as a ring, with the total inside. One segment
 * per non-zero category, a gap between segments, an empty ring for zero.
 */
export function CategoryRing({
  counts,
  label,
  size = 160,
  children,
}: {
  counts: Counts;
  /** Accessible name, e.g. "Blocked today". */
  label: string;
  size?: number;
  children?: ReactNode;
}) {
  const total = sumCounts(counts);
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const gap = total > 0 && BLOCK_CATEGORIES.filter((k) => counts[k] > 0).length > 1 ? 4 : 0;
  const shown = BLOCK_CATEGORIES.filter((k) => counts[k] > 0);
  const lengths = shown.map((k) => (counts[k] / total) * c);
  const segments = shown.map((k, i) => ({
    k,
    dash: Math.max(0, lengths[i]! - gap),
    offset: lengths.slice(0, i).reduce((a, b) => a + b, 0),
  }));
  return (
    <figure className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={`${label}: ${BLOCK_CATEGORIES.map((k) => `${SERIES[k].label} ${formatCount(counts[k])}`).join(', ')}`}
        className="absolute inset-0 -rotate-90"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--noad-surface2)"
          strokeWidth={stroke}
        />
        {segments.map((s) => (
          <circle
            key={s.k}
            className="noad-ring-seg"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`var(--noad-series${s.k[0]!.toUpperCase()}${s.k.slice(1)})`}
            strokeWidth={stroke}
            strokeDasharray={`${s.dash} ${c - s.dash}`}
            strokeDashoffset={-s.offset}
            strokeLinecap="butt"
          >
            <title>{`${SERIES[s.k].label}: ${formatCount(counts[s.k])}`}</title>
          </circle>
        ))}
      </svg>
      <div className="relative flex flex-col items-center text-center">{children}</div>
    </figure>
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
        {version !== undefined && <span className="font-mono"> v{version}</span>}
        <span aria-hidden="true" className="text-volt px-2">
          ·
        </span>
        by{' '}
        <a
          href={AUTHOR.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-cyan font-semibold underline-offset-2 hover:underline"
          data-testid="author-link"
        >
          {AUTHOR.handle}
        </a>
      </span>
      <span className="font-display tracking-wide">{BRAND.tagline}</span>
    </footer>
  );
}
