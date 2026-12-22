import { useId, type KeyboardEvent } from 'react';
import { MODES, type ProtectionMode } from '@noad/shared-types';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** What each mode adds. Keep in step with the catalog's minMode values. */
export const MODE_INFO: Record<ProtectionMode, { label: string; adds: string }> = {
  light: { label: 'Light', adds: 'Ads, plus the fixes that keep sites working.' },
  medium: { label: 'Medium', adds: 'Light, plus trackers, analytics and badware (scam and malware) sites.' },
  strong: { label: 'Strong', adds: 'Medium, plus annoyances and cookie notices.' },
  aggressive: {
    label: 'Aggressive',
    adds: 'Strong, plus hosts lists and all third-party scripts and frames. Expect some sites to break.',
  },
};

/**
 * An on/off switch (role="switch") drawn as a two-part ON | OFF button: the
 * lit half shows the state, so the state does not depend on colour alone.
 * Styles: `.noad-switch` in theme.css.
 */
export function PowerSwitch({
  on,
  onChange,
  label,
  disabled = false,
  size = 'md',
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      data-size={size}
      className="noad-switch group shrink-0"
    >
      <span aria-hidden="true" className="noad-switch-track">
        <span className="noad-switch-half" data-lit={on || undefined}>
          ON
        </span>
        <span className="noad-switch-half" data-lit={!on || undefined}>
          OFF
        </span>
      </span>
    </button>
  );
}

/**
 * The four protection modes as a stepped track (a radio group): arrow keys
 * move between stops, as on a slider.
 */
export function ModeSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: ProtectionMode;
  onChange: (mode: ProtectionMode) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const id = useId();
  const index = MODES.indexOf(value);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -1
          : 0;
    if (step === 0 || disabled) return;
    e.preventDefault();
    const next = MODES[Math.min(MODES.length - 1, Math.max(0, index + step))]!;
    if (next !== value) onChange(next);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`);
    el?.focus();
  };
  return (
    <div className="flex flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="Protection mode"
        aria-describedby={`${id}-desc`}
        onKeyDown={onKey}
        className={cx('relative grid grid-cols-4 gap-1', disabled && 'opacity-50')}
      >
        {/* Track: fills up to the selected stop. */}
        <div
          aria-hidden="true"
          className="bg-surface2 absolute top-[11px] right-[12.5%] left-[12.5%] h-0.5"
        />
        <div
          aria-hidden="true"
          className="bg-volt light:bg-text absolute top-[11px] left-[12.5%] h-0.5 transition-[width] duration-150"
          style={{ width: `${(index / (MODES.length - 1)) * 75}%` }}
        />
        {MODES.map((mode, i) => {
          const selected = mode === value;
          const reached = i <= index;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              data-mode={mode}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(mode)}
              className="group relative flex flex-col items-center gap-1.5 disabled:cursor-not-allowed"
            >
              <span
                aria-hidden="true"
                className={cx(
                  'relative z-10 size-6 rotate-45 border-2 transition-colors duration-150',
                  selected
                    ? 'border-volt bg-volt light:border-text'
                    : reached
                      ? 'border-volt bg-surface light:border-text'
                      : 'border-line bg-surface group-hover:border-volt/60 group-hover:bg-volt/10',
                )}
              />
              <span
                className={cx(
                  'font-display text-[11px] font-semibold tracking-wider uppercase',
                  selected ? 'text-text' : 'text-muted group-hover:text-text transition-colors duration-150',
                )}
              >
                {MODE_INFO[mode].label}
              </span>
            </button>
          );
        })}
      </div>
      <p id={`${id}-desc`} className={cx('text-muted', compact ? 'text-[11px] leading-snug' : 'text-xs')}>
        {MODE_INFO[value].adds}
      </p>
    </div>
  );
}
