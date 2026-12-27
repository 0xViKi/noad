/**
 * The display settings as rows of controls: used by
 * Dashboard → Appearance and by the first setup, so both offer the same
 * choices.
 */
import { useEffect, useRef } from 'react';
import type { ConfigPatch, NoticeStyle, ReaderPrefs, UiSettings } from '@noad/shared-types';
import {
  DASHBOARD_STARTS,
  DENSITIES,
  MODE_PICKER_STYLES,
  MOTIONS,
  NOTICE_STYLES,
  NUMBER_STYLES,
  PAUSED_ACCENT,
  POPUP_OPENS,
  POPUP_STARTS,
  POPUP_TEXT_SIZES,
  POWER_STYLES,
  READER_THEMES,
  SHAPES,
  SWITCH_STYLES,
  THEMES,
  toolLook,
} from '@noad/shared-types';
import { NOTICE_SAMPLE, noticePreview, showPopupNotice } from '@noad/cosmetic-engine/popup-notice';
import { ACCENT_COLOURS, Button, PowerSample, SwitchSample, cx } from '@noad/ui-components';
import {
  AccentPicker,
  ChoiceCards,
  FontChoices,
  MODE_PICKER_TEXT,
  READER_THEME_TEXT,
  Segmented,
  SmallCards,
  THEME_TEXT,
} from './look.tsx';
import { useLogo } from './logo.ts';
import { tabName } from './popup-preview.tsx';
import {
  DensityPicture,
  GridPicture,
  MotionPicture,
  NumberPicture,
  OpensPicture,
  Picture,
  ReaderPicture,
  ShapePicture,
  ThemePicture,
} from './previews.tsx';

export interface RowsProps {
  u: UiSettings;
  busy: boolean;
  /** Saves a change. */
  ui: (patch: NonNullable<ConfigPatch['ui']>) => void;
}

export const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
export const OPENS_TEXT: Record<UiSettings['popupOpens'], string> = {
  last: 'Last view used',
  simple: 'Always Simple',
  advanced: 'Always Advanced',
};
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
  hex: { label: 'Hex ring', hint: 'A neon tube that two sparks draw; a tunnel of hexagons behind it.' },
  reactor: {
    label: 'Reactor core',
    hint: 'The gauge fills, the turbine starts, the core lights up and beats.',
  },
  swarm: { label: 'Hex swarm', hint: 'Power spreads from cell to cell; two sparks run round the grid.' },
  shield: { label: 'Shield lock', hint: 'Two halves close and fill. The dots that hit it are decoration.' },
  stargate: { label: 'Stargate', hint: 'The ring dials, nine locks close and the tunnel opens.' },
  sunrise: { label: 'Sunrise', hint: 'A flash of colour, then the sun comes out from behind the moon.' },
};
export const MOTION_TEXT: Record<UiSettings['motion'], string> = {
  full: 'Full',
  reduced: 'Reduced',
  off: 'Off',
};
/** What each Motion level plays. */
const MOTION_HINT: Record<UiSettings['motion'], string> = {
  full: 'The sidebar marker trail, the background sweep, charts that grow, counting numbers, the panel hover glow, and the surge in the popup when NoAd turns on or off. The comet and the power button rest after 6 seconds, until the pointer is on them.',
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

/** A setting with its cards below the label. */
function CardRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-0.5">
        <span className="text-text text-sm">{label}</span>
        {hint && <span className="text-muted text-xs">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** A setting with two small cards at the right. */
function SideRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="border-line flex items-center justify-between gap-4 border-t pt-3 first:border-t-0 first:pt-0">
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

/** Theme and accent. */
export function ColourRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <CardRow label="Theme" hint="High contrast: black and white with yellow, for low vision.">
        <ChoiceCards
          label="Theme"
          testId="appearance-theme"
          columns={4}
          disabled={busy}
          value={u.theme}
          options={opts(THEMES, (t) => THEME_TEXT[t])}
          sketch={(theme) => <ThemePicture theme={theme} accent={u.accent} />}
          onChange={(theme) => ui({ theme })}
        />
      </CardRow>
      <CardRow label="Accent colour" hint="Buttons, the open section and the toolbar badge.">
        <AccentPicker value={u.accent} disabled={busy} onChange={(accent) => ui({ accent })} />
      </CardRow>
    </>
  );
}

