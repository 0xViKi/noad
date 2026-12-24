import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { BRAND, type SupportLevel } from '@noad/shared-types';

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** Panel with a hairline border that follows the shape (Appearance → Shape). */
export function Panel({
  title,
  accent = 'line',
  children,
  className,
  testId,
}: {
  title?: ReactNode;
  accent?: 'line' | 'volt' | 'cyan' | 'magenta' | 'lime' | 'amber' | 'crimson';
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const border: Record<string, string> = {
    line: 'bg-line',
    volt: 'bg-volt',
    cyan: 'bg-cyan',
    magenta: 'bg-magenta',
    lime: 'bg-lime',
    amber: 'bg-amber',
    crimson: 'bg-crimson',
  };
  return (
    <section
      data-testid={testId}
      className={cx(
        'noad-shape chamfer relative p-px',
        border[accent],
        accent === 'line' && 'noad-panel-hover',
        className,
      )}
    >
      <div className="noad-shape-in chamfer bg-surface noad-raised h-full p-4">
        {title !== undefined && (
          <h2 className="font-display text-muted mb-3 text-xs font-semibold tracking-[0.18em] uppercase">
            {title}
          </h2>
        )}
        {children}
      </div>
    </section>
  );
}

const LEVEL_STYLE: Record<SupportLevel, { label: string; className: string }> = {
  full: { label: 'Full', className: 'text-lime border-lime' },
  partial: { label: 'Partial', className: 'text-amber border-amber' },
  'needs-permission': { label: 'Needs access', className: 'text-cyan border-cyan' },
  'not-requested': { label: 'Not used', className: 'text-muted border-line' },
  unsupported: { label: 'Unsupported', className: 'text-crimson border-crimson' },
  unknown: { label: 'Unknown', className: 'text-muted border-line' },
};

export function LevelBadge({ level }: { level: SupportLevel }) {
  const style = LEVEL_STYLE[level];
  return (
    <span
      className={cx(
        'chamfer-sm inline-block border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap uppercase',
        style.className,
      )}
    >
      {style.label}
    </span>
  );
}

export function levelLabel(level: SupportLevel): string {
  return LEVEL_STYLE[level].label;
}

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'chamfer-sm font-display px-4 py-2 text-sm font-semibold tracking-wider uppercase transition-[filter,background-color,color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary'
          ? 'noad-btn-primary bg-volt text-on-volt'
          : 'bg-surface2 text-text hover:bg-line hover:text-accent focus-visible:text-accent',
        className,
      )}
    />
  );
}

export function StatusDot({ tone }: { tone: 'lime' | 'amber' | 'crimson' | 'cyan' | 'muted' }) {
  const bg: Record<string, string> = {
    lime: 'bg-lime',
    amber: 'bg-amber',
    crimson: 'bg-crimson',
    cyan: 'bg-cyan',
    muted: 'bg-muted',
  };
  return <span aria-hidden="true" className={cx('inline-block size-2 rotate-45', bg[tone])} />;
}

export function Wordmark({ subtitle, size = 'md' }: { subtitle?: string | undefined; size?: 'md' | 'xl' }) {
  return (
    <div className="flex items-baseline gap-2">
      <span
        aria-label={BRAND.name}
        className={cx(
          'font-display text-text font-bold tracking-[0.2em]',
          size === 'xl' ? 'text-5xl' : 'text-xl',
        )}
      >
        NO<span className="noad-wordmark-ad bg-volt text-on-volt ml-0.5 px-1">AD</span>
      </span>
      {subtitle !== undefined && <span className="text-muted font-mono text-[11px]">{subtitle}</span>}
    </div>
  );
}

/** "NOT ONE AD DISPLAYED" in the brand's mono caps. */
export function FullName({ className }: { className?: string }) {
  return (
    <span className={cx('text-muted font-mono text-[10px] tracking-[0.32em] uppercase', className)}>
      {BRAND.fullName}
    </span>
  );
}

/** "AD BLOCKING · PRIVACY · SECURITY · CONTROL" */
export function Pillars({ className }: { className?: string }) {
  return (
    <p className={cx('font-display text-xs font-semibold tracking-[0.28em] uppercase', className)}>
      {BRAND.pillars.map((p, i) => (
        <span key={p}>
          {i > 0 && <span className="text-volt px-2">·</span>}
          {p}
        </span>
      ))}
    </p>
  );
}
