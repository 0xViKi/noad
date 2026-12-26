/** The choice controls of Dashboard → Appearance and the first setup. */
import type { KeyboardEvent, ReactNode } from 'react';
import type { Accent, ModePickerStyle, ReaderPrefs, UiSettings } from '@noad/shared-types';
import { ACCENTS, FONT_CHOICES } from '@noad/shared-types';
import { ACCENT_COLOURS, DISPLAY_FONTS, cx } from '@noad/ui-components';

export const MODE_PICKER_TEXT: Record<ModePickerStyle, { label: string; hint: string }> = {
  chip: { label: 'Sliding chip', hint: 'A chip slides to your mode.' },
  pips: { label: 'Level pips', hint: 'Buttons with 1 to 4 pips.' },
  cards: { label: 'Shield cards', hint: 'A hexagon fills a quarter per level.' },
  hexchain: { label: 'Hex chain', hint: 'Numbered hexes on a line; the line fills up to your mode.' },
};

/** Arrow keys move the choice in a radio group (the ARIA pattern). */
function arrowStep(e: KeyboardEvent<HTMLElement>): number {
  return e.key === 'ArrowRight' || e.key === 'ArrowDown'
    ? 1
    : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
      ? -1
      : 0;
}

/** Two or three small cards, each a picture and a name. */
export function SmallCards<T extends string>(props: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
  sketch: (v: T) => ReactNode;
}) {
  const three = props.options.length === 3;
  return (
    <ChoiceCards
      {...props}
      columns={three ? 3 : 2}
      className={cx('shrink-0', three ? 'max-w-[340px] grid-cols-3' : 'w-[224px] grid-cols-2')}
    />
  );
}

/** A radio group of cards, each with a label, a hint and an optional sketch. */
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  testId,
  sketch,
  columns = 3,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
  sketch?: (v: T) => ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = arrowStep(e);
    if (step === 0 || disabled) return;
    e.preventDefault();
    const focused = (e.target as HTMLElement).dataset['value'];
    const i = options.findIndex((o) => o.value === (focused ?? value));
    const next = options[(i + step + options.length) % options.length]!;
    onChange(next.value);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx(
        'grid gap-2',
        columns === 4
          ? 'grid-cols-2 sm:grid-cols-4'
          : columns === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-3',
        className,
      )}
      onKeyDown={onKey}
      data-testid={testId}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            aria-description={o.hint}
            data-value={o.value}
            tabIndex={on ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`bg-surface2 flex min-w-0 flex-col gap-1.5 border p-2.5 text-left transition-colors duration-150 disabled:opacity-50 ${
              on ? 'border-volt shadow-[inset_0_2px_0_var(--color-volt)]' : 'border-line hover:border-accent'
            }`}
          >
            {sketch?.(o.value)}
            <span className="text-text text-sm font-semibold">{o.label}</span>
            {o.hint && <span className="text-muted text-xs leading-snug">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A row of radio buttons (arrow keys move, as the ARIA pattern asks). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  testId,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = arrowStep(e);
    if (step === 0 || disabled) return;
    e.preventDefault();
    // Step from the focused option: the saved value can lag behind fast key presses.
    const focused = (e.target as HTMLElement).dataset['value'];
    const i = options.findIndex((o) => o.value === (focused ?? value));
    const next = options[(i + step + options.length) % options.length]!;
    onChange(next.value);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex flex-wrap gap-1"
      onKeyDown={onKey}
      data-testid={testId}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-value={o.value}
            tabIndex={on ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`border px-3 py-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors duration-150 disabled:opacity-50 ${
              on
                ? 'bg-volt text-on-volt border-volt'
                : 'border-line text-muted hover:text-text hover:border-accent'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const THEME_TEXT: Record<UiSettings['theme'], string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  contrast: 'High contrast',
};
export const READER_THEME_TEXT: Record<ReaderPrefs['theme'], string> = {
  auto: 'Follow system',
  light: 'Light',
  paper: 'Paper',
  sepia: 'Sepia',
  dark: 'Dark',
  oled: 'OLED black',
  contrast: 'High contrast',
  cyberpunk: 'Cyberpunk',
};
export const FONT_TEXT: Record<UiSettings['font'], string> = {
  grotesk: 'Space Grotesk',
  rajdhani: 'Rajdhani',
  exo: 'Exo 2',
};
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** The accent colour swatches as a radio group. */
export function AccentPicker({
  value,
  onChange,
  disabled,
}: {
  value: Accent;
  onChange: (a: Accent) => void;
  disabled: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Accent colour"
      className="flex flex-wrap gap-2"
      data-testid="appearance-accent"
      onKeyDown={(e) => {
        const step =
          e.key === 'ArrowRight' || e.key === 'ArrowDown'
            ? 1
            : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
              ? -1
              : 0;
        if (step === 0 || disabled) return;
        e.preventDefault();
        const next = ACCENTS[(ACCENTS.indexOf(value) + step + ACCENTS.length) % ACCENTS.length]!;
        onChange(next);
        e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus();
      }}
    >
      {ACCENTS.map((a) => {
        const on = a === value;
        return (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={cap(a)}
            title={cap(a)}
            data-value={a}
            tabIndex={on ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(a)}
            // The swatch and the name on one row; the width follows the name.
            className={cx(
              'inline-flex w-auto items-center gap-2 border py-1.5 pr-3 pl-1.5 text-[11px] tracking-wider uppercase',
              on ? 'border-accent text-text' : 'border-line text-muted hover:text-text',
            )}
            style={on ? { boxShadow: `inset 0 0 0 1px ${ACCENT_COLOURS[a].fill}` } : undefined}
          >
            <span
              aria-hidden="true"
              className="block size-5 shrink-0"
              style={{ background: ACCENT_COLOURS[a].fill }}
            />
            {a}
          </button>
        );
      })}
    </div>
  );
}

/** The three heading fonts, each shown in its own face. */
export function FontChoices({
  value,
  onChange,
  disabled = false,
}: {
  value: UiSettings['font'];
  onChange: (f: UiSettings['font']) => void;
  disabled?: boolean;
}) {
  return (
    <ChoiceCards
      label="Heading font"
      testId="appearance-font"
      disabled={disabled}
      value={value}
      options={FONT_CHOICES.map((f) => ({
        value: f,
        label: FONT_TEXT[f],
        hint: f === 'grotesk' ? 'The default. Body text is always Inter.' : 'Body text stays Inter.',
      }))}
      sketch={(f) => (
        <span
          aria-hidden="true"
          className="text-text text-lg font-bold"
          style={{ fontFamily: DISPLAY_FONTS[f] }}
        >
          NOAD 1,284
        </span>
      )}
      onChange={onChange}
    />
  );
}
