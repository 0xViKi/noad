import {
  type ComponentType,
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  BlockCategory,
  Config,
  ModePickerStyle,
  ProtectionState,
  StatsOverview,
  Tours,
  UiMode,
  UiSettings,
} from '@noad/shared-types';
import { defaultUiSettings } from '@noad/shared-types';
import { BRAND, sumCounts } from '@noad/shared-types';
import { openExtensionPage } from '@noad/browser-adapters';
import {
  BrandFooter,
  Button,
  CategoryShield,
  CountUp,
  DailyBars,
  FullName,
  MODE_INFO,
  ModeSelector,
  Panel,
  Pillars,
  PowerSwitch,
  SERIES,
  Sparkline,
  StatusDot,
  ReleaseName,
  Wordmark,
  formatCount,
} from '@noad/ui-components';
import { currentUi, markReady, mount } from './shared/bootstrap.tsx';
import { PowerPanel, setOffLook } from './power.tsx';
import { offText, useNow } from './shared/off-time.ts';
import { CommandPalette } from './shared/palette.tsx';
import { Tour, type TourStep } from './shared/tour.tsx';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sum = sumCounts;

/**
 * The Overview's top band: the brand, the protection status, and today's
 * blocks as a shield split by category with the last 7 days beside it.
 */
function Hero({ state, overview }: { state: ProtectionState | null; overview: StatsOverview | null }) {
  const today = overview?.days.at(-1);
  const counts = today ?? { ads: 0, trackers: 0, threats: 0, other: 0 };
  const [hover, setHover] = useState<BlockCategory | null>(null);
  const on = state?.settings.enabled ?? false;
  const status = !state
    ? null
    : !on
      ? { tone: 'muted' as const, text: 'Protection is off' }
      : state.backend.error
        ? { tone: 'crimson' as const, text: 'Filtering failed' }
        : state.backend.ready
          ? { tone: 'lime' as const, text: 'Protected' }
          : { tone: 'amber' as const, text: 'Loading filters…' };
  return (
    <section
      className={`chamfer animate-rise p-px ${on ? 'bg-volt' : 'bg-line'}`}
      aria-labelledby="overview-title"
      data-testid="dash-hero"
    >
      <div className="chamfer bg-surface relative overflow-hidden p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--noad-volt), transparent 70%)' }}
        />
        <div className="relative grid items-center gap-6 md:grid-cols-[1fr_auto]">
          <div className="flex min-w-0 flex-col gap-3">
            <h1
              id="overview-title"
              className="font-display text-volt light:text-muted text-xs font-semibold tracking-[0.32em] uppercase"
            >
              Overview
            </h1>
            <p className="font-display text-text text-3xl font-bold tracking-tight md:text-4xl">
              {BRAND.tagline}
            </p>
            <Pillars className="text-muted" />
            {status && (
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" role="status">
                <span className="flex items-center gap-2">
                  <StatusDot tone={status.tone} />
                  <span className="text-text font-semibold">{status.text}</span>
                </span>
                {state && on && (
                  <span className="text-muted">
                    Mode{' '}
                    <span className="text-text font-semibold">{MODE_INFO[state.settings.mode].label}</span>
                  </span>
                )}
              </p>
            )}
          </div>
          {overview && (
            <div className="flex items-center gap-6">
              <CategoryShield
                counts={counts}
                label="Blocked today"
                size={150}
                tone={status?.tone ?? 'muted'}
                onHover={setHover}
                testId="dash-shield"
                tooltip="bottom"
              >
                <span className="text-muted text-[10px] tracking-[0.2em] uppercase">Today</span>
                <CountUp value={sum(counts)} className="font-display text-text text-3xl font-bold" />
              </CategoryShield>
              <div className="flex w-44 flex-col gap-2">
                <ul className="flex flex-col gap-1 text-xs">
                  {(['ads', 'trackers', 'threats', 'other'] as const).map((c) => (
                    <li
                      key={c}
                      className={`flex items-center gap-2 border px-1.5 py-0.5 transition-colors duration-150 ${
                        hover === c ? 'border-current' : 'border-transparent'
                      }`}
                      style={
                        hover === c
                          ? {
                              color: SERIES[c].color,
                              background: `linear-gradient(90deg, color-mix(in srgb, ${SERIES[c].color} 16%, transparent), transparent)`,
                            }
                          : undefined
                      }
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-block size-2 rounded-[2px] ${SERIES[c].className}`}
                      />
                      <span className="text-muted">{SERIES[c].label}</span>
                      <span className="text-text ml-auto font-mono tabular-nums">
                        {formatCount(counts[c])}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="border-line border-t pt-2">
                  <span className="text-muted text-[10px] tracking-[0.2em] uppercase">7 days</span>
                  <Sparkline
                    points={overview.days.slice(-7).map((d) => ({ date: d.date, blocked: sum(d) }))}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: string;
  hint?: string;
  testId?: string;
}) {
  return (
    <div className="noad-tile bg-surface2 border-line flex flex-col gap-1 border p-3">
      <span className="text-muted text-[11px] tracking-wider uppercase">{label}</span>
      <span className="noad-tile-value font-display text-text text-2xl font-bold" data-testid={testId}>
        {value}
      </span>
      {hint && <span className="text-muted text-[11px]">{hint}</span>}
    </div>
  );
}

function ProtectionPanel({
  state,
  busy,
  onChange,
  look,
}: {
  look: ModePickerStyle;
  state: ProtectionState;
  busy: boolean;
  onChange: (run: () => Promise<ProtectionState>) => void;
}) {
  const { settings, backend } = state;
  const status = !settings.enabled
    ? { tone: 'muted' as const, text: 'Off everywhere' }
    : backend.error
      ? { tone: 'crimson' as const, text: `Filtering failed: ${backend.error}` }
      : backend.ready
        ? {
            tone: 'lime' as const,
            text: `Active · ${backend.active.length} filter set${backend.active.length === 1 ? '' : 's'}${
              backend.rules === null ? '' : ` · ${formatCount(backend.rules)} rules`
            }`,
          }
        : { tone: 'amber' as const, text: 'Loading filters…' };
  return (
    <Panel title="Protection" accent={settings.enabled ? 'volt' : 'line'}>
      <div className="flex flex-col gap-5">
        <p className="flex items-center gap-2 text-sm" role="status" data-testid="dashboard-status">
          <StatusDot tone={status.tone} />
          <span className={status.tone === 'crimson' ? 'text-crimson' : 'text-text'}>{status.text}</span>
        </p>
        <ModeSelector
          look={look}
          value={settings.mode}
          disabled={busy || !settings.enabled}
          onChange={(mode) => onChange(() => rpc.call('protection.update', { mode }))}
        />
      </div>
    </Panel>
  );
}

function PausedSites({
  state,
  busy,
  onChange,
}: {
  state: ProtectionState;
  busy: boolean;
  onChange: (run: () => Promise<ProtectionState>) => void;
}) {
  const sites = state.settings.pausedSites;
  return (
    <Panel title={`Paused sites · ${sites.length}`}>
      {sites.length === 0 ? (
        <p className="text-muted text-sm">No sites paused. Pause a site from the toolbar popup.</p>
      ) : (
        <ul className="flex max-h-72 flex-col overflow-auto" data-testid="paused-sites">
          {sites.map((hostname) => (
            <li
              key={hostname}
              className="border-line flex items-center justify-between gap-3 border-t py-1.5 first:border-t-0"
            >
              <span className="text-text truncate font-mono text-sm">{hostname}</span>
              <button
                type="button"
                disabled={busy}
                className="text-accent text-xs underline-offset-2 hover:underline disabled:opacity-50"
                onClick={() => onChange(() => rpc.call('protection.pauseSite', { hostname, paused: false }))}
              >
                Resume
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TopDomains({ overview }: { overview: StatsOverview }) {
  const top = overview.topDomains;
  const max = top[0]?.count ?? 1;
  return (
    <Panel title={`Top blocked domains · ${overview.retentionDays} days`}>
      {top.length === 0 ? (
        <p className="text-muted text-sm">Nothing blocked yet.</p>
      ) : (
        <ol className="flex flex-col gap-2" data-testid="top-domains">
          {top.map((d) => (
            <li key={d.domain} className="flex flex-col gap-1">
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-text truncate font-mono">{d.domain}</span>
                <span className="text-muted font-mono">{formatCount(d.count)}</span>
              </div>
              <div className="bg-surface2 h-1">
                <div
                  className="bg-magenta h-1 rounded-r-[2px]"
                  style={{ width: `${(d.count / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function StatsData({ overview, onClear }: { overview: StatsOverview; onClear: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Panel title="Statistics data">
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Counts per day and the blocked domains, kept on this device for {overview.retentionDays} days (
          {(overview.bytes / 1024).toFixed(1)} KB). No page addresses, nothing sent anywhere. Counting since{' '}
          {new Date(overview.since).toLocaleDateString()}.
        </p>
        {confirming ? (
          <div className="flex items-center gap-2">
            <span className="text-amber">Delete all statistics?</span>
            <Button
              variant="secondary"
              onClick={() => void onClear().then(() => setConfirming(false))}
              data-testid="confirm-clear"
            >
              Delete
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </div>
        ) : (
          <Button variant="secondary" className="self-start" onClick={() => setConfirming(true)}>
            Clear statistics
          </Button>
        )}
      </div>
    </Panel>
  );
}

/** Outline icons for the sidebar (24-unit paths, drawn with the text colour). */
const NAV_ICON: Record<string, string> = {
  overview: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  statistics: 'M5 20V10M12 20V4M19 20v-7',
  privacy: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  logger: 'M5 6h14M5 12h14M5 18h9',
  lists: 'M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5',
  domains: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  hiding: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 20L20 4',
  rules: 'M8 6l-5 6 5 6M16 6l5 6-5 6',
  sites: 'M4 5h16v14H4zM4 9h16',
  profiles: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c1-4 4-6 8-6s7 2 8 6',
  security: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  dns: 'M4 5h16v5H4zM4 14h16v5H4zM7 7.5h.5M7 16.5h.5',
  reader: 'M4 5h7v14H4zM13 5h7v14h-7z',
  performance: 'M13 3L5 14h6l-1 7 8-11h-6z',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  'import-export': 'M12 3v12M7 10l5 5 5-5M4 20h16',
  appearance: 'M15 4l5 5-8 8-5-5zM7 12l-3 3v5h5l3-3',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  diagnostics: 'M10 3h4M12 3v4M6 21h12l-4-9V7h-4v5z',
  setup: 'M12 3v18M3 12h18',
  about: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5',
};

function NavIcon({ id }: { id: string }) {
  const d = NAV_ICON[id];
  if (!d) return <span aria-hidden="true" className="size-3.5 shrink-0" />;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="noad-nav-icon size-3.5 shrink-0 fill-none stroke-current stroke-[1.8]"
    >
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Overview({
  ui,
  signal,
  onProtection,
}: {
  ui: UiSettings;
  signal: number;
  onProtection: (s: ProtectionState) => void;
}) {
  const look = ui.modePicker;
  const [state, setState] = useState<ProtectionState | null>(null);
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rpc.call('protection.get').then(setState, (e: unknown) => setError(errorText(e)));
  }, [signal]);
  useEffect(() => {
    const load = () => rpc.call('stats.overview').then(setOverview, (e: unknown) => setError(errorText(e)));
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, []);

  // While filters load (startup, a list update), follow the backend until it is ready.
  const loading = state !== null && !state.backend.ready;
  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(() => {
      rpc.call('protection.get').then(setState, () => undefined);
    }, 500);
    return () => clearInterval(timer);
  }, [loading]);

  const change = useCallback(
    (run: () => Promise<ProtectionState>) => {
      setBusy(true);
      run()
        .then(
          (s) => {
            setState(s);
            onProtection(s);
            setError(null);
          },
          (e: unknown) => setError(errorText(e)),
        )
        .finally(() => setBusy(false));
    },
    [onProtection],
  );

  // First meaningful render: protection state and statistics are on screen.
  const ready = state !== null && overview !== null;
  useEffect(() => {
    if (ready) markReady();
  }, [ready]);

  const today = overview?.days.at(-1);
  const month = overview ? overview.days.reduce((n, d) => n + sum(d), 0) : 0;

  return (
    <div className="flex flex-col gap-5">
      <Hero state={state} overview={overview} />
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      {state && <PowerPanel state={state} busy={busy} look={ui.powerStyle} onChange={change} />}
      <div className="grid gap-5 lg:grid-cols-2">
        {state && <ProtectionPanel look={look} state={state} busy={busy} onChange={change} />}
        {overview && (
          <Panel title="Blocked">
            <div className="grid grid-cols-3 gap-2">
              <Tile label="Today" value={formatCount(today ? sum(today) : 0)} testId="dash-today" />
              <Tile label={`${overview.retentionDays} days`} value={formatCount(month)} />
              <Tile
                label="Total"
                value={formatCount(sum(overview.total))}
                hint={`since ${new Date(overview.since).toLocaleDateString()}`}
                testId="dash-total"
              />
            </div>
            <ul className="mt-3 grid grid-cols-3 gap-2 text-xs">
              {(['ads', 'trackers', 'other'] as const).map((c) => (
                <li key={c} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`inline-block size-2 rounded-[2px] ${SERIES[c].className}`}
                  />
                  <span className="text-muted">{SERIES[c].label}</span>
                  <span className="text-text ml-auto font-mono">{formatCount(overview.total[c])}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
      {overview && (
        <Panel title={`Blocked per day · ${overview.retentionDays} days`}>
          <DailyBars days={overview.days} />
        </Panel>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        {overview && <TopDomains overview={overview} />}
        {state && <PausedSites state={state} busy={busy} onChange={change} />}
      </div>
      {overview && (
        <StatsData
          overview={overview}
          onClear={async () => {
            try {
              setOverview(await rpc.call('stats.clear'));
            } catch (e) {
              setError(errorText(e));
            }
          }}
        />
      )}
    </div>
  );
}

/** A menu group label: small capitals with a thin line to the edge. */
function NavGroup({ label }: { label: string }) {
  return (
    <li className="noad-nav-group" data-testid="nav-group">
      {label}
    </li>
  );
}

/** Each section is its own chunk, loaded when first opened. */
const section = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

/**
 * The sections in menu order: the most-used first (no label), then the
 * Protection, Customize, Tools and Help groups. The command palette uses
 * the same order.
 */
const SECTIONS = [
  { id: 'overview', group: 'top', label: 'Overview', advanced: false, Page: null },
  {
    id: 'statistics',
    group: 'top',
    label: 'Statistics',
    advanced: false,
    Page: section(() => import('./statistics.tsx'), 'StatisticsPage'),
  },
  {
    id: 'sites',
    group: 'top',
    label: 'Sites',
    advanced: false,
    Page: section(() => import('./sites.tsx'), 'SitesPage'),
  },
  {
    id: 'activity',
    group: 'top',
    label: 'Activity',
    advanced: false,
    Page: section(() => import('./activity.tsx'), 'ActivityPage'),
  },
  {
    id: 'lists',
    group: 'Protection',
    label: 'Filter lists',
    advanced: false,
    Page: section(() => import('./lists.tsx'), 'ListsPage'),
  },
  {
    id: 'domains',
    group: 'Protection',
    label: 'Blocked domains',
    advanced: false,
    Page: section(() => import('./domains.tsx'), 'DomainsPage'),
  },
  {
    id: 'hiding',
    group: 'Protection',
    label: 'Hiding',
    advanced: false,
    Page: section(() => import('./hiding.tsx'), 'HidingPage'),
  },
  {
    id: 'privacy',
    group: 'Protection',
    label: 'Privacy',
    advanced: false,
    Page: section(() => import('./privacy.tsx'), 'PrivacyPage'),
  },
  {
    id: 'security',
    group: 'Protection',
    label: 'Security',
    advanced: false,
    Page: section(() => import('./security.tsx'), 'SecurityPage'),
  },
  { id: 'appearance', group: 'Customize', label: 'Appearance', advanced: false, Page: null },
  {
    id: 'reader',
    group: 'Customize',
    label: 'Reader view',
    advanced: false,
    Page: section(() => import('./reader.tsx'), 'ReaderPage'),
  },
  { id: 'settings', group: 'Customize', label: 'Settings', advanced: false, Page: null },
  {
    id: 'profiles',
    group: 'Customize',
    label: 'Profiles',
    advanced: true,
    Page: section(() => import('./profiles.tsx'), 'ProfilesPage'),
  },
  {
    id: 'logger',
    group: 'Tools',
    label: 'Logger',
    advanced: true,
    Page: section(() => import('./logger.tsx'), 'LoggerPage'),
  },
  {
    id: 'rules',
    group: 'Tools',
    label: 'Rules',
    advanced: true,
    Page: section(() => import('./rules.tsx'), 'RulesPage'),
  },
  {
    id: 'dns',
    group: 'Tools',
    label: 'DNS',
    advanced: true,
    Page: section(() => import('./dns.tsx'), 'DnsPage'),
  },
  {
    id: 'performance',
    group: 'Tools',
    label: 'Performance',
    advanced: true,
    Page: section(() => import('./performance.tsx'), 'PerformancePage'),
  },
  {
    id: 'diagnostics',
    group: 'Tools',
    label: 'Diagnostics',
    advanced: true,
    Page: section(() => import('./diagnostics.tsx'), 'DiagnosticsPage'),
  },
  {
    id: 'import-export',
    group: 'Tools',
    label: 'Import/Export',
    advanced: false,
    Page: section(() => import('./import-export.tsx'), 'ImportExportPage'),
  },
  {
    id: 'about',
    group: 'Help',
    label: 'About',
    advanced: false,
    Page: section(() => import('./about.tsx'), 'AboutPage'),
  },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const AppearancePage = lazy(() => import('./appearance.tsx').then((m) => ({ default: m.AppearancePage })));
const SettingsPage = lazy(() => import('./settings.tsx').then((m) => ({ default: m.SettingsPage })));

const nav = (...ids: SectionId[]) => ids.map((id) => `[data-nav="${id}"]`);
/** Once, after the first setup. */
const TOUR_DASHBOARD: readonly TourStep[] = [
  {
    targets: ['[data-testid="dash-hero"]'],
    title: 'Overview',
    text: 'What NoAd blocked today, and whether you are protected.',
  },
  {
    targets: nav('statistics', 'sites'),
    title: 'Statistics and Sites',
    text: 'See what was blocked. Change NoAd for one site.',
  },
  {
    targets: nav('lists', 'domains', 'hiding', 'privacy', 'security'),
    title: 'Protection',
    text: 'Lists, hiding, privacy and security. Setup already set these.',
  },
  {
    targets: nav('appearance', 'reader', 'settings'),
    title: 'Customize',
    text: 'Change the look or a setting. "Advanced", below the menu, adds more tools.',
  },
];
/** The first time Advanced is on. */
const TOUR_ADVANCED: readonly TourStep[] = [
  {
    targets: nav('logger', 'rules'),
    title: 'Logger and Rules',
    text: 'See why a request was blocked. Write your own rules.',
  },
  {
    targets: nav('dns', 'performance', 'diagnostics'),
    title: 'DNS, Performance, Diagnostics',
    text: 'Look up a domain, check the speed, find a problem.',
  },
];

const LAST_SECTION = 'noad.dashboard.last';
const isSection = (id: string | null): id is SectionId => SECTIONS.some((x) => x.id === id);
const sectionFromHash = (): SectionId => {
  const hash = window.location.hash.slice(1);
  if (isSection(hash)) return hash;
  // Appearance → Dashboard opens on: Overview, or the section open last time.
  if (currentUi()?.dashboardStart === 'last') {
    const last = localStorage.getItem(LAST_SECTION);
    if (isSection(last)) return last;
  }
  return 'overview';
};

/** On every section while NoAd is off on all sites: when it turns on again, and a Turn on button. */
function OffBanner({ state, onOn }: { state: ProtectionState; onOn: (s: ProtectionState) => void }) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  if (state.settings.enabled) return null;
  return (
    <div
      role="status"
      data-testid="off-banner"
      className="chamfer-sm border-magenta bg-surface flex flex-wrap items-center justify-between gap-3 border px-4 py-2.5"
    >
      <p className="text-sm">
        <strong className="text-text font-semibold">NoAd is off on all sites.</strong>{' '}
        <span className="text-muted">{offText(state.settings, now)}</span>
      </p>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          rpc
            .call('protection.update', { enabled: true })
            .then(onOn, () => undefined)
            .finally(() => setBusy(false));
        }}
      >
        Turn on
      </Button>
    </div>
  );
}

/** The sidebar marker: follows the open section (Motion → Sidebar: slide, trail, jump). */
function useNavMark(current: SectionId, shown: number) {
  const list = useRef<HTMLUListElement>(null);
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    setBox(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [current, shown]);
  return { list, box };
}

function Dashboard() {
  const [ui, setUi] = useState<UiSettings>(() => currentUi() ?? defaultUiSettings());
  const [current, setCurrent] = useState<SectionId>(sectionFromHash);
  const [protection, setProtection] = useState<ProtectionState | null>(null);
  const [signal, setSignal] = useState(0);
  const [palette, setPalette] = useState(0);
  const mode = ui.mode;
  // The tours: a new user's, after the first setup; or again from Settings.
  const [tours, setTours] = useState<Tours | null>(null);
  const tour =
    tours === null
      ? null
      : !tours.dashboard
        ? current === 'overview'
          ? 'dashboard'
          : null
        : !tours.advanced && mode === 'advanced'
          ? 'advanced'
          : null;
  const endTour = () => {
    if (tour === null) return;
    setTours((t) => t && { ...t, [tour]: true });
    void rpc.call('config.update', { tours: { [tour]: true } }).catch(() => undefined);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const onHash = () => setCurrent(sectionFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(LAST_SECTION, current);
    } catch {
      // storage unavailable: the dashboard opens on Overview next time
    }
  }, [current]);
  useEffect(() => {
    rpc.call('config.get').then(
      ({ config }) => {
        setUi(config.ui);
        if (config.onboarding.completedAt !== null) setTours(config.tours);
      },
      () => undefined,
    );
  }, []);
  // NoAd on all sites: for the off banner. The background turns it on again at the chosen time.
  useEffect(() => {
    const load = () => rpc.call('protection.get').then(setProtection, () => undefined);
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [current]);
  // NoAd off on all sites: the panels are dimmed on every section.
  useEffect(() => {
    if (protection) setOffLook(!protection.settings.enabled);
  }, [protection]);
  const changeMode = (next: UiMode) => {
    setUi((u) => ({ ...u, mode: next }));
    void rpc.call('config.update', { ui: { mode: next } }).catch(() => undefined);
  };
  // An Advanced section opened by link stays listed while it is open.
  const shown = SECTIONS.filter((x) => mode === 'advanced' || !x.advanced || x.id === current);
  const active = SECTIONS.find((x) => x.id === current)!;
  const { list, box } = useNavMark(current, shown.length);
  const navClass = (id: string) =>
    `noad-nav flex items-center gap-2.5 border-l-2 px-3 py-1.5 ${
      current === id ? 'bg-surface2 text-text border-volt font-semibold' : 'text-muted border-transparent'
    }`;
  return (
    <div className="noad-ambient bg-bg grid-backdrop min-h-screen">
      {/* Motion → Turning on or off: the effect's layer over the whole dashboard. */}
      <div aria-hidden="true" className="noad-power-fx" />
      {/* The background sweep (theme.css): once per opened section. */}
      <div key={current} aria-hidden="true" className="noad-sweep">
        <div className="noad-sweep-beam" />
        <div className="noad-sweep-window">
          <span />
        </div>
      </div>
      <div className="relative mx-auto flex max-w-6xl gap-8 px-6 py-8">
        <nav aria-label="Dashboard" className="sticky top-8 flex w-52 shrink-0 flex-col gap-4 self-start">
          <div className="flex flex-col gap-1">
            <Wordmark />
            <FullName />
            <a
              href="#about"
              title="About this version"
              data-testid="release-link"
              className="text-muted hover:text-text -my-1 self-start py-1 font-mono text-[11px]"
            >
              <ReleaseName version={api.runtime.getManifest().version} />
            </a>
          </div>
          <button
            type="button"
            onClick={() => setPalette((n) => n + 1)}
            className="bg-surface2 border-line text-muted hover:text-text flex items-center justify-between border px-3 py-1.5 text-left text-sm"
            aria-keyshortcuts="Control+K"
          >
            Search
            <kbd className="font-mono text-[10px]">Ctrl K</kbd>
          </button>
          <ul ref={list} className="noad-nav-list flex flex-col gap-0.5 text-sm">
            {box && (
              <li
                aria-hidden="true"
                key="mark"
                className="noad-nav-mark"
                style={{ transform: `translateY(${box.top}px)`, height: box.height }}
              />
            )}
            {shown
              .filter((x) => x.id !== 'about')
              .map((x, i, all) => (
                <Fragment key={x.id}>
                  {x.group !== 'top' && x.group !== all[i - 1]?.group && <NavGroup label={x.group} />}
                  <li>
                    <a
                      aria-current={current === x.id ? 'page' : undefined}
                      href={`#${x.id}`}
                      data-nav={x.id}
                      className={navClass(x.id)}
                    >
                      <NavIcon id={x.id} />
                      {x.label}
                    </a>
                  </li>
                </Fragment>
              ))}
            <NavGroup label="Help" />
            <li>
              <button
                type="button"
                className="noad-nav text-muted flex w-full items-center gap-2.5 border-l-2 border-transparent px-3 py-1.5 text-left"
                onClick={() => void openExtensionPage(api, 'onboarding.html')}
              >
                <NavIcon id="setup" />
                Setup &amp; capabilities
              </button>
            </li>
            <li>
              <a
                aria-current={current === 'about' ? 'page' : undefined}
                href="#about"
                className={navClass('about')}
              >
                <NavIcon id="about" />
                About
              </a>
            </li>
          </ul>
          <div className="border-line flex items-center justify-between gap-2 border-t pt-4">
            <span className="text-muted text-xs" id="advanced-label">
              Advanced
            </span>
            <PowerSwitch
              size="sm"
              on={mode === 'advanced'}
              label={mode === 'advanced' ? 'Show fewer sections (Simple)' : 'Show all sections (Advanced)'}
              onChange={(on) => changeMode(on ? 'advanced' : 'simple')}
            />
          </div>
        </nav>
        <main id={current} className="flex min-w-0 flex-1 flex-col gap-8">
          {protection && current !== 'overview' && (
            <OffBanner
              state={protection}
              onOn={(s) => {
                setProtection(s);
                setSignal((n) => n + 1);
              }}
            />
          )}
          <div key={current} className="noad-section-in flex flex-col gap-8">
            <Suspense fallback={<p className="noad-loading text-muted text-sm">Loading…</p>}>
              {current === 'overview' ? (
                <Overview ui={ui} signal={signal} onProtection={setProtection} />
              ) : current === 'appearance' ? (
                <AppearancePage onConfig={(c: Config) => setUi(c.ui)} />
              ) : current === 'settings' ? (
                <SettingsPage
                  onConfig={(c: Config) => setUi(c.ui)}
                  onTour={(t: Tours) => {
                    setTours(t);
                    window.location.hash = 'overview';
                  }}
                />
              ) : active.Page ? (
                <active.Page />
              ) : null}
            </Suspense>
          </div>
          <BrandFooter version={api.runtime.getManifest().version} className="mt-auto" />
        </main>
      </div>
      <CommandPalette openSignal={palette} sections={SECTIONS} />
      {tour !== null && (
        <Tour
          key={tour}
          label={tour === 'dashboard' ? 'Dashboard tour' : 'Advanced tour'}
          steps={tour === 'dashboard' ? TOUR_DASHBOARD : TOUR_ADVANCED}
          onEnd={endTour}
        />
      )}
    </div>
  );
}

void mount(<Dashboard />, 'dashboard');
