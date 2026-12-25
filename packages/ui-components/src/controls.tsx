import { useId, type KeyboardEvent } from 'react';
import { MODES, type ModePickerStyle, type ProtectionMode, type SwitchStyle } from '@noad/shared-types';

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

/** Short "what it adds" lines for the mode cards (Shield cards style). */
export const MODE_SHORT: Record<ProtectionMode, string> = {
  light: 'ads',
  medium: '+ trackers',
  strong: '+ annoyances',
  aggressive: '+ hosts lists',
};

/**
 * An on/off switch (role="switch"): a chip slides to ON or OFF, so the state
 * shows in its place and its text, not in colour alone. Styles: `.noad-switch`
 * in theme.css (150 ms; instant with reduced motion).
 */
export function PowerSwitch({
  on,
  onChange,
  label,
  disabled = false,
  size = 'md',
  look,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  /** A switch style for this switch only (the Appearance samples); else the saved style. */
  look?: SwitchStyle;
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
      data-look={look}
      className="noad-switch group shrink-0"
    >
      <span aria-hidden="true" className="noad-switch-track">
        <span className="noad-switch-half">ON</span>
        <span className="noad-switch-half">OFF</span>
        <span className="noad-switch-chip">{on ? 'ON' : 'OFF'}</span>
      </span>
    </button>
  );
}

/** A picture of a switch in one style, on and off (not a control: the Appearance samples). */
export function SwitchSample({ look }: { look: SwitchStyle }) {
  return (
    <span aria-hidden="true" className="flex items-center gap-2">
      {[true, false].map((on) => (
        <span key={String(on)} className="noad-switch" data-look={look} aria-checked={on}>
          <span className="noad-switch-track">
            <span className="noad-switch-half">ON</span>
            <span className="noad-switch-half">OFF</span>
            <span className="noad-switch-chip">{on ? 'ON' : 'OFF'}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

/** Arrow keys move along a row of radio buttons (the ARIA radio group pattern). */
function useRadioKeys<T extends string>(
  values: readonly T[],
  value: T,
  onChange: (v: T) => void,
  disabled: boolean,
  attr: string,
) {
  return (e: KeyboardEvent<HTMLDivElement>) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -1
          : 0;
    if (step === 0 || disabled) return;
    e.preventDefault();
    // Step from the focused option: the saved value can lag behind fast key presses.
    const focused = (e.target as HTMLElement).getAttribute(attr) as T | null;
    const index = values.indexOf(focused ?? value);
    const next = values[Math.min(values.length - 1, Math.max(0, index + step))]!;
    if (next !== (focused ?? value)) onChange(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[${attr}="${next}"]`)?.focus();
  };
}

/** A two-way choice as a chip in the accent colour that slides (All sites | This site). */
export function ScopeChip<T extends string>({
  options,
  value,
  onChange,
  label,
  testIdPrefix,
}: {
  options: readonly [{ value: T; label: string }, { value: T; label: string }];
  value: T;
  onChange: (v: T) => void;
  label: string;
  testIdPrefix?: string;
}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div className="noad-scope" role="group" aria-label={label} data-at={index}>
      <span aria-hidden="true" className="noad-scope-chip" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          data-testid={testIdPrefix ? `${testIdPrefix}-${o.value}` : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The hexagon of a mode card: one quarter fills per level. */
function ModeHex({ level }: { level: number }) {
  const hex = 'M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z';
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="noad-mode-hex">
      <path d={hex} className="noad-mode-hex-base" />
      <path d={hex} pathLength={100} strokeDasharray={`${level * 25} 100`} className="noad-mode-hex-fill" />
    </svg>
  );
}

/**
 * The four protection modes as a radio group, in one of four looks (a
 * display setting): a sliding chip, level pips, shield cards or a hex chain.
 * Arrow keys move between modes in every look.
 */
export function ModeSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
  look = 'chip',
}: {
  value: ProtectionMode;
  onChange: (mode: ProtectionMode) => void;
  disabled?: boolean;
  compact?: boolean;
  look?: ModePickerStyle;
}) {
  const id = useId();
  const index = MODES.indexOf(value);
  const onKey = useRadioKeys(MODES, value, onChange, disabled, 'data-mode');
  return (
    <div className="flex flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="Protection mode"
        aria-describedby={`${id}-desc`}
        onKeyDown={onKey}
        data-look={look}
        data-at={index}
        className={cx('noad-modes', disabled && 'opacity-50')}
      >
        {look === 'chip' && <span aria-hidden="true" className="noad-modes-chip" />}
        {MODES.map((mode, i) => {
          const selected = mode === value;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={MODE_INFO[mode].label}
              data-mode={mode}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(mode)}
              className="noad-mode"
            >
              {look === 'pips' && (
                <span aria-hidden="true" className="noad-pips">
                  {MODES.map((m, j) => (
                    <span key={m} data-on={j <= i || undefined} />
                  ))}
                </span>
              )}
              {look === 'cards' && <ModeHex level={i + 1} />}
              {look === 'hexchain' && (
                <span aria-hidden="true" className="noad-chain-hex" data-on={i <= index || undefined}>
                  {i + 1}
                </span>
              )}
              <span className="noad-mode-label">
                {look === 'cards' ? MODE_INFO[mode].label : MODE_LABEL_SHORT[mode]}
              </span>
              {look === 'cards' && <span className="noad-mode-sub">{MODE_SHORT[mode]}</span>}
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

/** Mode names that fit a quarter of the 380 px popup. */
const MODE_LABEL_SHORT: Record<ProtectionMode, string> = {
  light: 'Light',
  medium: 'Medium',
  strong: 'Strong',
  aggressive: 'Aggr.',
};
