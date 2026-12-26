/**
 * Dashboard → Appearance: how NoAd looks, never what it blocks. Five groups
 * that fold (Colour, Style, Popup, Dashboard, Motion); a closed group shows
 * its current values. Beside them a live preview: the popup while Popup is
 * open, else a dashboard panel. Reset to defaults has an Undo.
 */
import { useEffect, useState } from 'react';
import type { Config, ConfigPatch, UiSettings } from '@noad/shared-types';
import { defaultUiSettings } from '@noad/shared-types';
import { Button, CountUp, Panel, cx } from '@noad/ui-components';
import {
  cap,
  ColourRows,
  DashboardRows,
  MOTION_TEXT,
  MotionRows,
  NOTICE_TEXT,
  OPENS_TEXT,
  PopupPreview,
  PopupRows,
  POWER_TEXT,
  SHAPE_TEXT,
  StyleRows,
  SWITCH_TEXT,
  tabName,
  ToolbarIcons,
} from './shared/appearance-rows.tsx';
import { setAppearance } from './shared/bootstrap.tsx';
import { FONT_TEXT, MODE_PICKER_TEXT, THEME_TEXT } from './shared/look.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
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
  const summary: Record<GroupId, string> = {
    colour: `${THEME_TEXT[u.theme]} · ${cap(u.accent)} · toolbar icon in ${cap(u.accent)}`,
    style: [
      FONT_TEXT[u.font],
      SHAPE_TEXT[u.shape].label,
      `${SWITCH_TEXT[u.switchStyle].label} switches`,
      `grid ${u.grid ? 'on' : 'off'}`,
      u.numbers === 'full' ? '1,284' : '1.3K',
      cap(u.density),
    ].join(' · '),
    popup: [
      OPENS_TEXT[u.popupOpens],
      `Advanced on ${tabName(u.popupStart)}`,
      MODE_PICKER_TEXT[u.modePicker].label,
      `${cap(u.popupText)} text`,
      `${NOTICE_TEXT[u.notice].label} notice`,
    ].join(' · '),
    dashboard: `Opens on ${u.dashboardStart === 'last' ? 'last section' : 'Overview'} · ${POWER_TEXT[u.powerStyle].label}`,
    motion: MOTION_TEXT[u.motion],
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
            <ColourRows u={u} busy={busy} ui={ui} />
            <ToolbarIcons accent={u.accent} />
          </Group>

          <Group id="style" title="Style" summary={summary.style} open={open} onToggle={toggle}>
            <StyleRows u={u} busy={busy} ui={ui} />
          </Group>

          <Group id="popup" title="Popup" summary={summary.popup} open={open} onToggle={toggle}>
            <PopupRows u={u} busy={busy} ui={ui} />
          </Group>

          <Group id="dashboard" title="Dashboard" summary={summary.dashboard} open={open} onToggle={toggle}>
            <DashboardRows u={u} busy={busy} ui={ui} />
          </Group>

          <Group id="motion" title="Motion" summary={summary.motion} open={open} onToggle={toggle}>
            <MotionRows u={u} busy={busy} ui={ui} />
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
