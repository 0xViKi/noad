/**
 * The display settings as rows of controls, and the popup preview: used by
 * Dashboard → Appearance and by the first setup, so both offer the same
 * choices.
 */
import { useEffect, useRef } from 'react';
import type { ConfigPatch, NoticeStyle, UiSettings } from '@noad/shared-types';
import {
  DASHBOARD_STARTS,
  DENSITIES,
  MODE_PICKER_STYLES,
  MOTIONS,
  NOTICE_STYLES,
  NUMBER_STYLES,
  PAUSED_ACCENT,
  POPUP_OPENS,
  POPUP_SIZE,
  POPUP_STARTS,
  POPUP_TEXT_SIZES,
  POWER_STYLES,
  SHAPES,
  SWITCH_STYLES,
  THEMES,
  toolLook,
} from '@noad/shared-types';
import { NOTICE_SAMPLE, noticePreview, showPopupNotice } from '@noad/cosmetic-engine/popup-notice';
import { ACCENT_COLOURS, Button, ModeSelector, SwitchSample, cx, formatCount } from '@noad/ui-components';
import { AccentPicker, ChoiceCards, FontChoices, Segmented, THEME_TEXT, MODE_PICKER_TEXT } from './look.tsx';

export interface RowsProps {
  u: UiSettings;
  busy: boolean;
  /** Saves a change. */
  ui: (patch: NonNullable<ConfigPatch['ui']>) => void;
}

export const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Popup view names: the stored value `stats` is the Page view since 3.1.1. */
export const tabName = (t: string) => (t === 'stats' ? 'Page' : t === 'last' ? 'Last used' : cap(t));
export const OPENS_TEXT: Record<UiSettings['popupOpens'], string> = {
  last: 'Last view used',
  simple: 'Always Simple',
  advanced: 'Always Advanced',
};
const POPUP_ZOOM = { small: 0.92, medium: 1, large: 1.1 } as const;
const opts = <T extends string>(values: readonly T[], label: (v: T) => string = cap) =>
  values.map((value) => ({ value, label: label(value) }));

export const SHAPE_TEXT: Record<UiSettings['shape'], { label: string; hint: string }> = {
  neon: { label: 'Neon', hint: 'A glowing outline in the accent colour.' },
  notch: { label: 'Notch', hint: 'Two cut corners; the edge fades from the accent at the top left.' },
  frame: { label: 'Frame', hint: 'Glowing corner brackets that grow under the pointer.' },
  rail: { label: 'Rail', hint: 'An accent bar on the left side that lights up under the pointer.' },
};
export const SWITCH_TEXT: Record<UiSettings['switchStyle'], { label: string; hint: string }> = {
  segmented: { label: 'Segmented', hint: 'A chip slides between ON and OFF.' },
  pill: { label: 'Glow pill', hint: 'A round knob slides right when on, with a glow.' },
  rocker: { label: 'Rocker I/O', hint: 'Two keys; the pressed key shows I (on) or O (off).' },
};
export const POWER_TEXT: Record<UiSettings['powerStyle'], { label: string; hint: string }> = {
  hex: { label: 'Hex ring', hint: 'A hexagon ring; dashed when off.' },
  reactor: { label: 'Reactor core', hint: 'A glowing core in turning rings.' },
  keycap: { label: 'Keycap', hint: 'A large key that stays down when off.' },
  slide: { label: 'Slide bolt', hint: 'Slide right to engage, left to disengage.' },
  dial: { label: 'Rotary dial', hint: 'A knob that turns between OFF and ON.' },
};
export const MOTION_TEXT: Record<UiSettings['motion'], string> = {
  full: 'Full',
  reduced: 'Reduced',
  off: 'Off',
};
/** What each Motion level plays. */
const MOTION_HINT: Record<UiSettings['motion'], string> = {
  full: 'The sidebar marker trail, the background sweep, charts that grow, counting numbers, the panel hover glow and the surge when NoAd turns on or off.',
  reduced:
    'No movement: things change at once. If your system asks for reduced motion, Full acts as Reduced.',
  off: 'No animation at all.',
};

export const NOTICE_TEXT: Record<NoticeStyle, { label: string; hint: string }> = {
  card: { label: 'Card', hint: 'Everything at once: the address, the reason and the buttons.' },
  slim: { label: 'Slim', hint: 'One line. The reason and the buttons open under the pointer.' },
};

