/**
 * Dashboard → Appearance: how NoAd looks, never what it blocks. Four groups
 * (Theme and colour, Popup, Dashboard, Toolbar icon) beside a live popup
 * preview; Reset to defaults has an Undo.
 */
import { useEffect, useState } from 'react';
import type { Config, ConfigPatch, MotionFxKey, UiSettings } from '@noad/shared-types';
import {
  DASHBOARD_STARTS,
  DENSITIES,
  MOTIONS,
  MOTION_FX,
  NUMBER_STYLES,
  PAUSED_ACCENT,
  POPUP_STARTS,
  POPUP_TEXT_SIZES,
  POPUP_WIDTHS,
  POWER_STYLES,
  SHAPES,
  THEMES,
  defaultUiSettings,
} from '@noad/shared-types';
import { ACCENT_COLOURS, Button, ModeSelector, Panel, Wordmark, cx, formatCount } from '@noad/ui-components';
import { setAppearance } from './shared/bootstrap.tsx';
import {
  AccentPicker,
  ChoiceCards,
  FontChoices,
  LayoutSketch,
  LookChoices,
  Segmented,
  THEME_TEXT,
} from './shared/look.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Popup tab names: the stored value `stats` is the Page tab since 3.1.1. */
const tabName = (t: string) => (t === 'stats' ? 'Page' : cap(t));
const opts = <T extends string>(values: readonly T[], label: (v: T) => string = cap) =>
  values.map((value) => ({ value, label: label(value) }));

const SHAPE_TEXT: Record<UiSettings['shape'], { label: string; hint: string }> = {
  rectangle: { label: 'Rectangle', hint: 'Plain square corners.' },
  chamfer: { label: 'Chamfer', hint: 'One cut corner.' },
  chamfer2: { label: 'Double chamfer', hint: 'Two cut corners (the 2.x look).' },
  hud: { label: 'HUD brackets', hint: 'Corner brackets around panels.' },
  neon: { label: 'Neon glow', hint: 'A glowing outline in the accent colour.' },
  circuit: { label: 'Circuit', hint: 'An outline with faint scanlines.' },
};
const POWER_TEXT: Record<UiSettings['powerStyle'], { label: string; hint: string }> = {
  hex: { label: 'Hex ring', hint: 'A hexagon ring; dashed when off.' },
  reactor: { label: 'Reactor core', hint: 'A glowing core in turning rings.' },
  keycap: { label: 'Keycap', hint: 'A large key that stays down when off.' },
  slide: { label: 'Slide bolt', hint: 'Slide right to engage, left to disengage.' },
  dial: { label: 'Rotary dial', hint: 'A knob that turns between OFF and ON.' },
};
const MOTION_TEXT: Record<UiSettings['motion'], string> = {
  full: 'Full',
  reduced: 'Reduced',
  off: 'Off',
};
const FX_TEXT: Record<MotionFxKey, { label: string; hint: string }> = {
  section: { label: 'Section change', hint: 'How a section comes in.' },
  panels: { label: 'Panels', hint: 'How the panels of a section arrive.' },
  nav: { label: 'Sidebar marker', hint: 'How the marker moves to the open section.' },
  numbers: { label: 'Numbers', hint: 'How counts change.' },
  charts: { label: 'Charts', hint: 'Bars grow in, or show at once.' },
  hover: { label: 'Panel hover', hint: 'What a panel does under the pointer.' },
  power: { label: 'Turning on or off', hint: 'The Power panel when NoAd turns on or off.' },
  theme: {
    label: 'Theme change',
    hint: 'Fade or circle where the browser supports it (Chromium); else at once.',
  },
  feed: { label: 'New list rows', hint: 'Activity and Logger rows.' },
  loading: { label: 'Loading', hint: 'The "Loading…" text.' },
  ambient: { label: 'Background', hint: 'The grid stays still, drifts, or a light band sweeps.' },
  toggles: { label: 'Switches', hint: 'Switches slide, or change at once.' },
};
const FX_VALUE_TEXT: Record<string, string> = { crt: 'CRT', nothing: 'Plain' };

