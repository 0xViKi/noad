import { useCallback, useEffect, useState } from 'react';
import type {
  BreakageReason,
  CapabilityReport,
  PageInfo,
  ProtectionMode,
  ProfilesView,
  ProtectionState,
  RecentBlock,
  SitePolicyPatch,
  SiteProfile,
  SiteSecurity,
  StatsSummary,
} from '@noad/shared-types';
import { BLOCK_CATEGORIES, sumCounts, zeroCounts } from '@noad/shared-types';
import { isSitePaused, openExtensionPage } from '@noad/browser-adapters';
import { CATALOG } from '@noad/catalog';
import {
  Button,
  CountUp,
  MODE_INFO,
  ModeSelector,
  Panel,
  PowerSwitch,
  SERIES,
  Sparkline,
  StatusDot,
  Wordmark,
  formatCount,
} from '@noad/ui-components';
import { markReady, mount } from './shared/bootstrap.tsx';
import { FindingList, ScoreBadge } from './security.tsx';
import {
  ProfilePicker,
  SiteSwitches,
  effectivePolicy,
  scopeNote,
  untilText,
} from './shared/site-settings.tsx';
import { api, rpc } from './shared/rpc.ts';

const BREAKAGE_TEXT: Record<BreakageReason, string> = {
  'first-party': 'NoAd blocked requests to this site itself.',
  reloads: 'The page loaded again and again in a short time.',
  'anti-adblock': 'The page shows a message that asks you to turn off the ad blocker.',
};

/** "This site may be broken": the signs NoAd saw, and the quick fix (pause on this site). */
function MayBeBroken(props: {
  reasons: readonly BreakageReason[];
  paused: boolean;
  busy: boolean;
  onPause: () => void;
}) {
  if (props.paused) return null;
  return (
    <div className="border-amber/40 flex flex-col gap-2 rounded-md border p-2" data-testid="may-be-broken">
      <p className="text-sm">
        <span className="text-amber font-semibold">This site may be broken.</span>{' '}
        <span className="text-muted">NoAd cannot be sure. Signs:</span>
      </p>
      <ul className="text-muted list-disc pl-5 text-xs">
        {props.reasons.map((r) => (
          <li key={r}>{BREAKAGE_TEXT[r]}</li>
        ))}
      </ul>
      <div>
        <Button variant="secondary" disabled={props.busy} onClick={props.onPause} data-testid="broken-pause">
          Pause NoAd on this site
        </Button>
      </div>
    </div>
  );
}

interface ActiveTab {
  id: number | null;
  /** Hostname of an http(s) page, else null (NoAd does not filter it). */
  hostname: string | null;
}

