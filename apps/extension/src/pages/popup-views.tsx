/**
 * The popup's frame (3.5.0): the side rail with the Simple/Advanced switch,
 * the headers, the Simple view, the Security view and the all-sites card.
 * One layout at 460 × 480 px (Appearance → Popup → Text size zooms it).
 */
import { useEffect, useState, type ReactNode } from 'react';
import type {
  Counts,
  PopupView,
  PopupsView,
  PrivacyView,
  ProtectionMode,
  ProtectionState,
  SiteSecurity,
  StatsSummary,
} from '@noad/shared-types';
import { BLOCK_CATEGORIES, sumCounts } from '@noad/shared-types';
import { isSitePaused, openExtensionPage } from '@noad/browser-adapters';
import { CategoryShield, CountUp, MODE_INFO, PowerSwitch, SERIES, formatCount } from '@noad/ui-components';
import { effectivePolicy, untilText } from './shared/site-settings.tsx';
import { BrokenSheet, Glyph, MODE_ORDER, WeekBars, useFixes } from './popup-site.tsx';
import { cleanLink } from './popup-logic.ts';
import { useNow } from './shared/off-time.ts';
import { api, rpc } from './shared/rpc.ts';

export type PopupTab = 'site' | 'hide' | 'stats' | 'security';
export const TAB_ORDER: readonly PopupTab[] = ['site', 'hide', 'stats', 'security'];
const TAB_LABEL: Record<PopupTab, string> = { site: 'Site', hide: 'Hide', stats: 'Page', security: 'Sec.' };
const TAB_NAME: Record<PopupTab, string> = {
  site: 'Site',
  hide: 'Hide',
  stats: 'Page',
  security: 'Security',
};

const ICON = {
  // The four views: a globe, a page element with an X, bars, a shield with a keyhole.
  site: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18',
  hide: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9l6 6M15 9l-6 6',
  stats: 'M5 20v-7M12 20V4M19 20v-11M3 20h18',
  security:
    'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM12 9a1.7 1.7 0 1 0 0 3.4A1.7 1.7 0 0 0 12 9zM12 12.4V16',
  messages: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  logger: 'M5 6h14M5 12h14M5 18h9',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  dashboard: 'M7 17L17 7M9 7h8v8',
  snooze: 'M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z',
  reader: 'M4 5h7v14H4zM13 5h7v14h-7z',
  banish: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 9l6 6M15 9l-6 6',
  broken: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  unlock: 'M7 11V7a5 5 0 0 1 9.6-2M5 11h14v10H5zM12 15v2',
  pause: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9v6M14 9v6',
  resume: 'M8 5l11 7-11 7z',
  lower: 'M12 5v14M6 13l6 6 6-6',
  back: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
} as const;

/** Site state for the state line, the hex and the active rail item. */
export type SiteState = 'on' | 'paused' | 'off-here' | 'off' | 'none';

export function siteState(state: ProtectionState, hostname: string | null): SiteState {
  if (!state.settings.enabled) return 'off';
  if (hostname === null) return 'none';
  if (!isSitePaused(state.settings.pausedSites, hostname)) return 'on';
  const entry = state.settings.pausedSites.find((h) => isSitePaused([h], hostname));
  return entry !== undefined && state.settings.pauseUntil?.[entry] !== undefined ? 'paused' : 'off-here';
}

/** The vertical slider: S (Simple) on top, A (Advanced) below; the button carries the open one's letter. */
function ViewToggle({ view, onChange }: { view: PopupView; onChange: (v: PopupView) => void }) {
  const advanced = view === 'advanced';
  return (
    <div className="flex flex-col items-center gap-0.5 pt-1">
      <button
        type="button"
        role="switch"
        aria-checked={advanced}
        aria-label="Advanced view"
        title={`${advanced ? 'Simple' : 'Advanced'} view`}
        data-testid="view-toggle"
        onClick={() => onChange(advanced ? 'simple' : 'advanced')}
        className="bg-surface2 border-line text-muted hover:border-accent font-display relative grid h-[46px] w-7 shrink-0 grid-rows-2 place-items-center border p-[2px] text-[11px] leading-none font-bold"
      >
        <span aria-hidden="true">S</span>
        <span aria-hidden="true">A</span>
        <span
          aria-hidden="true"
          data-testid="view-knob"
          className={`noad-view-knob bg-volt text-on-volt absolute inset-x-[2px] top-[2px] grid h-5 place-items-center transition-transform duration-150 ease-out motion-reduce:transition-none ${advanced ? 'translate-y-5' : ''}`}
        >
          {advanced ? 'A' : 'S'}
        </span>
      </button>
      <span
        aria-hidden="true"
        className="text-accent text-[7.5px] font-bold tracking-[0.06em] uppercase"
        data-testid="view-label"
      >
        {advanced ? 'Adv.' : 'Simple'}
      </span>
    </div>
  );
}

