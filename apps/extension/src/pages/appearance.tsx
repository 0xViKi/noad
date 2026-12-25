/**
 * Dashboard → Appearance: how NoAd looks, never what it blocks. Five groups
 * that fold (Colour, Style, Popup, Dashboard, Motion); a closed group shows
 * its current values. Beside them a live preview: the popup while Popup is
 * open, else a dashboard panel. Reset to defaults has an Undo.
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
  POPUP_OPENS,
  POPUP_SIZE,
  POPUP_STARTS,
  POPUP_TEXT_SIZES,
  POWER_STYLES,
  SHAPES,
  THEMES,
  defaultUiSettings,
} from '@noad/shared-types';
import { ACCENT_COLOURS, Button, CountUp, ModeSelector, Panel, cx, formatCount } from '@noad/ui-components';
import { setAppearance } from './shared/bootstrap.tsx';
import {
  AccentPicker,
  ChoiceCards,
  FONT_TEXT,
  FontChoices,
  LookChoices,
  MODE_PICKER_TEXT,
  Segmented,
  THEME_TEXT,
} from './shared/look.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Popup view names: the stored value `stats` is the Page view since 3.1.1. */
const tabName = (t: string) => (t === 'stats' ? 'Page' : t === 'last' ? 'Last used' : cap(t));
const OPENS_TEXT: Record<UiSettings['popupOpens'], string> = {
  last: 'Last view used',
  simple: 'Always Simple',
  advanced: 'Always Advanced',
};
const POPUP_ZOOM = { small: 0.92, medium: 1, large: 1.1 } as const;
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
  power: {
    label: 'Turning on or off',
    hint: 'Plays over the whole dashboard, from the power button. While NoAd is off, the panels stay dimmed.',
  },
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
const fxValue = (v: string) => FX_VALUE_TEXT[v] ?? cap(v);
/** The Motion group's effects in four small groups. */
const FX_GROUPS: readonly { title: string; keys: readonly MotionFxKey[] }[] = [
  { title: 'Page', keys: ['section', 'panels', 'nav', 'ambient'] },
  { title: 'Data', keys: ['numbers', 'charts', 'feed', 'loading'] },
  { title: 'Pointer', keys: ['hover', 'toggles'] },
  { title: 'Big changes', keys: ['power', 'theme'] },
];

const GROUPS = ['colour', 'style', 'popup', 'dashboard', 'motion'] as const;
type GroupId = (typeof GROUPS)[number];
/** Which groups are open; kept in this browser only. Colour is open the first time. */
const OPEN_KEY = 'noad.appearance.open';
function readOpen(): GroupId[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '["colour"]');
    return Array.isArray(raw) ? GROUPS.filter((g) => raw.includes(g)) : ['colour'];
  } catch {
    return ['colour'];
  }
}

/** A group that folds: its name and, while closed, a line with its current values. */
function Group({
  id,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  id: GroupId;
  title: string;
  summary: string;
  open: readonly GroupId[];
  onToggle: (id: GroupId) => void;
  children: React.ReactNode;
}) {
  const isOpen = open.includes(id);
  return (
    <Panel testId={`appearance-group-${id}`}>
      <h2 className="-m-4 flex">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-4 p-4 text-left"
          aria-expanded={isOpen}
          aria-controls={`appearance-${id}`}
          data-testid={`appearance-toggle-${id}`}
          onClick={() => onToggle(id)}
        >
          <span className="font-display text-text text-xs font-semibold tracking-[0.18em] uppercase">
            {title}
          </span>
          <span
            className="text-muted min-w-0 flex-1 truncate text-xs"
            data-testid={`appearance-summary-${id}`}
          >
            {summary}
          </span>
          <span
            aria-hidden="true"
            className={cx('text-muted transition-transform duration-150', isOpen && 'text-volt rotate-90')}
          >
            ›
          </span>
        </button>
      </h2>
      {isOpen && (
        <div id={`appearance-${id}`} className="mt-4 flex flex-col gap-3">
          {children}
        </div>
      )}
    </Panel>
  );
}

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