/** A row: a label and a hint on the left, the control on the right. */
export function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="border-line flex flex-wrap items-center justify-between gap-3 border-t pt-3 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-text text-sm">{label}</span>
        {hint && <span className="text-muted text-xs">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** The toolbar icon with its badge, as the browser shows it. */
function BadgeSample({
  fill,
  ink,
  text,
  grey = false,
  src = '/icons/32.png',
}: {
  fill: string;
  ink: string;
  text: string;
  grey?: boolean;
  src?: string;
}) {
  return (
    <span aria-hidden="true" className="relative inline-block size-8 shrink-0">
      <img src={src} alt="" className={cx('size-8', grey && 'grayscale')} />
      {text && (
        <span
          className="absolute -right-2 -bottom-1 rounded-[3px] px-1 font-mono text-[10px] leading-4 font-bold"
          style={{ background: fill, color: ink }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

/** A picture of the popup with the chosen settings (not a control): the rail and the view it opens in. */
export function PopupPreview({ ui }: { ui: UiSettings }) {
  const zoom = POPUP_ZOOM[ui.popupText];
  const scale = 280 / (POPUP_SIZE.width * zoom);
  const advanced = ui.popupOpens === 'advanced' || (ui.popupOpens === 'last' && ui.popupView === 'advanced');
  const start = ui.popupStart === 'last' ? 'site' : ui.popupStart;
  const cell = 'bg-surface2 border-line border';
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="look-preview"
      className="border-line bg-bg overflow-hidden border"
      style={{ width: 280, height: Math.round(POPUP_SIZE.height * zoom * scale) }}
    >
      <div
        style={{ width: POPUP_SIZE.width, height: POPUP_SIZE.height, zoom: zoom * scale }}
        className="flex text-[13px]"
      >
        <div className="bg-surface border-line flex w-12 shrink-0 flex-col items-center gap-1 border-r py-2">
          <img src={`/icons/${ui.accent}/48.png`} alt="" className="size-7" />
          <span className="bg-surface2 border-line text-muted font-display relative grid h-[46px] w-7 grid-rows-2 place-items-center border p-[2px] text-[11px] leading-none font-bold">
            <span>S</span>
            <span>A</span>
            <span
              className={`noad-view-knob bg-volt text-on-volt absolute inset-x-[2px] top-[2px] grid h-5 place-items-center ${advanced ? 'translate-y-5' : ''}`}
            >
              {advanced ? 'A' : 'S'}
            </span>
          </span>
          <span className="text-accent text-[8px] font-bold uppercase">{advanced ? 'Adv.' : 'Simple'}</span>
          {advanced &&
            POPUP_STARTS.filter((t) => t !== 'last').map((t) => (
              <span
                key={t}
                className={cx(
                  'grid h-9 w-11 place-items-center text-[8px] font-semibold uppercase',
                  t === start ? 'noad-rail-on text-accent' : 'text-muted',
                )}
              >
                {tabName(t).slice(0, 4)}
              </span>
            ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="bg-volt block h-0.5" />
          <div className="flex items-center gap-3 px-3.5 py-3">
            <span className="font-display text-text text-2xl font-bold">{formatCount(47)}</span>
            <span className="flex flex-col">
              <span className="text-text font-semibold">news.example</span>
              <span className="text-muted text-[11px]">Protected · Medium</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3">
            {advanced ? (
              <>
                <ModeSelector compact look={ui.modePicker} value="medium" onChange={() => undefined} />
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className={`${cell} h-10`} />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`${cell} h-9`} />
                  ))}
                </div>
              </>
            ) : (
              <>
                {['Protect this site', 'Hide page clutter', 'Block pop-ups'].map((t) => (
                  <span
                    key={t}
                    className={`${cell} text-text flex items-center justify-between px-3 py-2 text-xs`}
                  >
                    {t}
                    <span className="bg-lime h-3 w-6" />
                  </span>
                ))}
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className={`${cell} h-10`} />
                  ))}
                </div>
              </>
            )}
            <span className={`${cell} flex-1`} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Theme and accent. */
export function ColourRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <Row label="Theme" hint="High contrast: black and white with yellow, for low vision.">
        <Segmented
          label="Theme"
          testId="appearance-theme"
          disabled={busy}
          value={u.theme}
          options={opts(THEMES, (t) => THEME_TEXT[t])}
          onChange={(theme) => ui({ theme })}
        />
      </Row>
      <Row label="Accent colour" hint="Buttons, the open section and the toolbar badge.">
        <AccentPicker value={u.accent} disabled={busy} onChange={(accent) => ui({ accent })} />
      </Row>
    </>
  );
}

/** The toolbar icon in its three states. */
export function ToolbarIcons({ accent }: { accent: UiSettings['accent'] }) {
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-3">
      <span className="text-text text-sm">Toolbar icon</span>
      <ul className="flex flex-col gap-3 text-sm" data-testid="appearance-toolbar">
        <li className="flex items-center gap-4">
          <BadgeSample
            fill={ACCENT_COLOURS[accent].fill}
            ink={ACCENT_COLOURS[accent].onFill}
            text="14"
            src={`/icons/${accent}/32.png`}
          />
          <span className="text-muted">
            <span className="text-text">Protecting:</span> the number blocked on the page, in the accent
            colour.
          </span>
        </li>
        <li className="flex items-center gap-4">
          <BadgeSample fill="" ink="" text="" src={`/icons/${accent}/paused-32.png`} />
          <span className="text-muted">
            <span className="text-text">Paused on the site:</span> the same logo with a pause dot in{' '}
            {PAUSED_ACCENT[accent]}, the opposite of {accent}, and no number.
          </span>
        </li>
        <li className="flex items-center gap-4">
          <BadgeSample fill="" ink="" text="" grey />
          <span className="text-muted">
            <span className="text-text">Off on all sites:</span> a grey icon and no number.
          </span>
        </li>
      </ul>
    </div>
  );
}