async function activeTab(): Promise<ActiveTab> {
  const [tab] = (await api.tabs.query?.({ active: true, currentWindow: true })) ?? [];
  let hostname: string | null = null;
  try {
    const url = new URL(tab?.url ?? '');
    if (url.protocol === 'http:' || url.protocol === 'https:') hostname = url.hostname;
  } catch {
    // No URL: a browser page, or no access to this tab.
  }
  return { id: tab?.id ?? null, hostname };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function StatusLine({ state, sitePaused }: { state: ProtectionState; sitePaused: boolean }) {
  const { settings, backend } = state;
  let tone: 'lime' | 'amber' | 'crimson' | 'muted' = 'lime';
  let text = 'Protected';
  if (!settings.enabled) [tone, text] = ['muted', 'Protection is off everywhere'];
  else if (backend.error) [tone, text] = ['crimson', `Filtering failed: ${backend.error}`];
  else if (!backend.ready) [tone, text] = ['amber', 'Loading filters…'];
  else if (sitePaused) [tone, text] = ['amber', 'Paused on this site'];
  return (
    <p className="flex items-center gap-2 text-sm" data-testid="protection-status" role="status">
      <StatusDot tone={tone} />
      <span className={tone === 'crimson' ? 'text-crimson' : 'text-text'}>{text}</span>
    </p>
  );
}

function SiteRow({
  tab,
  state,
  onPause,
  onSite,
  onAssign,
  siteProfiles,
  onReset,
  busy,
  needsReload,
}: {
  onAssign: (host: string, id: string | null) => void;
  siteProfiles: SiteProfile[];
  tab: ActiveTab;
  state: ProtectionState;
  onPause: (paused: boolean, minutes?: number) => void;
  onSite: (host: string, patch: SitePolicyPatch) => void;
  onReset: (host: string) => void;
  busy: boolean;
  needsReload: boolean;
}) {
  const [now] = useState(() => Date.now());
  if (!tab.hostname) {
    return <p className="text-muted text-xs">NoAd does not filter this page.</p>;
  }
  const paused = isSitePaused(state.settings.pausedSites, tab.hostname);
  const pauseEntry = state.settings.pausedSites.find((h) => isSitePaused([h], tab.hostname!));
  const until = pauseEntry === undefined ? undefined : state.settings.pauseUntil?.[pauseEntry];
  const { policy, own } = effectivePolicy(state, tab.hostname);
  const profile = siteProfiles.find((p) => p.id === policy.profile);
  const note = scopeNote(state.siteScope);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted text-[11px] tracking-wider uppercase">This site</p>
          <p
            className="text-text truncate font-mono text-sm"
            title={tab.hostname}
            data-testid="site-hostname"
          >
            {tab.hostname}
          </p>
        </div>
        <PowerSwitch
          size="sm"
          on={!paused}
          disabled={!state.settings.enabled}
          label={paused ? `Resume NoAd on ${tab.hostname}` : `Pause NoAd on ${tab.hostname}`}
          onChange={(on) => onPause(!on)}
        />
      </div>
      {paused && until !== undefined && (
        <p className="text-amber text-xs" data-testid="pause-until">
          Paused for {untilText(until, now)} more.
        </p>
      )}
      <details className="group" data-testid="site-settings">
        <summary className="text-muted cursor-pointer text-xs tracking-wider uppercase select-none">
          Site settings{own ? ` · ${profile ? profile.name : policy.host}` : ''}
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          {own && policy.host !== tab.hostname && (
            <p className="text-muted text-xs">These settings are for {policy.host} and its subdomains.</p>
          )}
          {paused && (
            <p className="text-amber text-xs">NoAd is paused here: these settings wait until you resume.</p>
          )}
          <ProfilePicker
            policy={policy}
            profiles={siteProfiles}
            busy={busy || !state.settings.enabled}
            testId="site-profile"
            onAssign={(id) => onAssign(own ? policy.host : tab.hostname!, id)}
          />
          <SiteSwitches
            policy={profile ? { ...policy, ...profile.settings } : policy}
            disabled={busy || !state.settings.enabled || profile !== undefined}
            testPrefix="site"
            onChange={(patch) => onSite(own ? policy.host : tab.hostname!, patch)}
          />
          {profile && (
            <p className="text-muted text-xs">
              From the site profile “{profile.name}”. Change it in Dashboard → Profiles.
            </p>
          )}
          {note && <p className="text-muted text-xs">{note}</p>}
          {(own || paused) && (
            <button
              type="button"
              className="text-cyan self-start text-xs underline-offset-2 hover:underline disabled:opacity-50"
              disabled={busy}
              data-testid="site-reset"
              onClick={() => onReset(own ? policy.host : (pauseEntry ?? tab.hostname!))}
            >
              Reset {own ? policy.host : (pauseEntry ?? tab.hostname)} to defaults
            </button>
          )}
        </div>
      </details>
      {needsReload && tab.id !== null && (
        <button
          type="button"
          className="text-cyan self-start text-xs underline-offset-2 hover:underline"
          onClick={() => void api.tabs.reload?.(tab.id!).then(() => window.close())}
        >
          Reload the page to apply
        </button>
      )}
    </div>
  );
}

/**
 * The protection mode, for all sites or for this site only. A site's own
 * mode is kept with its site settings (the most specific listed site).
 */