/** A picture of the popup with the chosen settings (not a control): the rail and the view it opens in. */
function PopupPreview({ ui }: { ui: UiSettings }) {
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
          <span className="bg-surface2 border-line relative h-[42px] w-6 rounded-full border">
            <span
              className={`bg-volt absolute left-[2px] size-[18px] rounded-full ${advanced ? 'top-[20px]' : 'top-[2px]'}`}
            />
          </span>
          <span className="text-accent text-[8px] font-bold uppercase">{advanced ? 'Adv.' : 'Simple'}</span>
          {advanced &&
            POPUP_STARTS.filter((t) => t !== 'last').map((t) => (
              <span
                key={t}
                className={cx(
                  'grid h-9 w-11 place-items-center text-[8px] font-semibold uppercase',
                  t === start
                    ? 'text-accent bg-volt/12 shadow-[inset_2px_0_0_var(--color-volt)]'
                    : 'text-muted',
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

export function AppearancePage({ onConfig }: { onConfig?: (config: Config) => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<UiSettings | null>(null);
  const [open, setOpen] = useState<GroupId[]>(readOpen);
  const toggle = (id: GroupId) =>
    setOpen((now) => {
      const next = now.includes(id) ? now.filter((g) => g !== id) : [...now, id];
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        // storage unavailable: the groups open as now until the page reloads
      }
      return next;
    });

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
  const summary: Record<GroupId, string> = {
    colour: `${THEME_TEXT[u.theme]} · ${cap(u.accent)} · toolbar icon in ${cap(u.accent)}`,
    style: [
      FONT_TEXT[u.font],
      SHAPE_TEXT[u.shape].label,
      `grid ${u.grid ? 'on' : 'off'}`,
      u.numbers === 'full' ? '1,284' : '1.3K',
      cap(u.density),
    ].join(' · '),
    popup: [
      OPENS_TEXT[u.popupOpens],
      `Advanced on ${tabName(u.popupStart)}`,
      MODE_PICKER_TEXT[u.modePicker].label,
      `${cap(u.popupText)} text`,
    ].join(' · '),
    dashboard: `Opens on ${u.dashboardStart === 'last' ? 'last section' : 'Overview'} · ${POWER_TEXT[u.powerStyle].label}`,
    motion:
      u.motion === 'full'
        ? `Full · power ${fxValue(u.motionFx.power)} · hover ${fxValue(u.motionFx.hover)} · section ${fxValue(u.motionFx.section)}`
        : MOTION_TEXT[u.motion],
  };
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
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <Group id="colour" title="Colour" summary={summary.colour} open={open} onToggle={toggle}>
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
              <span className="text-text text-sm">Toolbar icon</span>
              <ul className="flex flex-col gap-3 text-sm" data-testid="appearance-toolbar">
                <li className="flex items-center gap-4">
                  <BadgeSample
                    fill={ACCENT_COLOURS[u.accent].fill}
                    ink={ACCENT_COLOURS[u.accent].onFill}
                    text="14"
                  />
                  <span className="text-muted">
                    <span className="text-text">Protecting:</span> the number blocked on the page, in the
                    accent colour.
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
            </div>
          </Group>

          <Group id="style" title="Style" summary={summary.style} open={open} onToggle={toggle}>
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
          </Group>

          <Group id="popup" title="Popup" summary={summary.popup} open={open} onToggle={toggle}>
            <div className="flex flex-col gap-4" data-testid="appearance-look">
              <Row
                label="Opens in"
                hint="Simple: three switches and four tools. Advanced: the Site, Hide, Page and Security views."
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
              <LookChoices preview={false} modePicker={u.modePicker} onChange={(patch) => ui(patch)} />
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
              <p className="text-muted border-line border-t pt-3 text-xs" data-testid="appearance-size">
                The popup has one size: 460 × 480 px at medium text; a long view scrolls inside. Keys in the
                popup: S Simple or Advanced, 1 to 4 the Advanced views, P pause or resume, Z zapper, E picker,
                R Reader, L Logger. The popup uses the Motion choices too (hover, numbers, switches, turning
                on or off, view change, blocks, feed, theme change, loading), not the side-menu marker, the
                background or charts.
              </p>
            </div>
          </Group>

          <Group id="dashboard" title="Dashboard" summary={summary.dashboard} open={open} onToggle={toggle}>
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
          </Group>

          <Group id="motion" title="Motion" summary={summary.motion} open={open} onToggle={toggle}>
            <div className="flex flex-col gap-3" data-testid="appearance-fx">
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
              {FX_GROUPS.map((g) => (
                <div key={g.title} className="border-line flex flex-col gap-3 border-t pt-3">
                  <span className="text-muted text-[10px] tracking-[0.2em] uppercase">{g.title}</span>
                  {u.motion !== 'full' && g.title === 'Page' && (
                    <span className="text-muted text-xs">
                      Motion is {MOTION_TEXT[u.motion]}: these choices wait until it is Full.
                    </span>
                  )}
                  {g.keys.map((k) => (
                    <Row key={k} label={FX_TEXT[k].label} hint={FX_TEXT[k].hint}>
                      <Segmented
                        label={FX_TEXT[k].label}
                        testId={`fx-${k}`}
                        disabled={busy}
                        value={u.motionFx[k] as string}
                        options={opts(MOTION_FX[k] as readonly string[], fxValue)}
                        onChange={(v) => ui({ motionFx: { [k]: v } })}
                      />
                    </Row>
                  ))}
                </div>
              ))}
            </div>
          </Group>
        </div>
        <aside
          className="sticky top-8 hidden w-[280px] shrink-0 flex-col gap-2 xl:flex"
          aria-label={open.includes('popup') ? 'Popup preview' : 'Dashboard preview'}
        >
          {open.includes('popup') ? (
            <>
              <span className="text-muted text-[11px] tracking-[0.16em] uppercase">Popup preview</span>
              <PopupPreview ui={u} />
              <span className="text-muted text-xs">
                {OPENS_TEXT[u.popupOpens]}, Advanced on {tabName(u.popupStart)}, {u.popupText} text.
              </span>
            </>
          ) : (
            <>
              <span className="text-muted text-[11px] tracking-[0.16em] uppercase">Preview · dashboard</span>
              <div aria-hidden="true" inert data-testid="dashboard-preview">
                <Panel title="Today">
                  <CountUp value={1284} className="font-display text-text text-3xl font-bold" />
                  <p className="text-muted mt-1 text-xs">Ads 812 · Trackers 401 · Threats 71</p>
                </Panel>
              </div>
              <span className="text-muted text-xs">Changes show here and on the page at once.</span>
            </>
          )}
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
