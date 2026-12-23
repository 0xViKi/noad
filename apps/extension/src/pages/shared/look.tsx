/**
 * The two display choices (mode picker style, site controls layout) with a
 * preview: Dashboard → Settings → Appearance and the setup "Look" step.
 * They change only how the popup and Overview look, never what NoAd blocks.
 */
import type { KeyboardEvent } from 'react';
import type { ModePickerStyle, SiteLayout } from '@noad/shared-types';
import { MODE_PICKER_STYLES, SITE_LAYOUTS } from '@noad/shared-types';
import { ModeSelector, ScopeChip } from '@noad/ui-components';

export const MODE_PICKER_TEXT: Record<ModePickerStyle, { label: string; hint: string }> = {
  chip: { label: 'Sliding chip', hint: 'A chip slides to your mode.' },
  pips: { label: 'Level pips', hint: 'Buttons with 1 to 4 pips.' },
  cards: { label: 'Shield cards', hint: 'A hexagon fills a quarter per level.' },
};

export const SITE_LAYOUT_TEXT: Record<SiteLayout, { label: string; hint: string }> = {
  cards: { label: 'Two cards', hint: 'Tidy: each card opens a panel with all the details.' },
  tiles: { label: 'Tiles', hint: 'All settings visible as tiles; numbered fix steps.' },
  chips: { label: 'Chips', hint: 'One row of chips; the fixes as buttons.' },
};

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
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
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
}: {
  modePicker: ModePickerStyle;
  siteLayout: SiteLayout;
  onChange: (patch: { modePicker?: ModePickerStyle; siteLayout?: SiteLayout }) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-text text-sm">Mode picker style</span>
          <span className="text-muted text-xs">
            {MODE_PICKER_TEXT[modePicker].hint} In the popup and Overview.
          </span>
        </div>
        <Segmented
          label="Mode picker style"
          testId="look-mode-picker"
          disabled={disabled}
          value={modePicker}
          options={MODE_PICKER_STYLES.map((v) => ({ value: v, label: MODE_PICKER_TEXT[v].label }))}
          onChange={(v) => onChange({ modePicker: v })}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-text text-sm">Site controls layout</span>
          <span className="text-muted text-xs">
            {SITE_LAYOUT_TEXT[siteLayout].hint} Site settings and Site broken? in the popup.
          </span>
        </div>
        <Segmented
          label="Site controls layout"
          testId="look-site-layout"
          disabled={disabled}
          value={siteLayout}
          options={SITE_LAYOUTS.map((v) => ({ value: v, label: SITE_LAYOUT_TEXT[v].label }))}
          onChange={(v) => onChange({ siteLayout: v })}
        />
      </div>
      {/* A picture of the choice, not a control: hidden from assistive technology and not focusable. */}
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
    </div>
  );
}