function ModeControl({
  state,
  hostname,
  target,
  busy,
  onGlobal,
  onSite,
}: {
  state: ProtectionState;
  hostname: string | null;
  target: CapabilityReport['target'] | null;
  busy: boolean;
  onGlobal: (mode: ProtectionMode) => void;
  onSite: (host: string, mode: ProtectionMode | null) => void;
}) {
  const site = hostname === null ? null : effectivePolicy(state, hostname);
  const siteMode = site?.own ? site.policy.mode : undefined;
  const [scope, setScope] = useState<'all' | 'site'>(siteMode !== undefined ? 'site' : 'all');
  const host = site === null ? null : site.own ? site.policy.host : hostname;
  const forSite = scope === 'site' && host !== null;
  const disabled = busy || !state.settings.enabled;
  const tabClass = (on: boolean) =>
    `px-2 py-0.5 text-[11px] tracking-wider uppercase ${on ? 'bg-surface2 text-text' : 'text-muted hover:text-text'}`;
  return (
    <div className="flex flex-col gap-2" data-testid="mode-control">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted text-[11px] tracking-wider uppercase">Mode</span>
        {host !== null && (
          <div className="border-line flex border" role="group" aria-label="Apply the mode to">
            <button
              type="button"
              className={tabClass(!forSite)}
              aria-pressed={!forSite}
              data-testid="mode-scope-all"
              onClick={() => setScope('all')}
            >
              All sites
            </button>
            <button
              type="button"
              className={tabClass(forSite)}
              aria-pressed={forSite}
              data-testid="mode-scope-site"
              onClick={() => setScope('site')}
            >
              This site
            </button>
          </div>
        )}
      </div>
      <ModeSelector
        compact
        value={forSite ? (siteMode ?? state.settings.mode) : state.settings.mode}
        disabled={disabled}
        onChange={(mode: ProtectionMode) => (forSite ? onSite(host, mode) : onGlobal(mode))}
      />
      {forSite && (
        <p className="text-muted text-[11px] leading-snug" data-testid="site-mode-note">
          {siteMode === undefined ? (
            <>This site follows the mode for all sites. Choose a mode to give {host} its own.</>
          ) : (
            <>
              {host} uses its own mode.{' '}
              <button
                type="button"
                className="text-cyan underline-offset-2 hover:underline disabled:opacity-50"
                disabled={disabled}
                data-testid="site-mode-clear"
                onClick={() => onSite(host, null)}
              >
                Use the mode for all sites
              </button>
            </>
          )}
          {target === 'chromium' &&
            ' On this build the site mode changes element hiding, scriptlets and the Aggressive third-party block; network lists follow the mode for all sites.'}
        </p>
      )}
      {!forSite && siteMode !== undefined && (
        <p className="text-muted text-[11px] leading-snug">
          {host} has its own mode: {MODE_INFO[siteMode].label}.
        </p>
      )}
    </div>
  );
}

