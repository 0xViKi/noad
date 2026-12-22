import { useCallback, useEffect, useState, type ReactNode } from 'react';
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
import { BLOCK_CATEGORIES, recorderName, sumCounts, zeroCounts } from '@noad/shared-types';
import type { LoadedDomain } from '@noad/shared-types';
import { isSitePaused, openExtensionPage } from '@noad/browser-adapters';
import { listTitle } from './shared/reason.tsx';
import {
  Button,
  CategoryRing,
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
import { FindingList, ScoreBadge, gradeClass } from './security.tsx';
import { HideTab } from './popup-hide.tsx';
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
/** The page loads a session-recording service (P8): say so, per the user's setting. */
function RecordersNote({ ids }: { ids: string[] }) {
  const [mode, setMode] = useState<'off' | 'warn' | 'block' | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    rpc.call('privacy.get').then(
      (v) => setMode(v.guards.sessionRecorders),
      () => setMode(null),
    );
  }, []);
  if (mode === null || mode === 'off') return null;
  const names = ids.map(recorderName).join(', ');
  return (
    <div className="flex flex-col gap-1 text-xs" data-testid="popup-recorders">
      {mode === 'block' ? (
        <p className="text-muted">
          This site tries to record your visit with <span className="text-text">{names}</span>. NoAd blocks
          it.
        </p>
      ) : (
        <>
          <p className="text-amber">
            This site records your visit with <span className="text-text">{names}</span>: your clicks,
            scrolling and maybe what you type.
          </p>
          <div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                rpc
                  .call('privacy.update', { sessionRecorders: 'block' })
                  .then((v) => setMode(v.guards.sessionRecorders))
                  .catch(() => undefined)
                  .finally(() => setBusy(false));
              }}
            >
              Block session recorders
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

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

/** The site's pause timer, its settings (profile and switches) and the reload hint. */
function SiteDetails({
  tab,
  state,
  onSite,
  onAssign,
  siteProfiles,
  onReset,
  busy,
}: {
  onAssign: (host: string, id: string | null) => void;
  siteProfiles: SiteProfile[];
  tab: ActiveTab & { hostname: string };
  state: ProtectionState;
  onSite: (host: string, patch: SitePolicyPatch) => void;
  onReset: (host: string) => void;
  busy: boolean;
}) {
  const [now] = useState(() => Date.now());
  const paused = isSitePaused(state.settings.pausedSites, tab.hostname);
  const pauseEntry = state.settings.pausedSites.find((h) => isSitePaused([h], tab.hostname));
  const until = pauseEntry === undefined ? undefined : state.settings.pauseUntil?.[pauseEntry];
  const { policy, own } = effectivePolicy(state, tab.hostname);
  const profile = siteProfiles.find((p) => p.id === policy.profile);
  const note = scopeNote(state.siteScope);
  return (
    <>
      {paused && until !== undefined && (
        <p className="text-amber text-xs" data-testid="pause-until">
          Paused for {untilText(until, now)} more.
        </p>
      )}
      <details className="group border-line border-t pt-2" data-testid="site-settings">
        <summary className="text-muted hover:text-text cursor-pointer text-[11px] tracking-wider uppercase select-none">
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
            onAssign={(id) => onAssign(own ? policy.host : tab.hostname, id)}
          />
          <SiteSwitches
            policy={profile ? { ...policy, ...profile.settings } : policy}
            disabled={busy || !state.settings.enabled || profile !== undefined}
            testPrefix="site"
            onChange={(patch) => onSite(own ? policy.host : tab.hostname, patch)}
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
              onClick={() => onReset(own ? policy.host : (pauseEntry ?? tab.hostname))}
            >
              Reset {own ? policy.host : (pauseEntry ?? tab.hostname)} to defaults
            </button>
          )}
        </div>
      </details>
    </>
  );
}

const MODE_ORDER: readonly ProtectionMode[] = ['light', 'medium', 'strong', 'aggressive'];

/**
 * "Site broken?": the fixes in the order to try them: a lower mode for this
 * site, a pause, then the Logger to find the request.
 */