const RAIL_ITEM =
  'noad-rail-item relative grid h-[37px] w-11 place-items-center content-center gap-0.5 text-[7.5px] font-semibold tracking-[0.06em] uppercase';

const SHORT: Record<string, string> = { Logger: 'Log', Settings: 'Set', Dashboard: 'Dash' };

function RailLink({
  label,
  d,
  testId,
  onClick,
}: {
  label: string;
  d: string;
  testId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      title={label}
      aria-label={`${SHORT[label] ?? label} (${label})`}
      className="noad-rail-item text-muted hover:text-accent grid h-8 w-11 place-items-center content-center gap-0.5 text-[7.5px] font-semibold tracking-[0.06em] uppercase"
    >
      <Glyph d={d} className="size-3.5" />
      {SHORT[label] ?? label}
    </button>
  );
}

/**
 * The 48 px side rail: the Simple/Advanced switch, the four Advanced views and Messages
 * (arrow keys move between them) and links to the Logger, Settings and the
 * Dashboard.
 */
export function Rail({
  view,
  section,
  grade,
  dimSite,
  tabId,
  logo,
  hasMessages,
  messages,
  fresh,
  onView,
  onSection,
  onMessages,
}: {
  /** The NoAd mark in the accent colour (grey while NoAd is off on all sites). */
  logo: string;
  view: PopupView;
  section: PopupTab;
  grade: SiteSecurity['score']['grade'] | null;
  /** A browser page: the site views have nothing to show. */
  dimSite: boolean;
  tabId: number | null;
  /** Messages is on (Settings → Messages). */
  hasMessages: boolean;
  /** Messages is open (in either view). */
  messages: boolean;
  /** Messages not opened yet. */
  fresh: number;
  onView: (v: PopupView) => void;
  onSection: (t: PopupTab) => void;
  onMessages: () => void;
}) {
  const open = (path: string) => void openExtensionPage(api, path).then(() => window.close());
  const all: readonly (PopupTab | 'messages')[] = hasMessages
    ? ([...TAB_ORDER, 'messages'] as const)
    : TAB_ORDER;
  const n = all.length;
  const current = messages ? 'messages' : section;
  const go = (t: PopupTab | 'messages') => (t === 'messages' ? onMessages() : onSection(t));
  const bell = (
    <>
      <Glyph d={ICON.messages} className="size-[15px]" />
      Msg.
      {fresh > 0 && (
        <span
          aria-hidden="true"
          className="bg-crimson text-bg absolute top-0.5 right-0.5 min-w-3 px-0.5 text-center font-mono text-[8.5px] leading-[12px] font-bold"
          data-testid="rail-fresh"
        >
          {fresh > 9 ? '9+' : fresh}
        </span>
      )}
      {fresh > 0 && <span className="sr-only">, {fresh} new</span>}
    </>
  );
  return (
    <nav
      aria-label="Popup"
      className="bg-surface border-line flex w-12 shrink-0 flex-col items-center gap-px border-r py-1"
      data-testid="popup-rail"
    >
      <img
        src={logo}
        alt=""
        width={28}
        height={28}
        className="mt-1.5 mb-1 size-7 select-none"
        draggable={false}
        data-testid="rail-logo"
      />
      <ViewToggle view={view} onChange={onView} />
      {view === 'advanced' && (
        <>
          <hr className="border-line my-1 w-[26px] border-t" />
          <div
            role="tablist"
            aria-orientation="vertical"
            aria-label="Popup views"
            className="flex flex-col gap-px"
            onKeyDown={(e) => {
              const i = all.indexOf(current);
              const next =
                e.key === 'ArrowDown' ? all[(i + 1) % n] : e.key === 'ArrowUp' ? all[(i + n - 1) % n] : null;
              if (!next) return;
              e.preventDefault();
              go(next);
              document.getElementById(`popup-tab-${next}`)?.focus();
            }}
          >
            {TAB_ORDER.map((t) => (
              <button
                key={t}
                id={`popup-tab-${t}`}
                type="button"
                role="tab"
                aria-selected={current === t}
                aria-controls="popup-panel"
                aria-label={TAB_NAME[t]}
                title={TAB_NAME[t]}
                tabIndex={current === t ? 0 : -1}
                data-testid={`popup-tab-${t}`}
                onClick={() => onSection(t)}
                className={`${RAIL_ITEM} ${
                  current === t ? 'noad-rail-on text-accent' : 'text-muted hover:text-accent'
                } ${dimSite && t !== 'stats' ? 'opacity-45' : ''}`}
              >
                <Glyph d={ICON[t]} className="size-[15px]" />
                {TAB_LABEL[t]}
                {t === 'security' && grade !== null && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 right-0.5 px-0.5 font-mono text-[7.5px] leading-tight font-bold ${GRADE_BG[grade]}`}
                    data-testid="rail-grade"
                  >
                    {grade}
                  </span>
                )}
              </button>
            ))}
            {hasMessages && (
              <button
                id="popup-tab-messages"
                type="button"
                role="tab"
                aria-selected={messages}
                aria-controls="popup-panel"
                title="Messages"
                tabIndex={messages ? 0 : -1}
                data-testid="popup-tab-messages"
                onClick={onMessages}
                className={`${RAIL_ITEM} ${messages ? 'noad-rail-on text-accent' : 'text-muted hover:text-accent'}`}
              >
                {bell}
              </button>
            )}
          </div>
        </>
      )}
      {view === 'simple' && hasMessages && (
        <>
          <hr className="border-line my-1 w-[26px] border-t" />
          <button
            type="button"
            aria-pressed={messages}
            title="Messages"
            data-testid="popup-bell"
            onClick={onMessages}
            className={`${RAIL_ITEM} ${messages ? 'noad-rail-on text-accent' : 'text-muted hover:text-accent'}`}
          >
            {bell}
          </button>
        </>
      )}
      <span className="flex-1" />
      <RailLink
        label="Logger"
        d={ICON.logger}
        testId="open-logger"
        onClick={() => open(tabId === null ? 'dashboard.html#logger' : `dashboard.html?tab=${tabId}#logger`)}
      />
      <RailLink
        label="Settings"
        d={ICON.settings}
        testId="open-settings"
        onClick={() => open('dashboard.html#settings')}
      />
      <RailLink
        label="Dashboard"
        d={ICON.dashboard}
        testId="open-dashboard"
        onClick={() => open('dashboard.html')}
      />
    </nav>
  );
}

/** The 2 px line at the top: accent when on, amber when paused, grey when off. */
export function StateLine({ state }: { state: SiteState }) {
  const cls =
    state === 'on'
      ? 'bg-volt shadow-[0_0_10px_var(--noad-volt)]'
      : state === 'paused'
        ? 'bg-amber shadow-[0_0_10px_var(--noad-amber)]'
        : 'bg-muted/60';
  return (
    <span
      aria-hidden="true"
      className={`block h-0.5 shrink-0 ${cls}`}
      data-testid="state-line"
      data-state={state}
    />
  );
}

/** Blocks on this page by kind, as one bar (no text: the kinds are in Simple and Page). */
export function CountBar({ counts, className = '' }: { counts: Counts; className?: string }) {
  const total = sumCounts(counts);
  return (
    <div aria-hidden="true" className={`flex h-[5px] gap-[2px] ${className}`} data-testid="count-bar">
      {total === 0 ? (
        <i className="bg-line block flex-1" />
      ) : (
        BLOCK_CATEGORIES.filter((c) => counts[c] > 0).map((c) => (
          <i key={c} className={`block ${SERIES[c].className}`} style={{ flex: counts[c] }} />
        ))
      )}
    </div>
  );
}

const SHIELD_TONE: Record<SiteState, 'lime' | 'amber' | 'muted' | 'crimson'> = {
  on: 'lime',
  paused: 'amber',
  'off-here': 'muted',
  off: 'muted',
  none: 'muted',
};

export interface HeaderProps {
  state: ProtectionState;
  hostname: string | null;
  page: Counts;
  status: { tone: 'lime' | 'amber' | 'crimson' | 'muted'; text: string };
  site: SiteState;
}

function modeOf(state: ProtectionState, hostname: string | null): { mode: ProtectionMode; own: boolean } {
  const s = hostname === null ? null : effectivePolicy(state, hostname);
  const own = s?.own === true && s.policy.mode !== undefined;
  return { mode: (own ? s?.policy.mode : undefined) ?? state.settings.mode, own };
}

/** The count's text size in the header's hex: long numbers must stay inside the band. */
const countSize = (n: number): string =>
  n < 1000 ? 'text-[31px]' : n < 10_000 ? 'text-[21px]' : 'text-[17px]';

/**
 * The page header in both views: the hex with the count, the host, the status
 * and mode, the bar and the kinds. Advanced adds this site's ON/OFF switch
 * (`action`) next to the host.
 */
export function SimpleHeader({
  state,
  hostname,
  page,
  status,
  site,
  action,
  modeAction,
  advanced = false,
}: HeaderProps & {
  /** Simple: the mode buttons of this site, on the status line. */
  modeAction?: ReactNode;
  /** Advanced: this site's switch next to the host. */
  action?: ReactNode;
  /** Advanced: a line under the header; its panels say when NoAd does not filter a page. */
  advanced?: boolean;
}) {
  const total = sumCounts(page);
  const { mode, own } = modeOf(state, hostname);
  const kinds = BLOCK_CATEGORIES.filter((c) => page[c] > 0);
  return (
    <section
      className={`flex items-center gap-4 px-3.5 pt-4 pb-3 ${advanced ? 'border-line border-b' : ''}`}
      aria-label="This page"
      data-testid="popup-hero"
    >
      <CategoryShield
        counts={page}
        label="Blocked on this page"
        size={92}
        caption="Blocked"
        tone={SHIELD_TONE[site]}
        tooltip="bottom"
        testId="page-shield"
      >
        <CountUp
          value={total}
          testId="page-blocked"
          className={`font-display text-text leading-none font-bold ${countSize(total)}`}
        />
      </CategoryShield>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2">
          {hostname === null ? (
            <p className="font-display text-text min-w-0 flex-1 text-[19px] leading-tight font-bold">
              This page
            </p>
          ) : (
            <p
              className="font-display text-text min-w-0 flex-1 truncate text-[19px] leading-tight font-bold"
              title={hostname}
              data-testid="site-hostname"
            >
              {hostname}
            </p>
          )}
          {action}
        </div>
        <div className="text-muted mt-1 flex min-h-[22px] items-center gap-1.5 text-[12.5px]">
          <span aria-hidden="true" className={`inline-block size-[7px] rotate-45 ${DOT[status.tone]}`} />
          <span
            className={status.tone === 'crimson' ? 'text-crimson' : ''}
            data-testid="protection-status"
            role="status"
          >
            {status.text}
          </span>
          {state.settings.enabled && hostname !== null && (
            <span data-testid="hero-mode">
              · {MODE_INFO[mode].label}
              {own && ' (this site)'}
            </span>
          )}
          {modeAction}
        </div>
        {hostname === null ? (
          !advanced && <p className="text-muted mt-1 text-xs">NoAd does not filter this page.</p>
        ) : (
          <>
            <CountBar counts={page} className="mt-2" />
            <p className="text-muted mt-1 text-xs" data-testid="page-kinds">
              {kinds.length === 0
                ? 'Nothing blocked on this page yet.'
                : kinds.map((c, i) => (
                    <span key={c}>
                      {i > 0 && ' · '}
                      {SERIES[c].label}{' '}
                      <b className="text-text tabular-nums" data-testid={`hero-${c}`}>
                        {formatCount(page[c])}
                      </b>
                    </span>
                  ))}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

const smallBtn =
  'noad-tool noad-tool-sm text-text inline-flex shrink-0 items-center justify-center gap-1 px-1.5 text-[10px] font-semibold tracking-[0.05em] whitespace-nowrap uppercase';

/**
 * Simple, for a site that does not work: one mode lower on this site only
 * (Aggressive → Strong → Medium → Light), and back to the mode for all sites.
 */
export function ModeSteps({
  state,
  hostname,
  busy,
  onSiteMode,
}: {
  state: ProtectionState;
  hostname: string;
  busy: boolean;
  onSiteMode: (host: string, mode: ProtectionMode | null) => void;
}) {
  const { mode, own } = modeOf(state, hostname);
  const all = state.settings.mode;
  const site = effectivePolicy(state, hostname);
  const host = site.own ? site.policy.host : hostname;
  const lower = MODE_ORDER[MODE_ORDER.indexOf(mode) - 1];
  const changed = own && mode !== all;
  // One step down can be the mode for all sites: then "back" does it.
  const step = lower !== undefined && !(changed && lower === all) ? lower : undefined;
  const backTitle = `Back to ${MODE_INFO[all].label}, your mode for all sites`;
  if (step === undefined && !changed) return null;
  return (
    <span className="ml-auto flex gap-1">
      {step !== undefined && (
        <button
          type="button"
          className={`${smallBtn} h-[22px]`}
          disabled={busy}
          title={`Site not working? Use ${MODE_INFO[step].label} on this site only`}
          data-testid="simple-mode-lower"
          onClick={() => onSiteMode(host, step)}
        >
          <Glyph d={ICON.lower} className="size-3 shrink-0" />
          Use {MODE_INFO[step].label}
        </button>
      )}
      {changed && (
        <button
          type="button"
          className={`${smallBtn} h-[22px]`}
          disabled={busy}
          title={backTitle}
          aria-label={backTitle}
          data-testid="simple-mode-back"
          onClick={() => onSiteMode(host, null)}
        >
          <Glyph d={ICON.back} className="size-3 shrink-0" />
          {step === undefined && MODE_INFO[all].label}
        </button>
      )}
    </span>
  );
}

const DOT: Record<'lime' | 'amber' | 'crimson' | 'muted', string> = {
  lime: 'bg-volt',
  amber: 'bg-amber',
  crimson: 'bg-crimson',
  muted: 'bg-muted',
};

/** Advanced header: the same header as Simple, with this site's ON/OFF switch next to the host. */
export function AdvancedHeader({
  busy,
  onPause,
  ...props
}: HeaderProps & { busy: boolean; onPause: (paused: boolean) => void }) {
  const { state, hostname, site } = props;
  const on = site === 'on';
  return (
    <SimpleHeader
      {...props}
      advanced
      action={
        hostname === null ? undefined : (
          <PowerSwitch
            size="sm"
            on={on}
            disabled={busy || !state.settings.enabled}
            label={on ? `Pause NoAd on ${hostname}` : `Resume NoAd on ${hostname}`}
            onChange={(v) => onPause(!v)}
          />
        )
      }
    />
  );
}

/** All sites: today, 7 days (and all time in Advanced) and the 7-day bars. Opens Dashboard → Statistics. */
export function AllSitesCard({ stats, full }: { stats: StatsSummary | null; full: boolean }) {
  if (stats === null) return <div className="noad-box min-h-[52px] flex-1" />;
  const today = sumCounts(stats.today);
  const week = stats.last7.reduce((n, d) => n + d.blocked, 0);
  const total = sumCounts(stats.total);
  return (
    <button
      type="button"
      data-testid="stats-strip"
      title="Open Statistics in the dashboard"
      onClick={() => void openExtensionPage(api, 'dashboard.html#statistics').then(() => window.close())}
      className="noad-box grid min-h-[52px] flex-1 grid-cols-[auto_1fr] items-end gap-3.5 px-2.5 py-1.5 text-left"
    >
      {full ? (
        <span className="flex flex-col">
          <span className="text-muted font-mono text-[9.5px] font-semibold tracking-[0.14em] uppercase">
            All sites
          </span>
          <span className="text-muted text-[11px]">
            <b className="text-text light:text-accent" data-testid="strip-today">
              {formatCount(today)}
            </b>{' '}
            today ·{' '}
            <b className="text-text light:text-accent" data-testid="strip-week">
              {formatCount(week)}
            </b>{' '}
            7 days ·{' '}
            <b className="text-text light:text-accent" data-testid="strip-total">
              {formatCount(total)}
            </b>{' '}
            all
          </span>
        </span>
      ) : (
        <span className="flex flex-col">
          <span className="text-muted font-mono text-[9.5px] font-semibold tracking-[0.14em] uppercase">
            All sites today
          </span>
          <span>
            <b className="font-display text-text light:text-accent text-lg" data-testid="strip-today">
              {formatCount(today)}
            </b>{' '}
            <span className="text-muted text-[11px]">
              · <span data-testid="strip-week">{formatCount(week)}</span> in 7 days
            </span>
          </span>
        </span>
      )}
      <WeekBars days={stats.last7} height={30} />
      <span className="sr-only">Open Statistics in the dashboard.</span>
    </button>
  );
}

const toolBtn =
  'noad-tool text-text flex h-[46px] min-w-0 items-center justify-center gap-2 px-2 text-[10.5px] font-semibold tracking-[0.08em] whitespace-nowrap uppercase';

/** A tool button: the icon and the word on one line, with the lit edge of the panel shape. */
export function ToolButton({
  d,
  label,
  title,
  testId,
  disabled = false,
  onClick,
}: {
  d: string;
  label: string;
  title: string;
  testId: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={toolBtn}
      title={title}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      <Glyph d={d} className="size-4 shrink-0" />
      {label}
    </button>
  );
}

/** One row of the Simple card: a title, a line under it, a switch. */
function SwitchRow({
  title,
  sub,
  on,
  disabled,
  testId,
  action,
  onChange,
}: {
  title: string;
  sub: ReactNode;
  /** A button next to the switch. */
  action?: ReactNode;
  on: boolean;
  disabled: boolean;
  testId: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <div
      className="border-line flex items-center justify-between gap-2 border-b py-1.5 last:border-b-0"
      data-testid={testId}
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-text text-xs">{title}</span>
        <span className="text-muted truncate text-[10.5px]">{sub}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {action}
        <PowerSwitch size="sm" on={on} disabled={disabled} label={title} onChange={onChange} />
      </span>
    </div>
  );
}

/**
 * Simple: three switches for this site (protect, hide clutter, block
 * pop-ups), six tools in two rows (Snooze, Reader, Banish; Unlock
 * page, Clean link, "Broken?") and the all-sites card.
 */
export function SimpleView({
  state,
  hostname,
  tabId,
  url,
  stats,
  busy,
  onPause,
  onSite,
  onSiteMode,
  onError,
}: {
  state: ProtectionState;
  hostname: string | null;
  tabId: number | null;
  /** The page address (http(s) only), for Clean link. */
  url: string | null;
  stats: StatsSummary | null;
  busy: boolean;
  onPause: (paused: boolean, minutes?: number) => void;
  onSite: (host: string, patch: { cosmetic: boolean }) => void;
  onSiteMode: (host: string, mode: ProtectionMode) => void;
  onError: (e: unknown) => void;
}) {
  const [popups, setPopups] = useState<PopupsView | null>(null);
  const [broken, setBroken] = useState(false);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (tabId === null || hostname === null) return;
    rpc.call('popups.recent', { tabId }).then(setPopups, () => setPopups(null));
  }, [tabId, hostname]);
  const fixes = useFixes({
    state,
    hostname: hostname ?? '',
    tabId: tabId ?? -1,
    busy,
    onPause: (m) => onPause(true, m),
    onSiteMode,
  });
  const site = siteState(state, hostname);
  const noSite = hostname === null || tabId === null;
  const off = busy || !state.settings.enabled || noSite;
  const policy = hostname === null ? null : effectivePolicy(state, hostname);
  const now = useNow();
  const pauseEntry =
    hostname === null ? undefined : state.settings.pausedSites.find((h) => isSitePaused([h], hostname));
  const until = pauseEntry === undefined ? undefined : state.settings.pauseUntil?.[pauseEntry];
  const run = (method: 'zapper.start' | 'picker.start' | 'reader.toggle') => {
    if (tabId === null) return;
    rpc.call(method, { tabId }).then(() => window.close(), onError);
  };
  const popupsOn = popups?.policy !== 'allow';
  const setPopupsOn = (on: boolean) => {
    if (hostname === null || tabId === null) return;
    setWorking(true);
    rpc
      .call('popups.setPolicy', { host: hostname, policy: on ? null : 'allow' })
      .then(() => rpc.call('popups.recent', { tabId }))
      .then(setPopups)
      .catch(onError)
      .finally(() => setWorking(false));
  };
  return (
    <div className="flex h-full flex-col gap-2" data-testid="popup-simple">
      <div className="noad-box px-3">
        <SwitchRow
          title="Protect this site"
          sub={
            site === 'paused' && until !== undefined
              ? `Paused for ${untilText(until, now)} more`
              : site === 'off-here'
                ? 'Off on this site. Other sites stay protected.'
                : 'Block ads and trackers here'
          }
          on={site === 'on'}
          disabled={off}
          testId="simple-protect"
          action={
            site === 'on' || site === 'paused' ? (
              <button
                type="button"
                className={`${smallBtn} h-6 ${site === 'paused' ? 'noad-paused-btn' : ''}`}
                disabled={off}
                title={
                  site === 'paused'
                    ? `Resume NoAd on ${hostname}`
                    : `Pause NoAd on ${hostname} for 1 hour; it starts again by itself`
                }
                data-testid={site === 'paused' ? 'simple-resume' : 'simple-pause'}
                onClick={() => (site === 'paused' ? onPause(false) : onPause(true, 60))}
              >
                <Glyph d={site === 'paused' ? ICON.resume : ICON.pause} className="size-3.5 shrink-0" />
                {site === 'paused' ? 'Resume' : 'Pause 1 h'}
              </button>
            ) : undefined
          }
          onChange={(on) => onPause(!on)}
        />
        <SwitchRow
          title="Hide page clutter"
          sub="Cookie notices, chat boxes, sticky bars"
          on={policy?.policy.cosmetic ?? false}
          disabled={off || site !== 'on'}
          testId="simple-hide"
          onChange={(on) =>
            hostname !== null &&
            policy !== null &&
            onSite(policy.own ? policy.policy.host : hostname, { cosmetic: on })
          }
        />
        <SwitchRow
          title="Block pop-ups"
          sub={
            popups === null
              ? 'New tabs and windows the site opens'
              : popups.policy === 'block'
                ? 'Block all (set in Advanced)'
                : popups.policy === 'allow'
                  ? 'Allowed on this site'
                  : popups.items.length === 0
                    ? 'None blocked on this page'
                    : `${popups.items.length} blocked on this page`
          }
          on={popupsOn}
          disabled={off || working || popups === null}
          testId="simple-popups"
          onChange={setPopupsOn}
        />
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <ToolButton
          d={ICON.snooze}
          label="Snooze"
          title="Hide elements until the page reloads (Z)"
          testId="simple-zapper"
          disabled={off || site !== 'on'}
          onClick={() => run('zapper.start')}
        />
        <ToolButton
          d={ICON.reader}
          label="Reader"
          title="Show this article without clutter (R)"
          testId="simple-reader"
          disabled={busy || noSite}
          onClick={() => run('reader.toggle')}
        />
        <ToolButton
          d={ICON.banish}
          label="Banish"
          title="Still an ad? Hide it for good (E)"
          testId="simple-picker"
          disabled={off || site !== 'on'}
          onClick={() => run('picker.start')}
        />
        <ToolButton
          d={ICON.unlock}
          label="Unlock page"
          title="Let the page scroll again and remove blur and dark overlays"
          testId="simple-unlock"
          disabled={off || site !== 'on'}
          onClick={() => {
            if (tabId === null) return;
            setNote(null);
            rpc.call('hiding.unlock', { tabId }).then((r) => {
              const done = [
                r.unlocked ? 'scrolling unlocked' : '',
                r.unblurred > 0 ? 'blur removed' : '',
                r.backdrops > 0 ? `${r.backdrops} backdrop${r.backdrops === 1 ? '' : 's'} removed` : '',
              ].filter((x) => x !== '');
              setNote(
                done.length > 0
                  ? `${done.join(', ').replace(/^./, (c) => c.toUpperCase())}.`
                  : 'No scroll lock or blur found. NoAd keeps scrolling open until the page loads again.',
              );
            }, onError);
          }}
        />
        <ToolButton
          d={ICON.link}
          label="Clean link"
          title="Copy this page's address without tracking parameters"
          testId="simple-clean-link"
          disabled={url === null}
          onClick={() => {
            if (url === null) return;
            const { url: clean, removed } = cleanLink(url);
            navigator.clipboard
              .writeText(clean)
              .then(
                () =>
                  setNote(
                    removed.length === 0
                      ? 'Copied. The address had no tracking parameters.'
                      : `Copied. Removed ${removed.join(', ')}.`,
                  ),
                onError,
              );
          }}
        />
        <ToolButton
          d={ICON.broken}
          label="Broken?"
          title="Fixes for a site that does not work"
          testId="simple-broken"
          disabled={noSite}
          onClick={() => setBroken(true)}
        />
      </div>
      {note !== null && (
        <p className="text-accent text-[11px]" role="status" data-testid="simple-note">
          {note}
        </p>
      )}
      <AllSitesCard stats={stats} full={false} />
      {broken && hostname !== null && (
        <BrokenSheet hostname={hostname} fixes={fixes} onClose={() => setBroken(false)} />
      )}
    </div>
  );
}

/** Off on this site (no end time): only what still works. */
export function OffHere({
  hostname,
  tabId,
  url,
  busy,
  onResume,
  onError,
}: {
  hostname: string;
  tabId: number;
  url: string | null;
  busy: boolean;
  onResume: () => void;
  onError: (e: unknown) => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2" data-testid="off-here">
      <div className="bg-surface border-muted/60 flex flex-col gap-2 border p-2.5">
        <p>
          <b className="text-text text-sm">NoAd is off on {hostname}</b>
          <span className="text-muted block text-[11px]">Other sites stay protected.</span>
        </p>
        <button
          type="button"
          disabled={busy}
          data-testid="turn-on-site"
          onClick={onResume}
          className="noad-btn-primary chamfer-sm bg-volt text-on-volt py-2 text-[11px] font-bold tracking-[0.12em] uppercase disabled:opacity-50"
        >
          Turn on for this site
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <ToolButton
          d={ICON.reader}
          label="Reader"
          title="Show this article without clutter (R)"
          testId="off-reader"
          disabled={busy}
          onClick={() => void rpc.call('reader.toggle', { tabId }).then(() => window.close(), onError)}
        />
        <ToolButton
          d={ICON.link}
          label="Clean link"
          title="Copy this page's address without tracking parameters"
          testId="off-clean-link"
          disabled={url === null}
          onClick={() => {
            if (url === null) return;
            const { url: clean, removed } = cleanLink(url);
            navigator.clipboard
              .writeText(clean)
              .then(
                () =>
                  setNote(
                    removed.length === 0
                      ? 'Copied. The address had no tracking parameters.'
                      : `Copied. Removed ${removed.join(', ')}.`,
                  ),
                onError,
              );
          }}
        />
      </div>
      {note !== null && (
        <p className="text-muted text-xs" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

export const GRADE_TEXT: Record<SiteSecurity['score']['grade'], string> = {
  A: 'Looks good',
  B: 'Mostly good',
  C: 'Some concerns',
  D: 'Poor',
  F: 'Unsafe',
};
/** Tile colour and a letter colour that keeps contrast on it in both themes. */
export const GRADE_BG: Record<SiteSecurity['score']['grade'], string> = {
  A: 'bg-volt text-on-volt',
  B: 'bg-volt/70 text-on-volt',
  C: 'bg-amber text-bg',
  D: 'bg-crimson text-bg',
  F: 'bg-crimson text-bg',
};

const cardCls = 'noad-box px-2.5 py-1.5';
/** A box whose content scrolls; its edge (drawn around the box) stays in place. */
function ScrollCard({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <div className={`${cardCls} flex min-h-0 flex-col`} data-testid={testId}>
      <div className="min-h-0 overflow-y-auto">{children}</div>
    </div>
  );
}
const cardTitle = 'text-muted font-mono text-[9.5px] font-semibold tracking-[0.14em] uppercase';

/** The four page guards that act on this page, from Settings → Privacy. */
const GUARDS: { id: 'scamGuard' | 'clipboardGuard' | 'fingerprintGuard' | 'httpsUpgrade'; label: string }[] =
  [
    { id: 'scamGuard', label: 'Scam page' },
    { id: 'clipboardGuard', label: 'Clipboard' },
    { id: 'fingerprintGuard', label: 'Fingerprint' },
    { id: 'httpsUpgrade', label: 'HTTPS upgrade' },
  ];

function connectionText(site: SiteSecurity): string {
  if (!site.https) return 'HTTP · not encrypted';
  if (site.tls === null) return site.tlsSupported ? 'HTTPS · no TLS details yet' : 'HTTPS';
  const parts = ['HTTPS', site.tls.protocol, site.tls.state === 'secure' ? 'valid' : site.tls.state].filter(
    (p): p is string => p !== null,
  );
  return parts.join(' · ');
}

/**
 * Security: the grade and the connection, the warnings that count (medium
 * and high), why the site has its grade, and the page guards.
 */
export function SecurityView({ site, tabId }: { site: SiteSecurity; tabId: number }) {
  const { score } = site;
  const warnings = site.findings.filter((f) => f.confidence !== 'low');
  const [privacy, setPrivacy] = useState<PrivacyView | null>(null);
  useEffect(() => {
    rpc.call('privacy.get').then(setPrivacy, () => setPrivacy(null));
  }, []);
  return (
    <div className="flex h-full flex-col gap-2" data-testid="popup-security">
      <div className="grid grid-cols-2 gap-2">
        <div className="flex items-center gap-2.5" data-testid="privacy-score">
          <span
            className={`chamfer-sm font-display grid h-[46px] w-[42px] shrink-0 place-items-center text-[22px] font-bold ${GRADE_BG[score.grade]}`}
          >
            {score.grade}
          </span>
          <span className="flex min-w-0 flex-col">
            <b className="text-text text-[13px]">{GRADE_TEXT[score.grade]}</b>
            <span className="text-muted text-[11px]">Privacy score {score.score} / 100</span>
          </span>
        </div>
        <div className={cardCls} data-testid="popup-connection">
          <p className={cardTitle}>Connection</p>
          <p className="text-text text-[11px] font-semibold">{connectionText(site)}</p>
        </div>
      </div>
      <div className={cardCls}>
        <p className={`${cardTitle} flex justify-between`}>
          <span>Warnings</span>
          <span className={warnings.length === 0 ? 'text-accent' : 'text-amber'}>{warnings.length}</span>
        </p>
        {warnings.length === 0 ? (
          <p className="text-muted text-[11.5px]">No security warning.</p>
        ) : (
          <ul className="flex flex-col" data-testid="popup-findings">
            {warnings.slice(0, 3).map((f, i) => (
              <li
                key={`${f.code}-${i}`}
                className="flex items-start gap-2 py-0.5 text-[11.5px]"
                data-code={f.code}
                data-confidence={f.confidence}
              >
                <span
                  aria-hidden="true"
                  className={`mt-1 size-2 shrink-0 rotate-45 ${f.confidence === 'high' ? 'bg-crimson' : 'bg-amber'}`}
                />
                <span className="sr-only">{f.confidence === 'high' ? 'High' : 'Medium'}:</span>
                <span className="text-text min-w-0 truncate" title={f.message}>
                  {f.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid min-h-[96px] flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)] gap-2">
        <ScrollCard>
          <p className={`${cardTitle} flex justify-between`}>
            <span>Why this grade</span>
            <button
              type="button"
              className="text-accent tracking-normal normal-case hover:underline"
              data-testid="popup-security-details"
              onClick={() =>
                void openExtensionPage(api, `dashboard.html?tab=${tabId}#security`).then(() => window.close())
              }
            >
              Details
            </button>
          </p>
          <ul data-testid="grade-why">
            {score.items.map((i) => (
              <li
                key={i.id}
                title={i.detail}
                data-testid={i.points > 0 ? 'grade-reason' : undefined}
                className="border-line flex justify-between gap-2 border-b py-[3px] text-[11px] last:border-b-0"
              >
                <span className="text-text min-w-0 truncate">
                  {i.label}
                  <span className="sr-only">: {i.detail}</span>
                </span>
                <b className={`font-mono text-[10px] ${i.points > 0 ? 'text-amber' : 'text-accent'}`}>
                  {i.points > 0 ? `−${i.points}` : '✓'}
                </b>
              </li>
            ))}
            {score.notMeasured.map((n) => (
              <li key={n} className="text-muted py-[3px] text-[11px]">
                Not measured: {n}
              </li>
            ))}
          </ul>
        </ScrollCard>
        <ScrollCard testId="popup-guards">
          <p className={cardTitle}>Guards here</p>
          <ul>
            {GUARDS.map((g) => {
              const on = privacy?.guards[g.id];
              return (
                <li
                  key={g.id}
                  className="border-line flex justify-between border-b py-[3px] text-[11px] last:border-b-0"
                >
                  <span className="text-text">{g.label}</span>
                  <b className={`font-mono text-[10px] ${on ? 'text-accent' : 'text-muted'}`}>
                    {on === undefined ? '…' : on ? 'ON' : 'OFF'}
                  </b>
                </li>
              );
            })}
          </ul>
        </ScrollCard>
      </div>
    </div>
  );
}
