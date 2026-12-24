/**
 * The two display choices (mode picker style, popup style) with a preview:
 * Dashboard → Appearance and the setup "Look" step. They change only how the
 * popup and Overview look, never what NoAd blocks. The popup style is stored
 * as `ui.siteLayout` (its name from when it applied to the Site tab only).
 */
import type { KeyboardEvent, ReactNode } from 'react';
import type { Accent, ModePickerStyle, SiteLayout, UiSettings } from '@noad/shared-types';
import { ACCENTS, FONT_CHOICES, MODE_PICKER_STYLES, SITE_LAYOUTS } from '@noad/shared-types';
import { ACCENT_COLOURS, DISPLAY_FONTS, ModeSelector, ScopeChip, cx } from '@noad/ui-components';

export const MODE_PICKER_TEXT: Record<ModePickerStyle, { label: string; hint: string }> = {
  chip: { label: 'Sliding chip', hint: 'A chip slides to your mode.' },
  pips: { label: 'Level pips', hint: 'Buttons with 1 to 4 pips.' },
  cards: { label: 'Shield cards', hint: 'A hexagon fills a quarter per level.' },
  hexcells: { label: 'Hex cells', hint: 'Cells fill up to your mode, like a power cell.' },
  terminal: { label: 'Terminal', hint: 'A command line; your mode is the marked flag.' },
  ladder: { label: 'Threat ladder', hint: 'Steps from Light to Aggressive beside a meter.' },
};

export const SITE_LAYOUT_TEXT: Record<SiteLayout, { label: string; hint: string }> = {
  cards: { label: 'Cards', hint: 'Tidy: one card per topic; details open in a panel.' },
  tiles: { label: 'Tiles', hint: 'Everything visible at a glance, as tiles.' },
  chips: { label: 'Chips', hint: 'Compact: rows of chips, the shortest popup.' },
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
function StyleSketch({ value }: { value: SiteLayout }) {
  const cell = 'bg-surface2 border-line block border';
  return (
    <span
      aria-hidden="true"
      className={`bg-bg border-line grid h-12 gap-1 border p-1.5 ${
        value === 'cards'
          ? 'grid-rows-2'
          : value === 'tiles'
            ? 'grid-cols-4 grid-rows-2'
            : 'content-center gap-1.5'
      }`}
    >
      {value === 'cards' &&
        [0, 1].map((i) => <span key={i} className={`${cell} border-l-volt border-l-2`} />)}
      {value === 'tiles' && [0, 1, 2, 3, 4, 5, 6, 7].map((i) => <span key={i} className={cell} />)}
      {value === 'chips' &&
        ['w-3/4', 'w-11/12', 'w-1/2'].map((w) => <span key={w} className={`${cell} h-2 ${w}`} />)}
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
              on ? 'border-volt shadow-[inset_0_2px_0_var(--color-volt)]' : 'border-line hover:border-cyan'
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
                : 'border-line text-muted hover:text-text hover:border-cyan'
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
export function LayoutSketch({ layout }: { layout: SiteLayout }) {
  const cell = 'bg-surface2 border-line border';
  if (layout === 'cards')
    return (
      <div aria-hidden="true" className="grid grid-cols-2 gap-1.5">
        <div className={`${cell} flex flex-col gap-0.5 px-2 py-1.5`}>
          <span className="text-cyan text-[10px] font-semibold tracking-[0.12em] uppercase">
            Site settings
          </span>
          <span className="text-muted text-[10px]">defaults · no profile</span>
        </div>
        <div className={`${cell} flex flex-col gap-0.5 px-2 py-1.5`}>
          <span className="text-amber text-[10px] font-semibold tracking-[0.12em] uppercase">
            Site broken?
          </span>
          <span className="text-muted text-[10px]">3 fixes to try</span>
        </div>
      </div>
    );
  const names = ['Scripts', '3rd-party', 'Frames', 'Images', 'Cosmetic'];
  return (
    <div aria-hidden="true" className="flex flex-col gap-1.5">
      <div className="grid grid-cols-5 gap-1">
        {names.map((n) => (
          <span
            key={n}
            className={`noad-toggle ${layout === 'tiles' ? 'noad-toggle-tile' : 'noad-toggle-chip'}`}
            data-tone={n === 'Cosmetic' ? 'lime' : 'off'}
          >
            {n}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1">
        {['Use Light', 'Pause here', 'Logger'].map((f, i) => (
          <span key={f} className={`${cell} text-text flex items-center gap-1.5 px-2 py-1 text-[11px]`}>
            {layout === 'tiles' && (
              <span className="bg-volt text-on-volt grid size-4 place-items-center text-[10px] font-bold">
                {i + 1}
              </span>
            )}
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The two choices and a preview that follows them. */
export function LookChoices({
  modePicker,
  siteLayout,
  onChange,
  disabled = false,
  preview = true,
}: {
  modePicker: ModePickerStyle;
  siteLayout: SiteLayout;
  onChange: (patch: { modePicker?: ModePickerStyle; siteLayout?: SiteLayout }) => void;
  disabled?: boolean;
  /** The inline preview (setup). Appearance has its own live popup preview. */
  preview?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-text text-sm">Popup style</span>
          <span className="text-muted text-xs">
            One style for every popup tab: Site, Hide, Stats and Security.
          </span>
        </div>
        <ChoiceCards
          label="Popup style"
          testId="look-site-layout"
          disabled={disabled}
          value={siteLayout}
          options={SITE_LAYOUTS.map((v) => ({ value: v, ...SITE_LAYOUT_TEXT[v] }))}
          onChange={(v) => onChange({ siteLayout: v })}
          sketch={(v) => <StyleSketch value={v} />}
        />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-text text-sm">Mode picker style</span>
          <span className="text-muted text-xs">
            How the four protection modes look in the popup's Site tab and in Overview.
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
          <div className="max-w-[380px]">
            <LayoutSketch layout={siteLayout} />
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
