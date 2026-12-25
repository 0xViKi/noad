/**
 * Display choices with a preview: Dashboard → Appearance and the setup
 * "Look" step. The popup view (Simple or all controls, setup only) and the
 * mode picker style change only how the popup and Overview look, never what
 * NoAd blocks.
 */
import type { KeyboardEvent, ReactNode } from 'react';
import type { Accent, ModePickerStyle, PopupView, UiSettings } from '@noad/shared-types';
import { ACCENTS, FONT_CHOICES, MODE_PICKER_STYLES, POPUP_VIEWS } from '@noad/shared-types';
import { ACCENT_COLOURS, DISPLAY_FONTS, ModeSelector, ScopeChip, cx } from '@noad/ui-components';

export const MODE_PICKER_TEXT: Record<ModePickerStyle, { label: string; hint: string }> = {
  chip: { label: 'Sliding chip', hint: 'A chip slides to your mode.' },
  pips: { label: 'Level pips', hint: 'Buttons with 1 to 4 pips.' },
  cards: { label: 'Shield cards', hint: 'A hexagon fills a quarter per level.' },
  hexcells: { label: 'Hex cells', hint: 'Cells fill up to your mode, like a power cell.' },
  terminal: { label: 'Terminal', hint: 'A command line; your mode is the marked flag.' },
  ladder: { label: 'Threat ladder', hint: 'Steps from Light to Aggressive beside a meter.' },
};

export const POPUP_VIEW_TEXT: Record<PopupView, { label: string; hint: string }> = {
  simple: { label: 'Simple', hint: 'Three switches and four tools for the site you are on.' },
  advanced: { label: 'All controls', hint: 'Site, Hide, Page and Security views in a side rail.' },
};

/** Arrow keys move the choice in a radio group (the ARIA pattern). */
function arrowStep(e: KeyboardEvent<HTMLElement>): number {
  return e.key === 'ArrowRight' || e.key === 'ArrowDown'
    ? 1
    : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
      ? -1
      : 0;
}

/** A small picture of a popup style (not interactive). */
/** A small picture of a popup view: the rail and the body. */
function ViewSketch({ value }: { value: PopupView }) {
  const cell = 'bg-surface2 border-line block border';
  return (
    <span aria-hidden="true" className="bg-bg border-line flex h-12 gap-1 border p-1">
      <span className="bg-surface border-line flex w-3 flex-col items-center gap-0.5 border py-0.5">
        <span className="bg-volt block size-1.5 rounded-full" />
        {value === 'advanced' &&
          [0, 1, 2, 3].map((i) => <span key={i} className="bg-line block h-1 w-1.5" />)}
      </span>
      {value === 'simple' ? (
        <span className="flex flex-1 flex-col gap-0.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`${cell} flex h-2 items-center justify-end px-0.5`}>
              <span className="bg-volt block h-1 w-2" />
            </span>
          ))}
          <span className="grid flex-1 grid-cols-4 gap-0.5">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cell} />
            ))}
          </span>
        </span>
      ) : (
        <span className="grid flex-1 grid-cols-4 grid-rows-3 gap-0.5">
          <span className={`${cell} col-span-4`} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <span key={i} className={cell} />
          ))}
        </span>
      )}
    </span>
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
}: {
  label: string;
  options: readonly { value: T; label: string; hint: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
  sketch?: (v: T) => ReactNode;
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
      className="grid grid-cols-1 gap-2 sm:grid-cols-3"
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
            <span className="text-muted text-xs leading-snug">{o.hint}</span>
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

/** A small picture of a site controls layout (not interactive). */
/** The popup view (setup only) and the mode picker style, with a preview. */
export function LookChoices({
  modePicker,
  popupView,
  onChange,
  disabled = false,
  preview = true,
}: {
  modePicker: ModePickerStyle;
  /** The setup step asks Simple or All controls; Appearance has its own rows. */
  popupView?: PopupView;
  onChange: (patch: { modePicker?: ModePickerStyle; popupView?: PopupView }) => void;
  disabled?: boolean;
  /** The inline preview (setup). Appearance has its own live popup preview. */
  preview?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {popupView !== undefined && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-text text-sm">Popup</span>
            <span className="text-muted text-xs">
              The switch at the top of the popup's side rail changes it at any time (key S).
            </span>
          </div>
          <ChoiceCards
            label="Popup view"
            testId="look-popup-view"
            disabled={disabled}
            value={popupView}
            options={POPUP_VIEWS.map((v) => ({ value: v, ...POPUP_VIEW_TEXT[v] }))}
            onChange={(v) => onChange({ popupView: v })}
            sketch={(v) => <ViewSketch value={v} />}
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-text text-sm">Mode picker style</span>
          <span className="text-muted text-xs">
            How the four protection modes look in the popup's Site view and in Overview.
          </span>
        </div>
        <ChoiceCards
          label="Mode picker style"
          testId="look-mode-picker"
          disabled={disabled}
          value={modePicker}
          options={MODE_PICKER_STYLES.map((v) => ({ value: v, ...MODE_PICKER_TEXT[v] }))}
          onChange={(v) => onChange({ modePicker: v })}
        />
      </div>
      {/* A picture of the choice, not a control: hidden from assistive technology and not focusable. */}
      {preview && (
        <div
          className="border-line flex flex-col gap-2 border border-dashed p-3"
          data-testid="look-preview"
          aria-hidden="true"
          inert
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted text-[11px] tracking-[0.16em] uppercase">Preview</span>
            <ScopeChip
              label="Preview: apply the mode to"
              value="all"
              options={[
                { value: 'all', label: 'All sites' },
                { value: 'site', label: 'This site' },
              ]}
              onChange={() => undefined}
            />
          </div>
          <div className="max-w-[380px]">
            <ModeSelector compact look={modePicker} value="medium" onChange={() => undefined} />
          </div>
        </div>
      )}
    </div>
  );
}

export const THEME_TEXT: Record<UiSettings['theme'], string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  contrast: 'High contrast',
};
export const FONT_TEXT: Record<UiSettings['font'], string> = {
  grotesk: 'Space Grotesk',
  orbitron: 'Orbitron',
  chakra: 'Chakra Petch',
  oxanium: 'Oxanium',
  audiowide: 'Audiowide',
};
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Six colour swatches as a radio group. */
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

/** The five heading fonts, each shown in its own face. */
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