/** A row: a label and a hint on the left, the control on the right. */
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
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
}: {
  fill: string;
  ink: string;
  text: string;
  grey?: boolean;
}) {
  return (
    <span aria-hidden="true" className="relative inline-block size-8">
      <img src="/icons/32.png" alt="" className={cx('size-8', grey && 'grayscale')} />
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

/** A picture of the popup with the chosen settings (not a control). */
function PopupPreview({ ui }: { ui: UiSettings }) {
  const scale = 280 / ui.popupWidth;
  const text = { small: 12, medium: 13, large: 14.5 }[ui.popupText];
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="look-preview"
      className="border-line bg-bg overflow-hidden border"
      style={{ width: 280 }}
    >
      <div
        style={{
          width: ui.popupWidth,
          zoom: scale,
          fontSize: text,
        }}
        className="flex flex-col gap-3 p-3"
      >
        <div className="flex items-center justify-between">
          <Wordmark />
          <span className="text-lime text-[1em] font-semibold">Protected</span>
        </div>
        <div className="grid grid-cols-4 gap-1 text-[0.85em]">
          {POPUP_STARTS.map((t) => (
            <span
              key={t}
              className={cx(
                'border-b-2 py-1 text-center',
                t === ui.popupStart ? 'border-volt text-text font-semibold' : 'text-muted border-transparent',
              )}
            >
              {tabName(t)}
            </span>
          ))}
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted text-[0.85em] tracking-wider uppercase">Blocked on this page</span>
          <span className="font-display text-text text-[1.6em] font-bold">{formatCount(1284)}</span>
        </div>
        <ModeSelector compact look={ui.modePicker} value="medium" onChange={() => undefined} />
        <LayoutSketch layout={ui.siteLayout} />
      </div>
    </div>
  );
}

export function AppearancePage({ onConfig }: { onConfig?: (config: Config) => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<UiSettings | null>(null);

  useEffect(() => {
    rpc.call('config.get').then(
      (s) => setConfig(s.config),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const save = (patch: ConfigPatch, keepUndo = false) => {
    setBusy(true);
    setError(null);
    if (!keepUndo) setUndo(null);
    rpc
      .call('config.update', patch)
      .then((next) => {
        setConfig(next);
        setAppearance(next.ui);
        onConfig?.(next);
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  const ui = (patch: NonNullable<ConfigPatch['ui']>) => save({ ui: patch });

  if (config === null)
    return (
      <div className="flex flex-col gap-6">
        <Header />
        {error ? (
          <p role="alert" className="text-crimson text-sm">
            {error}
          </p>
        ) : (
          <p className="noad-loading text-muted text-sm">Loading…</p>
        )}
      </div>
    );

  const u = config.ui;
  const paused = ACCENT_COLOURS[PAUSED_ACCENT[u.accent]];
  return (
    <div className="flex flex-col gap-6">
      <Header />
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3" data-testid="appearance-reset">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            const before = u;
            save({ ui: { ...defaultUiSettings(), mode: u.mode } });
            setUndo(before);
          }}
        >
          Reset to defaults
        </Button>
        {undo && (
          <span role="status" className="text-muted flex items-center gap-2 text-sm">
            Display settings reset.
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                const back = undo;
                setUndo(null);
                save({ ui: back }, true);
              }}
            >
              Undo
            </Button>
          </span>
        )}
      </div>
      <div className="flex items-start gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <Panel title="Theme and colour">
            <div className="flex flex-col gap-3">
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
              <div className="border-line flex flex-col gap-2 border-t pt-3">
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
              <Row
                label="Motion"
                hint="Reduced: no movement, short fades only. If your system asks for reduced motion, Full acts as Reduced."
              >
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
          </Panel>

          <Panel title="Popup">
            <div className="flex flex-col gap-4" data-testid="appearance-look">
              <LookChoices
                preview={false}
                modePicker={u.modePicker}
                siteLayout={u.siteLayout}
                onChange={(patch) => ui(patch)}
              />
              <Row label="Width" hint="460 px gives the lists and the Page tab more room.">
                <Segmented
                  label="Popup width"
                  testId="appearance-popup-width"
                  disabled={busy}
                  value={String(u.popupWidth) as '380' | '460'}
                  options={POPUP_WIDTHS.map((w) => ({ value: String(w) as '380' | '460', label: `${w} px` }))}
                  onChange={(w) => ui({ popupWidth: Number(w) as 380 | 460 })}
                />
              </Row>
              <Row label="Text size">
                <Segmented
                  label="Popup text size"
                  testId="appearance-popup-text"
                  disabled={busy}
                  value={u.popupText}
                  options={opts(POPUP_TEXT_SIZES)}
                  onChange={(popupText) => ui({ popupText })}
                />
              </Row>
              <Row label="Opens on" hint="The tab the popup shows first.">
                <Segmented
                  label="Popup opens on"
                  testId="appearance-popup-start"
                  disabled={busy}
                  value={u.popupStart}
                  options={opts(POPUP_STARTS, tabName)}
                  onChange={(popupStart) => ui({ popupStart })}
                />
              </Row>
              <p className="text-muted border-line border-t pt-3 text-xs" data-testid="appearance-size">
                The height follows the open tab, up to 520 px (more with large text; the browsers&apos; limit
                is 600 px). A taller tab scrolls. The popup keeps its short tab fade; the motion choices below
                are for the dashboard only.
              </p>
            </div>
          </Panel>

          <Panel title="Dashboard">
            <div className="flex flex-col gap-3">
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
              <div className="border-line flex flex-col gap-3 border-t pt-3" data-testid="appearance-fx">
                <div className="flex flex-col gap-0.5">
                  <span className="text-text text-sm">Motion</span>
                  <span className="text-muted text-xs">
                    {u.motion === 'full'
                      ? 'One choice for each animation.'
                      : `Motion is ${MOTION_TEXT[u.motion]} (Theme and colour): these choices wait until it is Full.`}
                  </span>
                </div>
                {(Object.keys(MOTION_FX) as MotionFxKey[]).map((k) => (
                  <Row key={k} label={FX_TEXT[k].label} hint={FX_TEXT[k].hint}>
                    <Segmented
                      label={FX_TEXT[k].label}
                      testId={`fx-${k}`}
                      disabled={busy}
                      value={u.motionFx[k] as string}
                      options={opts(MOTION_FX[k] as readonly string[], (v) => FX_VALUE_TEXT[v] ?? cap(v))}
                      onChange={(v) => ui({ motionFx: { [k]: v } })}
                    />
                  </Row>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Toolbar icon">
            <ul className="flex flex-col gap-3 text-sm" data-testid="appearance-toolbar">
              <li className="flex items-center gap-4">
                <BadgeSample
                  fill={ACCENT_COLOURS[u.accent].fill}
                  ink={ACCENT_COLOURS[u.accent].onFill}
                  text="14"
                />
                <span className="text-muted">
                  <span className="text-text">Protecting:</span> the number blocked on the page, in the accent
                  colour.
                </span>
              </li>
              <li className="flex items-center gap-4">
                <BadgeSample fill={paused.fill} ink={paused.onFill} text="II" />
                <span className="text-muted">
                  <span className="text-text">Paused on the site:</span> a pause sign in{' '}
                  {PAUSED_ACCENT[u.accent]}, the opposite of {u.accent}.
                </span>
              </li>
              <li className="flex items-center gap-4">
                <BadgeSample fill="" ink="" text="" grey />
                <span className="text-muted">
                  <span className="text-text">Off on all sites:</span> a grey icon and no number.
                </span>
              </li>
            </ul>
          </Panel>
        </div>
        <aside
          className="sticky top-8 hidden w-[280px] shrink-0 flex-col gap-2 xl:flex"
          aria-label="Popup preview"
        >
          <span className="text-muted text-[11px] tracking-[0.16em] uppercase">Popup preview</span>
          <PopupPreview ui={u} />
          <span className="text-muted text-xs">
            {u.popupWidth} px wide, {u.popupText} text, opens on {cap(u.popupStart)}.
          </span>
        </aside>
      </div>
    </div>
  );
}

function Header() {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Appearance</h1>
      <p className="text-muted text-sm">How NoAd looks, never what it blocks. Changes apply at once.</p>
    </header>
  );
}