/** The toolbar icon in its three states. */
export function ToolbarIcons({ accent }: { accent: UiSettings['accent'] }) {
  const on = useLogo(accent, 32);
  const paused = useLogo(accent, 32, 'paused-');
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-3">
      <span className="text-text text-sm">Toolbar icon</span>
      <ul className="flex flex-col gap-3 text-sm" data-testid="appearance-toolbar">
        <li className="flex items-center gap-4">
          <BadgeSample
            fill={ACCENT_COLOURS[accent].fill}
            ink={ACCENT_COLOURS[accent].onFill}
            text="14"
            src={on}
          />
          <span className="text-muted">
            <span className="text-text">Protecting:</span> the number blocked on the page, in the accent
            colour.
          </span>
        </li>
        <li className="flex items-center gap-4">
          <BadgeSample fill="" ink="" text="" src={paused} />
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
          columns={4}
          disabled={busy}
          value={u.shape}
          options={SHAPES.map((v) => ({ value: v, ...SHAPE_TEXT[v] }))}
          sketch={(shape) => <ShapePicture shape={shape} />}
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
      <SideRow label="Background grid" hint="Faint grid lines behind the dashboard and setup pages.">
        <SmallCards
          label="Background grid"
          testId="appearance-grid"
          disabled={busy}
          value={u.grid ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          sketch={(v) => <GridPicture on={v === 'on'} />}
          onChange={(v) => ui({ grid: v === 'on' })}
        />
      </SideRow>
      <SideRow label="Numbers" hint="Large counts in full or short.">
        <SmallCards
          label="Number style"
          testId="appearance-numbers"
          disabled={busy}
          value={u.numbers}
          options={opts(NUMBER_STYLES, (n) => (n === 'full' ? '1,284' : '1.3K'))}
          sketch={(n) => <NumberPicture text={n === 'full' ? '1,284' : '1.3K'} />}
          onChange={(numbers) => ui({ numbers })}
        />
      </SideRow>
      <SideRow label="Density" hint="Compact makes text and spacing about 10% smaller.">
        <SmallCards
          label="Density"
          testId="appearance-density"
          disabled={busy}
          value={u.density}
          options={opts(DENSITIES)}
          sketch={(density) => <DensityPicture density={density} />}
          onChange={(density) => ui({ density })}
        />
      </SideRow>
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
          S Simple or Advanced, 1 to 4 the Advanced views, P pause or resume, Z Snooze, E Banish, R Reader, L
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
      <SideRow label="Opens on">
        <SmallCards
          label="Dashboard opens on"
          testId="appearance-dashboard-start"
          disabled={busy}
          value={u.dashboardStart}
          options={opts(DASHBOARD_STARTS, (d) => (d === 'last' ? 'Last section' : 'Overview'))}
          sketch={(on) => <OpensPicture on={on} />}
          onChange={(dashboardStart) => ui({ dashboardStart })}
        />
      </SideRow>
      <div className="border-line flex flex-col gap-2 border-t pt-3">
        <span className="text-text text-sm">Power button</span>
        <span className="text-muted text-xs">The NoAd on all sites switch in Overview → Power.</span>
        <ChoiceCards
          label="Power button"
          testId="appearance-power"
          disabled={busy}
          value={u.powerStyle}
          options={POWER_STYLES.map((v) => ({ value: v, ...POWER_TEXT[v] }))}
          sketch={(look) => (
            <Picture h={78}>
              <span className="absolute inset-0 grid place-items-center">
                <PowerSample look={look} />
              </span>
            </Picture>
          )}
          onChange={(powerStyle) => ui({ powerStyle })}
        />
      </div>
    </>
  );
}

/** The colours of Reader view on every site without its own. */
export function ReaderRows({
  theme,
  accent,
  busy,
  onChange,
}: {
  theme: ReaderPrefs['theme'];
  accent: UiSettings['accent'];
  busy: boolean;
  onChange: (theme: ReaderPrefs['theme']) => void;
}) {
  return (
    <CardRow
      label="Reader theme"
      hint="The colours of an article when you open Reader view. Text size and font are in Reader view."
    >
      <ChoiceCards
        label="Reader theme"
        testId="appearance-reader-theme"
        columns={4}
        disabled={busy}
        value={theme}
        options={opts(READER_THEMES, (t) => READER_THEME_TEXT[t])}
        sketch={(t) => <ReaderPicture theme={t} accent={accent} />}
        onChange={onChange}
      />
    </CardRow>
  );
}

/** The animation level. */
export function MotionRows({ u, busy, ui }: RowsProps) {
  return (
    <>
      <div className="flex flex-col gap-3" data-testid="appearance-fx">
        <CardRow label="Motion" hint={MOTION_HINT[u.motion]}>
          <SmallCards
            label="Motion"
            testId="appearance-motion"
            disabled={busy}
            value={u.motion}
            options={opts(MOTIONS, (m) => MOTION_TEXT[m])}
            sketch={(motion) => <MotionPicture motion={motion} />}
            onChange={(motion) => ui({ motion })}
          />
        </CardRow>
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
            The message in the page when NoAd blocks a pop-up. It closes after 5 seconds. The password warning
            has the same style.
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