/** Font, shape, switches, grid, numbers and density. */
export function StyleRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-text text-sm">Heading font</span>
        <FontChoices value={u.font} disabled={busy} onChange={(font) => ui({ font })} />
      </div>
      <div className="border-line flex flex-col gap-2 border-t pt-3">
        <span className="text-text text-sm">Panel shape</span>
        <ChoiceCards
          label="Panel shape"
          testId="appearance-shape"
          disabled={busy}
          value={u.shape}
          options={SHAPES.map((v) => ({ value: v, ...SHAPE_TEXT[v] }))}
          onChange={(shape) => ui({ shape })}
        />
      </div>
      <div className="border-line flex flex-col gap-2 border-t pt-3">
        <span className="text-text text-sm">Switch style</span>
        <span className="text-muted text-xs">Every on/off switch. On is always lime and off magenta.</span>
        <ChoiceCards
          label="Switch style"
          testId="appearance-switch"
          disabled={busy}
          value={u.switchStyle}
          options={SWITCH_STYLES.map((v) => ({ value: v, ...SWITCH_TEXT[v] }))}
          sketch={(v) => <SwitchSample look={v} />}
          onChange={(switchStyle) => ui({ switchStyle })}
        />
      </div>
      <Row label="Background grid" hint="Faint grid lines behind the dashboard and setup pages.">
        <Segmented
          label="Background grid"
          testId="appearance-grid"
          disabled={busy}
          value={u.grid ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(v) => ui({ grid: v === 'on' })}
        />
      </Row>
      <Row label="Numbers" hint="Large counts in full or short.">
        <Segmented
          label="Number style"
          testId="appearance-numbers"
          disabled={busy}
          value={u.numbers}
          options={opts(NUMBER_STYLES, (n) => (n === 'full' ? '1,284' : '1.3K'))}
          onChange={(numbers) => ui({ numbers })}
        />
      </Row>
      <Row label="Density" hint="Compact makes text and spacing about 10% smaller.">
        <Segmented
          label="Density"
          testId="appearance-density"
          disabled={busy}
          value={u.density}
          options={opts(DENSITIES)}
          onChange={(density) => ui({ density })}
        />
      </Row>
    </>
  );
}

/** What the popup opens on and how it looks, and the pop-up notice. */
export function PopupRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <div className="flex flex-col gap-4" data-testid="appearance-look">
        <Row
          label="Opens in"
          hint="Simple: three switches and six tools. Advanced: the Site, Hide, Page and Security views."
        >
          <Segmented
            label="Popup opens in"
            testId="appearance-popup-opens"
            disabled={busy}
            value={u.popupOpens}
            options={POPUP_OPENS.map((value) => ({ value, label: OPENS_TEXT[value] }))}
            onChange={(popupOpens) => ui({ popupOpens })}
          />
        </Row>
        <Row label="Advanced opens on" hint="The view the Advanced popup shows first.">
          <Segmented
            label="Advanced popup opens on"
            testId="appearance-popup-start"
            disabled={busy}
            value={u.popupStart}
            options={opts(POPUP_STARTS, tabName)}
            onChange={(popupStart) => ui({ popupStart })}
          />
        </Row>
        <div className="border-line flex flex-col gap-2 border-t pt-3">
          <span className="text-text text-sm">Mode picker style</span>
          <span className="text-muted text-xs">
            How the four protection modes look in the popup&apos;s Site view and in Overview.
          </span>
          <ChoiceCards
            label="Mode picker style"
            testId="look-mode-picker"
            disabled={busy}
            value={u.modePicker}
            options={MODE_PICKER_STYLES.map((v) => ({ value: v, ...MODE_PICKER_TEXT[v] }))}
            onChange={(modePicker) => ui({ modePicker })}
          />
        </div>
        <Row
          label="Text size"
          hint="Scales the whole popup: about 423 × 442 px small, 460 × 480 medium, 506 × 528 large."
        >
          <Segmented
            label="Popup text size"
            testId="appearance-popup-text"
            disabled={busy}
            value={u.popupText}
            options={opts(POPUP_TEXT_SIZES)}
            onChange={(popupText) => ui({ popupText })}
          />
        </Row>
        <NoticeRow u={u} busy={busy} ui={ui} />
        <p className="text-muted border-line border-t pt-3 text-xs" data-testid="appearance-size">
          The popup has one size: 460 × 480 px at medium text; a long view scrolls inside. Keys in the popup:
          S Simple or Advanced, 1 to 4 the Advanced views, P pause or resume, Z zapper, E picker, R Reader, L
          Logger. The popup follows Motion too: hover glow and counting numbers with Full, none with Reduced
          or Off.
        </p>
      </div>
    </>
  );
}