function ReportBroken({
  state,
  hostname,
  tabId,
  busy,
  onPause,
  onSiteMode,
}: {
  state: ProtectionState;
  hostname: string;
  tabId: number;
  busy: boolean;
  onPause: () => void;
  onSiteMode: (host: string, mode: ProtectionMode) => void;
}) {
  const { policy, own } = effectivePolicy(state, hostname);
  const current = (own ? policy.mode : undefined) ?? state.settings.mode;
  const lower = MODE_ORDER[MODE_ORDER.indexOf(current) - 1];
  const paused = isSitePaused(state.settings.pausedSites, hostname);
  const off = busy || !state.settings.enabled;
  const action =
    'lift chamfer-sm bg-surface2 border-line hover:border-volt text-text border px-2.5 py-1.5 text-left text-xs disabled:opacity-50';
  return (
    <details className="border-line border-t pt-2" data-testid="report-broken">
      <summary className="text-muted hover:text-text cursor-pointer text-[11px] tracking-wider uppercase select-none">
        Site broken?
      </summary>
      <div className="mt-2 flex flex-col gap-1.5">
        {lower !== undefined && (
          <button
            type="button"
            className={action}
            disabled={off}
            data-testid="report-lower"
            onClick={() => onSiteMode(own ? policy.host : hostname, lower)}
          >
            Use <span className="font-semibold">{MODE_INFO[lower].label}</span> on this site{' '}
            <span className="text-muted">(now {MODE_INFO[current].label})</span>
          </button>
        )}
        {!paused && (
          <button
            type="button"
            className={action}
            disabled={off}
            data-testid="report-pause"
            onClick={onPause}
          >
            Pause NoAd on this site
          </button>
        )}
        <button
          type="button"
          className={action}
          data-testid="report-logger"
          onClick={() =>
            void openExtensionPage(api, `dashboard.html?tab=${tabId}#logger`).then(() => window.close())
          }
        >
          Find the request in the Logger
        </button>
      </div>
    </details>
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
/**
 * A state setter for polled values: an answer equal to the current one keeps
 * the current object, so React skips the re-render (the popup polls every 1 to 2 s).
 */
function keepIfSame<T>(set: (update: (prev: T | null) => T | null) => void): (next: T | null) => void {
  return (next) =>
    set((prev) => (prev !== null && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
}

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

/**
 * Domains blocked on this page, most blocked first. "Allow" adds an exception
 * for this site to My filters (`@@||domain^$domain=site`); "Undo" removes it.
 */
function BlockedDomains({
  stats,
  hostname,
  onChanged,
}: {
  stats: StatsSummary;
  hostname: string | null;
  onChanged: () => void;
}) {
  const [all, setAll] = useState(false);
  const [allowed, setAllowed] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = all ? stats.pageDomains : stats.pageDomains.slice(0, 5);
  const toggle = (domain: string) => {
    if (hostname === null) return;
    const existing = allowed.get(domain);
    const filter = existing ?? `@@||${domain}^$domain=${hostname}`;
    setBusy(domain);
    setError(null);
    rpc
      .call(existing ? 'myFilters.remove' : 'myFilters.add', { filter })
      .then(
        () => {
          const next = new Map(allowed);
          if (existing) next.delete(domain);
          else next.set(domain, filter);
          setAllowed(next);
          onChanged();
        },
        (e: unknown) => setError(errorText(e)),
      )
      .finally(() => setBusy(null));
  };
  return (
    <section
      className="flex flex-col gap-1.5"
      aria-label="Blocked on this page"
      data-testid="blocked-domains"
    >
      {stats.pageDomains.length === 0 ? (
        <p className="text-muted text-xs">
          {stats.pageUnlisted > 0
            ? 'The browser did not report the blocked addresses on this page.'
            : 'Nothing blocked on this page yet.'}
        </p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((d) => {
            const isAllowed = allowed.has(d.domain);
            return (
              <li
                key={d.domain}
                className="hover:bg-surface2 flex items-center gap-2 rounded-sm px-1 py-0.5 text-xs"
                data-testid="blocked-domain"
              >
                <span
                  aria-hidden="true"
                  className={`inline-block size-2 shrink-0 rounded-[2px] ${SERIES[d.category].className}`}
                />
                <span
                  className={`min-w-0 flex-1 truncate font-mono ${isAllowed ? 'text-muted line-through' : 'text-text'}`}
                  title={d.domain}
                >
                  {d.domain}
                </span>
                <span className="text-muted font-mono tabular-nums">{formatCount(d.count)}</span>
                {hostname !== null && (
                  <button
                    type="button"
                    className={`w-14 shrink-0 border px-1.5 py-0.5 text-[11px] disabled:opacity-50 ${
                      isAllowed ? 'border-amber text-amber' : 'border-line text-cyan hover:border-cyan'
                    }`}
                    disabled={busy !== null}
                    aria-label={`${isAllowed ? 'Undo allowing' : 'Allow'} ${d.domain} on ${hostname}`}
                    data-testid="domain-allow"
                    onClick={() => toggle(d.domain)}
                  >
                    {isAllowed ? 'Undo' : 'Allow'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {stats.pageDomains.length > 5 && (
        <button
          type="button"
          className="text-cyan self-start text-xs underline-offset-2 hover:underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? 'Show fewer' : `Show all ${stats.pageDomains.length}`}
        </button>
      )}
      {stats.pageUnlisted > 0 && stats.pageDomains.length > 0 && (
        <p className="text-muted text-[11px]">
          And {formatCount(stats.pageUnlisted)} more without a reported address.
        </p>
      )}
      {allowed.size > 0 && (
        <p className="text-muted text-[11px]" data-testid="domain-allow-note">
          Saved to My filters as an exception for {hostname}. Reload the page to apply.
        </p>
      )}
      {error && (
        <p className="text-crimson text-xs" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * Other sites this page loaded from (Resource Timing in the page), with Block:
 * a rule for that domain on this site only, saved to My filters; Undo removes it.
 */
function LoadedDomains({
  tabId,
  hostname,
  blocked,
  onChanged,
}: {
  tabId: number;
  hostname: string;
  /** Domains already listed as blocked on this page. */
  blocked: readonly string[];
  onChanged: () => void;
}) {
  const [view, setView] = useState<{ available: boolean; domains: LoadedDomain[] } | null>(null);
  const [all, setAll] = useState(false);
  const [added, setAdded] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blockedKey = blocked.join(' ');
  useEffect(() => {
    rpc.call('page.loaded', { tabId }).then(setView, () => setView({ available: false, domains: [] }));
  }, [tabId, blockedKey]);
  const shown = (view?.domains ?? []).filter((d) => added.has(d.domain) || !blocked.includes(d.domain));
  const rows = all ? shown : shown.slice(0, 5);
  const toggle = (domain: string) => {
    const existing = added.get(domain);
    const filter = existing ?? `||${domain}^$domain=${hostname}`;
    setBusy(true);
    setError(null);
    rpc
      .call(existing ? 'myFilters.remove' : 'myFilters.add', { filter })
      .then(
        () => {
          const next = new Map(added);
          if (existing) next.delete(domain);
          else next.set(domain, filter);
          setAdded(next);
          onChanged();
        },
        (e: unknown) => setError(errorText(e)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <section className="flex flex-col gap-1.5" aria-label="Loaded on this page" data-testid="loaded-domains">
      {view === null ? (
        <p className="text-muted text-xs">Reading the page…</p>
      ) : !view.available ? (
        <p className="text-muted text-xs">NoAd cannot read this page (no access to it).</p>
      ) : shown.length === 0 ? (
        <p className="text-muted text-xs">This page loaded nothing else from other sites.</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((d) => {
            const isBlocked = added.has(d.domain);
            return (
              <li
                key={d.domain}
                className="hover:bg-surface2 flex items-center gap-2 rounded-sm px-1 py-0.5 text-xs"
                data-testid="loaded-domain"
              >
                <span className="min-w-0 flex-1 truncate font-mono" title={d.domain}>
                  {d.domain}
                </span>
                <span className="text-muted font-mono tabular-nums">{formatCount(d.count)}</span>
                <button
                  type="button"
                  className={`w-14 shrink-0 border px-1.5 py-0.5 text-[11px] disabled:opacity-50 ${
                    isBlocked ? 'border-amber text-amber' : 'border-line text-crimson hover:border-crimson'
                  }`}
                  disabled={busy}
                  aria-label={`${isBlocked ? 'Undo blocking' : 'Block'} ${d.domain} on ${hostname}`}
                  data-testid="domain-block"
                  onClick={() => toggle(d.domain)}
                >
                  {isBlocked ? 'Undo' : 'Block'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > 5 && (
        <button
          type="button"
          className="text-cyan self-start text-xs underline-offset-2 hover:underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? 'Show fewer' : `Show all ${shown.length}`}
        </button>
      )}
      {added.size > 0 && (
        <p className="text-muted text-[11px]" data-testid="domain-block-note">
          Saved to My filters, blocked on {hostname} only. Reload the page to apply.
        </p>
      )}
      {error && (
        <p className="text-crimson text-xs" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** "Blocked" and "Loaded" domains of this page, one at a time (the popup is 600 px tall at most). */
function DomainLists({
  stats,
  hostname,
  tabId,
  onChanged,
}: {
  stats: StatsSummary;
  hostname: string | null;
  tabId: number | null;
  onChanged: () => void;
}) {
  const [view, setView] = useState<'blocked' | 'loaded'>('blocked');
  const canLoad = hostname !== null && tabId !== null;
  const tab = (v: 'blocked' | 'loaded', label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={view === v}
      data-testid={`domains-view-${v}`}
      className={`px-2 py-0.5 text-[11px] tracking-wider uppercase ${
        view === v ? 'bg-surface2 text-text' : 'text-muted hover:text-text'
      }`}
      onClick={() => setView(v)}
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="border-line flex self-start border" role="radiogroup" aria-label="Domains on this page">
        {tab('blocked', `Blocked · ${stats.pageDomains.length}`)}
        {canLoad && tab('loaded', 'Loaded from others')}
      </div>
      {view === 'blocked' || !canLoad ? (
        <BlockedDomains stats={stats} hostname={hostname} onChanged={onChanged} />
      ) : (
        <LoadedDomains
          tabId={tabId}
          hostname={hostname}
          blocked={stats.pageDomains.map((d) => d.domain)}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}

/** Today, total, the last 7 days and the top domain. */
function Totals({ stats }: { stats: StatsSummary }) {
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-2">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-muted text-[11px] tracking-wider uppercase">Today</p>
          <p className="text-text font-mono text-base">
            <CountUp value={sumCounts(stats.today)} testId="today-blocked" />
          </p>
        </div>
        <div>
          <p className="text-muted text-[11px] tracking-wider uppercase">Total</p>
          <p className="text-text font-mono text-base">
            <CountUp
              value={sumCounts(stats.total)}
              title={`Since ${new Date(stats.since).toLocaleDateString()}`}
              testId="total-blocked"
            />
          </p>
        </div>
      </div>
      <Sparkline points={stats.last7} />
      <p className="flex justify-between gap-3 text-xs" data-testid="top-domain">
        <span className="text-muted shrink-0">Top · 7 days</span>
        <span className="text-text truncate font-mono">{stats.topDomain?.domain ?? 'none yet'}</span>
        {stats.topDomain && (
          <span className="text-muted font-mono">{formatCount(stats.topDomain.count)}</span>
        )}
      </p>
    </div>
  );
}

/** The count for this page as a ring by category, the status, the site and its switch. */
function Hero({
  state,
  tab,
  stats,
  busy,
  onPause,
}: {
  state: ProtectionState;
  tab: ActiveTab;
  stats: StatsSummary | null;
  busy: boolean;
  onPause: (paused: boolean) => void;
}) {
  const page = stats?.page ?? zeroCounts();
  const total = sumCounts(page);
  const paused = tab.hostname !== null && isSitePaused(state.settings.pausedSites, tab.hostname);
  const site = tab.hostname === null ? null : effectivePolicy(state, tab.hostname);
  const siteMode = site?.own ? site.policy.mode : undefined;
  return (
    <section className="flex flex-col gap-2" aria-label="This page">
      <div className="flex items-center gap-3">
        <CategoryRing counts={page} label="Blocked on this page" size={88}>
          <CountUp
            value={total}
            testId="page-blocked"
            className="font-display text-text text-2xl font-bold leading-none"
          />
          <span className="text-muted mt-0.5 text-[9px] tracking-[0.2em] uppercase">blocked</span>
        </CategoryRing>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <StatusLine state={state} sitePaused={paused} />
          {tab.hostname === null ? (
            <p className="text-muted text-xs">NoAd does not filter this page.</p>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <p
                className="text-text min-w-0 truncate font-mono text-sm"
                title={tab.hostname}
                data-testid="site-hostname"
              >
                {tab.hostname}
              </p>
              <PowerSwitch
                size="sm"
                on={!paused}
                disabled={busy || !state.settings.enabled}
                label={paused ? `Resume NoAd on ${tab.hostname}` : `Pause NoAd on ${tab.hostname}`}
                onChange={(on) => onPause(!on)}
              />
            </div>
          )}
          {state.settings.enabled && (
            <p className="text-muted text-xs" data-testid="hero-mode">
              Mode{' '}
              <span className="text-text font-semibold">
                {MODE_INFO[siteMode ?? state.settings.mode].label}
              </span>
              {siteMode !== undefined && ' · this site'}
            </p>
          )}
        </div>
      </div>
      <ul className="flex justify-between text-[11px]" aria-label="Blocked on this page by kind">
        {BLOCK_CATEGORIES.map((c) => (
          <li key={c} className="flex items-center gap-1">
            <span aria-hidden="true" className={`inline-block size-2 rounded-[2px] ${SERIES[c].className}`} />
            <span className="text-muted">{SERIES[c].label}</span>
            <span className="text-text font-mono tabular-nums" data-testid={`page-${c}`}>
              {formatCount(page[c])}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type PopupTab = 'site' | 'hide' | 'stats' | 'security';
const TAB_KEY = 'noad.popupTab';
const TAB_LABEL: Record<PopupTab, string> = {
  site: 'Site',
  hide: 'Hide',
  stats: 'Stats',
  security: 'Security',
};
const TAB_ORDER: PopupTab[] = ['site', 'hide', 'stats', 'security'];

function storedTab(): PopupTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return TAB_ORDER.includes(v as PopupTab) ? (v as PopupTab) : 'site';
  } catch {
    return 'site';
  }
}

/** Tab strip (arrow keys move between tabs, as the ARIA pattern asks). */
function Tabs({
  current,
  onChange,
  badge,
}: {
  current: PopupTab;
  onChange: (t: PopupTab) => void;
  badge: Partial<Record<PopupTab, ReactNode>>;
}) {
  const order = TAB_ORDER;
  const n = order.length;
  return (
    <div
      role="tablist"
      aria-label="Popup sections"
      className="border-line grid grid-cols-4 border-b"
      onKeyDown={(e) => {
        const i = order.indexOf(current);
        const next =
          e.key === 'ArrowRight' ? order[(i + 1) % n] : e.key === 'ArrowLeft' ? order[(i + n - 1) % n] : null;
        if (!next) return;
        e.preventDefault();
        onChange(next);
        document.getElementById(`popup-tab-${next}`)?.focus();
      }}
    >
      {order.map((t) => (
        <button
          key={t}
          id={`popup-tab-${t}`}
          type="button"
          role="tab"
          aria-selected={current === t}
          aria-controls={`popup-panel-${t}`}
          tabIndex={current === t ? 0 : -1}
          data-testid={`popup-tab-${t}`}
          onClick={() => onChange(t)}
          className={`-mb-px flex items-center justify-center gap-1.5 border-b-2 py-2 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors ${
            current === t ? 'border-volt text-text' : 'text-muted hover:text-text border-transparent'
          }`}
        >
          {TAB_LABEL[t]}
          {badge[t]}
        </button>
      ))}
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
  const onHideError = useCallback((e: unknown) => setError(errorText(e)), []);
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [profiles, setProfiles] = useState<ProfilesView | null>(null);
  const [section, setSectionState] = useState<PopupTab>(storedTab);
  const setSection = (t: PopupTab) => {
    setSectionState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // Storage unavailable: the choice lasts while the popup is open.
    }
  };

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
    const load = () => rpc.call('page.info', { tabId: id }).then(keepIfSame(setPage), () => undefined);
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
    const load = () =>
      rpc.call('security.site', { tabId: id }).then(keepIfSame(setSecurity), () => undefined);
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [tab]);

  // Page counters move while the popup is open.
  useEffect(() => {
    if (!tab) return;
    const load = () =>
      rpc
        .call('stats.summary', tab.id === null ? {} : { tabId: tab.id })
        .then(keepIfSame(setStats), () => undefined);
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
  const host = tab?.hostname ?? null;
  const tabId = tab?.id ?? null;
  const pauseSite = (paused: boolean, minutes?: number) =>
    host &&
    void mutate(
      () =>
        rpc.call('protection.pauseSite', {
          hostname: host,
          paused,
          ...(minutes === undefined ? {} : { minutes }),
        }),
      true,
    );
  const warnings = security?.findings.filter((f) => f.confidence !== 'low') ?? [];

  return (
    <main className="bg-bg flex max-h-[600px] w-[380px] flex-col">
      <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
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

      <div className="flex flex-col gap-2 px-4">
        {error && (
          <p className="text-crimson border-crimson/50 border px-2 py-1 text-xs" role="alert">
            {error}
          </p>
        )}
        {blockingUnsupported && (
          <p className="text-crimson border-crimson/50 border px-2 py-1 text-xs">
            {blockingUnsupported.detail}
          </p>
        )}
        {noHostAccess && (
          <p className="border-amber/50 border px-2 py-1 text-xs">
            <span className="text-amber font-semibold">Site access not granted.</span>{' '}
            <span className="text-muted">Firefox shows NoAd no requests until you allow it.</span>
          </p>
        )}
        {!state && !error && <p className="text-muted text-sm">Loading…</p>}
        {state && tab && (
          <Panel accent={state.settings.enabled ? 'volt' : 'line'} className="animate-rise">
            <Hero state={state} tab={tab} stats={stats} busy={busy} onPause={(p) => pauseSite(p)} />
          </Panel>
        )}
      </div>

      {state && tab && (
        <>
          <div className="mt-2 px-4">
            <Tabs
              current={section}
              onChange={setSection}
              badge={{
                stats:
                  stats && stats.pageDomains.length > 0 ? (
                    <span className="text-muted font-mono text-[10px] tracking-normal">
                      {stats.pageDomains.length}
                    </span>
                  ) : undefined,
                security: security ? (
                  <span
                    className={`font-display text-xs tracking-normal ${gradeClass(security.score.grade)}`}
                  >
                    {security.score.grade}
                  </span>
                ) : undefined,
              }}
            />
          </div>
          <div
            id={`popup-panel-${section}`}
            role="tabpanel"
            aria-labelledby={`popup-tab-${section}`}
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3"
          >
            {section === 'site' && (
              <>
                {paywall && (
                  <p className="text-muted text-xs" data-testid="popup-paywall">
                    The site marks this page as for subscribers only. NoAd blocks ads and trackers, but it
                    does not bypass paywalls.
                  </p>
                )}
                {page && page.recorders.length > 0 && state.settings.enabled && (
                  <RecordersNote ids={page.recorders} />
                )}
                {page && page.breakage.length > 0 && host !== null && state.settings.enabled && (
                  <MayBeBroken
                    reasons={page.breakage}
                    paused={isSitePaused(state.settings.pausedSites, host)}
                    busy={busy}
                    onPause={() => pauseSite(true)}
                  />
                )}
                {profiles?.active && (
                  <p className="text-muted text-xs" data-testid="popup-profile">
                    Protection profile:{' '}
                    <span className="text-text">
                      {profiles.protection.find((p) => p.id === profiles.active)?.name}
                    </span>
                    {profiles.modified && <span className="text-amber"> (changed)</span>}
                  </p>
                )}
                <ModeControl
                  state={state}
                  hostname={host}
                  target={caps?.target ?? null}
                  busy={busy}
                  onGlobal={(mode) => void mutate(() => rpc.call('protection.update', { mode }), true)}
                  onSite={(h, mode) =>
                    void mutate(() => rpc.call('sites.set', { host: h, patch: { mode } }), true)
                  }
                />
                {host !== null && tabId !== null && (
                  <>
                    <QuickChips
                      state={state}
                      hostname={host}
                      tabId={tabId}
                      busy={busy}
                      onPause={() => pauseSite(true, 60)}
                      onSite={(h, patch) =>
                        void mutate(() => rpc.call('sites.set', { host: h, patch }), true)
                      }
                      onError={(e) => setError(errorText(e))}
                    />
                    <SiteDetails
                      tab={{ ...tab, hostname: host }}
                      state={state}
                      busy={busy}
                      onSite={(h, patch) =>
                        void mutate(() => rpc.call('sites.set', { host: h, patch }), true)
                      }
                      siteProfiles={profiles?.site ?? []}
                      onAssign={(h, id) =>
                        void mutate(() => rpc.call('profiles.assign', { host: h, id }), true)
                      }
                      onReset={(h) => void mutate(() => rpc.call('sites.reset', { host: h }), true)}
                    />
                    <ReportBroken
                      state={state}
                      hostname={host}
                      tabId={tabId}
                      busy={busy}
                      onPause={() => pauseSite(true)}
                      onSiteMode={(h, mode) =>
                        void mutate(() => rpc.call('sites.set', { host: h, patch: { mode } }), true)
                      }
                    />
                  </>
                )}
              </>
            )}
            {section === 'hide' &&
              (host !== null && tabId !== null ? (
                <HideTab
                  state={state}
                  hostname={host}
                  tabId={tabId}
                  busy={busy}
                  onSite={(h, patch) => void mutate(() => rpc.call('sites.set', { host: h, patch }), true)}
                  onError={onHideError}
                />
              ) : (
                <p className="text-muted text-sm">Hiding works on web pages only.</p>
              ))}
            {section === 'stats' &&
              (stats ? (
                <div className="flex flex-col gap-3" data-testid="popup-stats">
                  {stats.page !== null && (
                    <DomainLists
                      stats={stats}
                      hostname={host}
                      tabId={tabId}
                      onChanged={() => setNeedsReload(true)}
                    />
                  )}
                  {stats.page !== null && (
                    <LiveFeed recent={stats.recent} pageTotal={sumCounts(stats.page)} />
                  )}
                  <Totals stats={stats} />
                </div>
              ) : (
                <p className="text-muted text-sm">Loading…</p>
              ))}
            {section === 'security' &&
              (security && tabId !== null ? (
                <SecurityTab site={security} warnings={warnings} tabId={tabId} />
              ) : (
                <p className="text-muted text-sm">
                  {host === null ? 'NoAd does not check this page.' : 'Checking this page…'}
                </p>
              ))}
          </div>
        </>
      )}

      <footer className="border-line flex flex-col gap-2 border-t px-4 pt-2 pb-3">
        {needsReload && tabId !== null && (
          <button
            type="button"
            className="bg-volt/10 text-volt light:text-text border-volt/40 border px-2 py-1 text-xs"
            data-testid="reload-page"
            onClick={() => void api.tabs.reload?.(tabId).then(() => window.close())}
          >
            Reload the page to apply
          </button>
        )}
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
          <Button onClick={() => void openExtensionPage(api, 'dashboard.html').then(() => window.close())}>
            Dashboard
          </Button>
          <Button
            variant="secondary"
            data-testid="open-logger"
            onClick={() =>
              void openExtensionPage(
                api,
                tabId === null ? 'dashboard.html#logger' : `dashboard.html?tab=${tabId}#logger`,
              ).then(() => window.close())
            }
          >
            Logger
          </Button>
          <Button
            variant="secondary"
            title="Setup & capabilities"
            onClick={() => void openExtensionPage(api, 'onboarding.html').then(() => window.close())}
          >
            Setup
          </Button>
        </div>
      </footer>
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
function SecurityTab({
  site,
  warnings,
  tabId,
}: {
  site: SiteSecurity;
  warnings: SiteSecurity['findings'];
  tabId: number;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="popup-security">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted text-[11px] tracking-wider uppercase">Privacy &amp; security</p>
        <ScoreBadge score={site.score} />
      </div>
      {warnings.length > 0 ? (
        <FindingList findings={warnings.slice(0, 4)} testId="popup-findings" />
      ) : (
        <p className="text-lime text-sm">No security warning.</p>
      )}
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
  );
}

void mount(<Popup />);