const LIST_TITLE = new Map(CATALOG.map((l) => [l.id, l.title]));
const listTitle = (id: string | null) =>
  id === null ? null : (LIST_TITLE.get(id) ?? (id.startsWith('custom-') ? 'Custom list' : id));

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m` : `${Math.round(m / 60)}h`;
}

/**
 * The latest blocks on this page, newest first: a live dot while the popup
 * follows the page, and a short flash on rows that arrive while it is open.
 */
function LiveFeed({ recent, pageTotal }: { recent: readonly RecentBlock[]; pageTotal: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [seen] = useState(() => new Set(recent.map((r) => r.at)));
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const rows = recent.slice(0, 5);
  return (
    <section
      className="flex flex-col gap-1.5"
      data-testid="live-feed"
      aria-label="Latest blocks on this page"
    >
      <div className="flex items-center justify-between">
        <span className="text-muted flex items-center gap-2 text-[11px] tracking-wider uppercase">
          <span className="relative inline-flex size-2" aria-hidden="true">
            <span className="bg-lime animate-ping-soft absolute inline-flex size-full rounded-full" />
            <span className="bg-lime relative inline-flex size-2 rounded-full" />
          </span>
          Live
        </span>
        {pageTotal > rows.length && rows.length > 0 && (
          <span className="text-muted text-[11px]">latest {rows.length}</span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted text-xs" data-testid="live-feed-empty">
          Nothing blocked on this page yet.
        </p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((r, i) => (
            <li
              key={`${r.at}-${i}`}
              className={`flex items-center gap-2 rounded-sm px-1 py-0.5 text-xs ${seen.has(r.at) ? '' : 'animate-flash'}`}
              data-testid="live-feed-row"
            >
              <span
                aria-hidden="true"
                className={`inline-block size-2 shrink-0 rounded-[2px] ${SERIES[r.category].className}`}
              />
              <span className="sr-only">{SERIES[r.category].label}:</span>
              <span className="text-text min-w-0 flex-1 truncate font-mono" title={r.domain ?? undefined}>
                {r.domain ?? SERIES[r.category].label}
              </span>
              {r.list !== null && (
                <span className="text-muted max-w-[40%] truncate" title={listTitle(r.list) ?? undefined}>
                  {listTitle(r.list)}
                </span>
              )}
              <span className="text-muted w-7 shrink-0 text-right font-mono tabular-nums">
                {ago(r.at, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stats({ stats }: { stats: StatsSummary }) {
  const page = stats.page ?? zeroCounts();
  const pageTotal = sumCounts(page);
  const sum = sumCounts;
  return (
    <div className="flex flex-col gap-3" data-testid="popup-stats">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-muted text-[11px] tracking-wider uppercase">Blocked on this page</p>
          <p className="font-display text-text text-3xl leading-none font-bold">
            <CountUp value={pageTotal} testId="page-blocked" />
          </p>
        </div>
        <ul className="flex flex-col gap-0.5 text-xs">
          {BLOCK_CATEGORIES.map((c) => (
            <li key={c} className="flex items-center justify-end gap-1.5">
              <span className="text-muted">{SERIES[c].label}</span>
              <span className="text-text min-w-6 text-right font-mono" data-testid={`page-${c}`}>
                {formatCount(page[c])}
              </span>
              <span
                aria-hidden="true"
                className={`inline-block size-2 rounded-[2px] ${SERIES[c].className}`}
              />
            </li>
          ))}
        </ul>
      </div>
      <div className="border-line grid grid-cols-2 gap-3 border-t pt-3">
        <div>
          <p className="text-muted text-[11px] tracking-wider uppercase">Today</p>
          <p className="text-text font-mono text-lg">
            <CountUp value={sum(stats.today)} testId="today-blocked" />
          </p>
        </div>
        <div>
          <p className="text-muted text-[11px] tracking-wider uppercase">Total</p>
          <p className="text-text font-mono text-lg">
            <CountUp
              value={sum(stats.total)}
              title={`Since ${new Date(stats.since).toLocaleDateString()}`}
              testId="total-blocked"
            />
          </p>
        </div>
      </div>
      {stats.page !== null && <LiveFeed recent={stats.recent} pageTotal={pageTotal} />}
      <Sparkline points={stats.last7} />
      <div className="border-line flex flex-col gap-0.5 border-t pt-3">
        <span className="text-muted text-[11px] tracking-wider uppercase">Top blocked domain · 7 days</span>
        <span className="flex justify-between gap-3 font-mono text-sm" data-testid="top-domain">
          <span className="text-text truncate">{stats.topDomain?.domain ?? 'none yet'}</span>
          {stats.topDomain && <span className="text-muted">{formatCount(stats.topDomain.count)}</span>}
        </span>
      </div>
    </div>
  );
}

function Popup() {
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [state, setState] = useState<ProtectionState | null>(null);
  // First meaningful render: the tab and protection state are on screen.
  const ready = state !== null && tab !== null;
  useEffect(() => {
    if (ready) markReady();
  }, [ready]);
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [caps, setCaps] = useState<CapabilityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [profiles, setProfiles] = useState<ProfilesView | null>(null);

  useEffect(() => {
    void activeTab().then(setTab, () => setTab({ id: null, hostname: null }));
    rpc.call('protection.get').then(setState, (e: unknown) => setError(errorText(e)));
    rpc.call('profiles.get').then(setProfiles, () => undefined);
    rpc.call('capabilities.get').then(setCaps, () => undefined);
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

  // The page's paywall mark and breakage signs (the content script reports 2 s after load).
  const [page, setPage] = useState<PageInfo | null>(null);
  useEffect(() => {
    if (tab?.id === null || tab?.id === undefined) return;
    const id = tab.id;
    const load = () => rpc.call('page.info', { tabId: id }).then(setPage, () => undefined);
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [tab]);
  const paywall = page?.paywall ?? false;

  // Site security: the content script reports 2 s after load, so follow it while the popup is open.
  const [security, setSecurity] = useState<SiteSecurity | null>(null);
  useEffect(() => {
    if (tab?.id === null || tab?.id === undefined) return;
    const id = tab.id;
    const load = () => rpc.call('security.site', { tabId: id }).then(setSecurity, () => undefined);
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [tab]);

  // Page counters move while the popup is open.
  useEffect(() => {
    if (!tab) return;
    const load = () =>
      rpc.call('stats.summary', tab.id === null ? {} : { tabId: tab.id }).then(setStats, () => undefined);
    void load();
    const timer = setInterval(() => void load(), 1000);
    return () => clearInterval(timer);
  }, [tab]);

  const mutate = useCallback(async (run: () => Promise<unknown>, reload: boolean) => {
    setBusy(true);
    try {
      const result = await run();
      setState(await rpc.call('protection.get'));
      if (result !== null && typeof result === 'object' && 'site' in result)
        setProfiles(result as ProfilesView);
      setError(null);
      if (reload) setNeedsReload(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);

  // Only NoAd Full depends on blocking webRequest; Standard filters with DNR.
  const blockingUnsupported =
    caps?.target === 'chromium-full'
      ? caps.entries.find((e) => e.id === 'webRequest.blocking' && e.level === 'unsupported')
      : undefined;
  const noHostAccess = caps !== null && caps.target === 'firefox' && !caps.hostAccess.allSites;

  return (
    <main className="bg-bg flex w-[360px] flex-col gap-3 p-4">
      <header className="flex items-center justify-between gap-3">
        <Wordmark subtitle={caps ? `v${caps.extensionVersion}` : undefined} />
        {state && (
          <PowerSwitch
            on={state.settings.enabled}
            disabled={busy}
            label={state.settings.enabled ? 'Turn NoAd off everywhere' : 'Turn NoAd on'}
            onChange={(enabled) => void mutate(() => rpc.call('protection.update', { enabled }), true)}
          />
        )}
      </header>

      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      {blockingUnsupported && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm">{blockingUnsupported.detail}</p>
        </Panel>
      )}
      {noHostAccess && (
        <Panel accent="amber">
          <p className="text-sm">
            <span className="text-amber font-semibold">Site access not granted.</span>{' '}
            <span className="text-muted">Firefox shows NoAd no requests until you allow it.</span>
          </p>
        </Panel>
      )}

      {!state && !error && <p className="text-muted text-sm">Loading…</p>}
      {state && tab && (
        <Panel accent={state.settings.enabled ? 'volt' : 'line'}>
          <div className="flex flex-col gap-4">
            <StatusLine
              state={state}
              sitePaused={tab.hostname !== null && isSitePaused(state.settings.pausedSites, tab.hostname)}
            />
            {paywall && (
              <p className="text-muted text-xs" data-testid="popup-paywall">
                The site marks this page as for subscribers only. NoAd blocks ads and trackers, but it does
                not bypass paywalls.
              </p>
            )}
            {page && page.breakage.length > 0 && tab.hostname !== null && state.settings.enabled && (
              <MayBeBroken
                reasons={page.breakage}
                paused={isSitePaused(state.settings.pausedSites, tab.hostname)}
                busy={busy}
                onPause={() =>
                  void mutate(
                    () => rpc.call('protection.pauseSite', { hostname: tab.hostname!, paused: true }),
                    true,
                  )
                }
              />
            )}
            <SiteRow
              tab={tab}
              state={state}
              needsReload={needsReload}
              busy={busy}
              onPause={(paused, minutes) =>
                tab.hostname &&
                void mutate(
                  () =>
                    rpc.call('protection.pauseSite', {
                      hostname: tab.hostname!,
                      paused,
                      ...(minutes === undefined ? {} : { minutes }),
                    }),
                  true,
                )
              }
              onSite={(host, patch) => void mutate(() => rpc.call('sites.set', { host, patch }), true)}
              siteProfiles={profiles?.site ?? []}
              onAssign={(host, id) => void mutate(() => rpc.call('profiles.assign', { host, id }), true)}
              onReset={(host) => void mutate(() => rpc.call('sites.reset', { host }), true)}
            />
            {profiles?.active && (
              <p className="text-muted -mb-2 text-xs" data-testid="popup-profile">
                Protection profile:{' '}
                <span className="text-text">
                  {profiles.protection.find((p) => p.id === profiles.active)?.name}
                </span>
                {profiles.modified && <span className="text-amber"> (changed)</span>}
              </p>
            )}
            <ModeControl
              state={state}
              hostname={tab.hostname}
              target={caps?.target ?? null}
              busy={busy}
              onGlobal={(mode) => void mutate(() => rpc.call('protection.update', { mode }), true)}
              onSite={(host, mode) =>
                void mutate(() => rpc.call('sites.set', { host, patch: { mode } }), true)
              }
            />
          </div>
        </Panel>
      )}

      {state && tab?.hostname && tab.id !== null && (
        <QuickChips
          state={state}
          hostname={tab.hostname}
          tabId={tab.id}
          busy={busy}
          onPause={() =>
            void mutate(
              () => rpc.call('protection.pauseSite', { hostname: tab.hostname!, paused: true, minutes: 60 }),
              true,
            )
          }
          onSite={(host, patch) => void mutate(() => rpc.call('sites.set', { host, patch }), true)}
          onError={(e) => setError(errorText(e))}
        />
      )}

      {stats && (
        <Panel>
          <Stats stats={stats} />
        </Panel>
      )}

      {security && tab?.id !== null && tab?.id !== undefined && (
        <SecurityCard site={security} tabId={tab.id} />
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => void openExtensionPage(api, 'dashboard.html').then(() => window.close())}>
          Dashboard
        </Button>
        <Button
          variant="secondary"
          onClick={() => void openExtensionPage(api, 'onboarding.html').then(() => window.close())}
        >
          Setup
        </Button>
      </div>
    </main>
  );
}

/** One-tap actions for this site: pause for an hour, block its scripts, Reader view, hide an element. */
function QuickChips({
  state,
  hostname,
  tabId,
  busy,
  onPause,
  onSite,
  onError,
}: {
  state: ProtectionState;
  hostname: string;
  tabId: number;
  busy: boolean;
  onPause: () => void;
  onSite: (host: string, patch: SitePolicyPatch) => void;
  onError: (e: unknown) => void;
}) {
  const paused = isSitePaused(state.settings.pausedSites, hostname);
  const { policy, own } = effectivePolicy(state, hostname);
  const off = busy || !state.settings.enabled;
  const chip = (on = false) =>
    `lift chamfer-sm border px-2.5 py-1.5 text-center text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
      on ? 'bg-volt text-on-volt border-volt' : 'bg-surface2 border-line text-text hover:border-volt'
    }`;
  return (
    <nav
      aria-label="Quick actions for this site"
      className="grid grid-cols-2 gap-1.5"
      data-testid="quick-chips"
    >
      {!paused && (
        <button
          type="button"
          className={chip()}
          disabled={off}
          data-testid="pause-hour"
          title={`Pause NoAd on ${hostname} for 1 hour`}
          onClick={onPause}
        >
          Pause 1 h
        </button>
      )}
      <button
        type="button"
        className={chip(policy.scripts)}
        aria-pressed={policy.scripts}
        disabled={off || policy.profile !== undefined}
        data-testid="chip-scripts"
        title={
          policy.profile !== undefined
            ? 'A site profile sets this site: change it in Site settings'
            : `Block every script on ${own ? policy.host : hostname}`
        }
        onClick={() => onSite(own ? policy.host : hostname, { scripts: !policy.scripts })}
      >
        {policy.scripts ? 'Scripts blocked' : 'Block scripts'}
      </button>
      <button
        type="button"
        className={chip()}
        disabled={busy}
        data-testid="reader-toggle"
        title="Show this article without clutter (Alt+Shift+M)"
        onClick={() =>
          void rpc.call('reader.toggle', { tabId }).then(
            () => window.close(), // a page that is not an article shows its own message
            onError,
          )
        }
      >
        Reader view
      </button>
      <button
        type="button"
        className={chip()}
        disabled={busy}
        data-testid="start-picker"
        title="Click an element on this page to hide it from now on"
        onClick={() => void rpc.call('picker.start', { tabId }).then(() => window.close(), onError)}
      >
        Hide an element
      </button>
    </nav>
  );
}

/** Score and the warnings that count (medium and high); details open in the dashboard. */
function SecurityCard({ site, tabId }: { site: SiteSecurity; tabId: number }) {
  const warnings = site.findings.filter((f) => f.confidence !== 'low');
  return (
    <Panel
      accent={
        warnings.some((f) => f.confidence === 'high') ? 'crimson' : warnings.length > 0 ? 'amber' : 'line'
      }
    >
      <div className="flex flex-col gap-2" data-testid="popup-security">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted text-xs tracking-wide uppercase">Privacy &amp; security</p>
          <ScoreBadge score={site.score} />
        </div>
        {warnings.length > 0 && <FindingList findings={warnings.slice(0, 3)} testId="popup-findings" />}
        <button
          type="button"
          className="text-cyan self-start text-xs underline"
          data-testid="popup-security-details"
          onClick={() =>
            void openExtensionPage(api, `dashboard.html?tab=${tabId}#security`).then(() => window.close())
          }
        >
          Security details and score breakdown
        </button>
      </div>
    </Panel>
  );
}

void mount(<Popup />);