/** What the dashboard opens on, and the power button. */
export function DashboardRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <Row label="Opens on">
        <Segmented
          label="Dashboard opens on"
          testId="appearance-dashboard-start"
          disabled={busy}
          value={u.dashboardStart}
          options={opts(DASHBOARD_STARTS, (d) => (d === 'last' ? 'Last section' : 'Overview'))}
          onChange={(dashboardStart) => ui({ dashboardStart })}
        />
      </Row>
      <div className="border-line flex flex-col gap-2 border-t pt-3">
        <span className="text-text text-sm">Power button</span>
        <span className="text-muted text-xs">The NoAd on all sites switch in Overview → Power.</span>
        <ChoiceCards
          label="Power button"
          testId="appearance-power"
          disabled={busy}
          value={u.powerStyle}
          options={POWER_STYLES.map((v) => ({ value: v, ...POWER_TEXT[v] }))}
          onChange={(powerStyle) => ui({ powerStyle })}
        />
      </div>
    </>
  );
}

/** The animation level. */
export function MotionRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <div className="flex flex-col gap-3" data-testid="appearance-fx">
        <Row label="Motion" hint={MOTION_HINT[u.motion]}>
          <Segmented
            label="Motion"
            testId="appearance-motion"
            disabled={busy}
            value={u.motion}
            options={opts(MOTIONS, (m) => MOTION_TEXT[m])}
            onChange={(motion) => ui({ motion })}
          />
        </Row>
      </div>
    </>
  );
}

/** A picture of the pop-up notice in one style, with the current theme, accent and shape. */
function NoticeSample({ look, u }: { look: NoticeStyle; u: UiSettings }) {
  const box = useRef<HTMLSpanElement>(null);
  const { theme, accent, shape, motion } = u;
  useEffect(() => {
    if (box.current) noticePreview(box.current)(look, toolLook({ theme, accent, shape, motion }));
  }, [look, theme, accent, shape, motion]);
  // The notice is 364 px wide; the sample shrinks to its card.
  useEffect(() => {
    const e = box.current;
    const card = e?.parentElement;
    if (!e || !card) return;
    const fit = () => {
      e.style.zoom = String(Math.min(1, (card.clientWidth - 16) / 364));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(card);
    return () => watch.disconnect();
  }, []);
  return (
    <span
      aria-hidden="true"
      className="bg-bg flex min-h-28 w-full items-center justify-center overflow-hidden"
    >
      <span ref={box} className="block w-[364px] shrink-0" />
    </span>
  );
}

/** Card or Slim, each with a picture; "Show it" plays the chosen one in this page. */
export function NoticeRow({ u, busy, ui }: RowsProps) {
  const close = useRef<(() => void) | null>(null);
  useEffect(() => () => close.current?.(), []);
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-text text-sm">Pop-up notice</span>
          <span className="text-muted text-xs">
            The message in the page when NoAd blocks a pop-up. It closes after 5 seconds.
          </span>
        </div>
        <Button
          variant="secondary"
          data-testid="notice-show"
          onClick={() => {
            close.current?.();
            close.current = showPopupNotice(
              document,
              { token: '', ...NOTICE_SAMPLE, style: u.notice, look: toolLook(u), sample: true },
              () => Promise.resolve(true),
            );
          }}
        >
          Show it
        </Button>
      </div>
      <ChoiceCards
        label="Pop-up notice"
        testId="appearance-notice"
        columns={2}
        disabled={busy}
        value={u.notice}
        options={NOTICE_STYLES.map((v) => ({ value: v, ...NOTICE_TEXT[v] }))}
        sketch={(v) => <NoticeSample look={v} u={u} />}
        onChange={(notice) => ui({ notice })}
      />
    </div>
  );
}
