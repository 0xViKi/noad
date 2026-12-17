import { type ComponentType, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { Config, ProtectionState, StatsOverview, UiMode } from '@noad/shared-types';
import { openExtensionPage } from '@noad/browser-adapters';
import {
  Button,
  DailyBars,
  FullName,
  ModeSelector,
  Panel,
  Pillars,
  PowerSwitch,
  SERIES,
  StatusDot,
  Wordmark,
  formatCount,
} from '@noad/ui-components';
import { markReady, mount } from './shared/bootstrap.tsx';
import { CommandPalette } from './shared/palette.tsx';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sum = (c: { ads: number; trackers: number; other: number }) => c.ads + c.trackers + c.other;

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
    <div className="bg-surface2 chamfer-sm flex flex-col gap-1 p-3">
      <span className="text-muted text-[11px] tracking-wider uppercase">{label}</span>
      <span className="font-display text-text text-2xl font-bold" data-testid={testId}>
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
}: {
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
        <div className="flex items-center justify-between gap-4">
          <p className="flex items-center gap-2 text-sm" role="status" data-testid="dashboard-status">
            <StatusDot tone={status.tone} />
            <span className={status.tone === 'crimson' ? 'text-crimson' : 'text-text'}>{status.text}</span>
          </p>
          <PowerSwitch
            on={settings.enabled}
            disabled={busy}
            label={settings.enabled ? 'Turn NoAd off everywhere' : 'Turn NoAd on'}
            onChange={(enabled) => onChange(() => rpc.call('protection.update', { enabled }))}
          />
        </div>
        <ModeSelector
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
                className="text-cyan text-xs underline-offset-2 hover:underline disabled:opacity-50"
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

function Overview() {
  const [state, setState] = useState<ProtectionState | null>(null);
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rpc.call('protection.get').then(setState, (e: unknown) => setError(errorText(e)));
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

  const change = useCallback((run: () => Promise<ProtectionState>) => {
    setBusy(true);
    run()
      .then(
        (s) => {
          setState(s);
          setError(null);
        },
        (e: unknown) => setError(errorText(e)),
      )
      .finally(() => setBusy(false));
  }, []);

  // First meaningful render: protection state and statistics are on screen.
  const ready = state !== null && overview !== null;
  useEffect(() => {
    if (ready) markReady();
  }, [ready]);

  const today = overview?.days.at(-1);
  const month = overview ? overview.days.reduce((n, d) => n + sum(d), 0) : 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Overview</h1>
        <Pillars className="text-muted" />
      </header>
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        {state && <ProtectionPanel state={state} busy={busy} onChange={change} />}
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

/** Each section is its own chunk, loaded when first opened. */
const section = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

const SECTIONS = [
  { id: 'overview', label: 'Overview', advanced: false, Page: null },
  {
    id: 'statistics',
    label: 'Statistics',
    advanced: false,
    Page: section(() => import('./statistics.tsx'), 'StatisticsPage'),
  },
  {
    id: 'privacy',
    label: 'Privacy',
    advanced: false,
    Page: section(() => import('./privacy.tsx'), 'PrivacyPage'),
  },
  {
    id: 'logger',
    label: 'Logger',
    advanced: true,
    Page: section(() => import('./logger.tsx'), 'LoggerPage'),
  },
  {
    id: 'lists',
    label: 'Filter lists',
    advanced: false,
    Page: section(() => import('./lists.tsx'), 'ListsPage'),
  },
  { id: 'rules', label: 'Rules', advanced: true, Page: section(() => import('./rules.tsx'), 'RulesPage') },
  { id: 'sites', label: 'Sites', advanced: false, Page: section(() => import('./sites.tsx'), 'SitesPage') },
  {
    id: 'profiles',
    label: 'Profiles',
    advanced: true,
    Page: section(() => import('./profiles.tsx'), 'ProfilesPage'),
  },
  {
    id: 'security',
    label: 'Security',
    advanced: false,
    Page: section(() => import('./security.tsx'), 'SecurityPage'),
  },
  { id: 'dns', label: 'DNS', advanced: true, Page: section(() => import('./dns.tsx'), 'DnsPage') },
  {
    id: 'reader',
    label: 'Reader view',
    advanced: false,
    Page: section(() => import('./reader.tsx'), 'ReaderPage'),
  },
  {
    id: 'performance',
    label: 'Performance',
    advanced: true,
    Page: section(() => import('./performance.tsx'), 'PerformancePage'),
  },
  {
    id: 'activity',
    label: 'Activity',
    advanced: false,
    Page: section(() => import('./activity.tsx'), 'ActivityPage'),
  },
  {
    id: 'import-export',
    label: 'Import/Export',
    advanced: false,
    Page: section(() => import('./import-export.tsx'), 'ImportExportPage'),
  },
  { id: 'settings', label: 'Settings', advanced: false, Page: null },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    advanced: true,
    Page: section(() => import('./diagnostics.tsx'), 'DiagnosticsPage'),
  },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const SettingsPage = lazy(() => import('./settings.tsx').then((m) => ({ default: m.SettingsPage })));

const sectionFromHash = (): SectionId =>
  SECTIONS.find((x) => `#${x.id}` === window.location.hash)?.id ?? 'overview';

function Dashboard() {
  const [current, setCurrent] = useState<SectionId>(sectionFromHash);
  const [mode, setMode] = useState<UiMode>('simple');
  const [palette, setPalette] = useState(0);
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
    rpc.call('config.get').then(
      (s) => setMode(s.config.ui.mode),
      () => undefined,
    );
  }, []);
  const changeMode = (next: UiMode) => {
    setMode(next);
    void rpc.call('config.update', { ui: { mode: next } }).catch(() => undefined);
  };
  // An Advanced section opened by link stays listed while it is open.
  const shown = SECTIONS.filter((x) => mode === 'advanced' || !x.advanced || x.id === current);
  const active = SECTIONS.find((x) => x.id === current)!;
  return (
    <div className="bg-bg grid-backdrop min-h-screen">
      <div className="mx-auto flex max-w-6xl gap-8 px-6 py-8">
        <nav aria-label="Dashboard" className="sticky top-8 flex w-52 shrink-0 flex-col gap-6 self-start">
          <div className="flex flex-col gap-1">
            <Wordmark />
            <FullName />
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
          <ul className="flex flex-col gap-0.5 text-sm">
            {shown.map((x) => (
              <li key={x.id}>
                <a
                  aria-current={current === x.id ? 'page' : undefined}
                  href={`#${x.id}`}
                  className={
                    current === x.id
                      ? 'chamfer-sm bg-surface2 text-text border-volt block border-l-2 px-3 py-1.5 font-semibold'
                      : 'text-muted hover:text-text block px-3 py-1.5'
                  }
                >
                  {x.label}
                </a>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="text-muted hover:text-text w-full px-3 py-1.5 text-left"
                onClick={() => void openExtensionPage(api, 'onboarding.html')}
              >
                Setup &amp; capabilities
              </button>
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
        <main id={current} className="min-w-0 flex-1">
          <Suspense fallback={<p className="text-muted text-sm">Loading…</p>}>
            {current === 'overview' ? (
              <Overview />
            ) : current === 'settings' ? (
              <SettingsPage onConfig={(c: Config) => setMode(c.ui.mode)} />
            ) : active.Page ? (
              <active.Page />
            ) : null}
          </Suspense>
        </main>
      </div>
      <CommandPalette openSignal={palette} sections={SECTIONS} />
    </div>
  );
}

void mount(<Dashboard />);
