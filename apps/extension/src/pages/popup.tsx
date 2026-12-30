import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  BreakageReason,
  CapabilityReport,
  MessageFocus,
  ModePickerStyle,
  NoadMessage,
  PageInfo,
  PopupView,
  ProtectionMode,
  ProfilesView,
  ProtectionState,
  RecentBlock,
  SitePolicyPatch,
  SiteSecurity,
  StatsSummary,
  UiSettings,
} from '@noad/shared-types';
import { POPUP_SIZE, defaultUiSettings, recorderName, sumCounts, zeroCounts } from '@noad/shared-types';
import type { LoadedDomain } from '@noad/shared-types';
import { isSitePaused } from '@noad/browser-adapters';
import { listTitle } from './shared/reason.tsx';
import { Button, MODE_INFO, ModeSelector, SERIES, ScopeChip, formatCount } from '@noad/ui-components';
import { currentUi, markReady, messagesOn, mount } from './shared/bootstrap.tsx';
import { useLogo } from './shared/logo.ts';
import { offText, useNow } from './shared/off-time.ts';
import { HideTab } from './popup-hide.tsx';
import { MessagesView } from './popup-messages.tsx';
import { effectivePolicy, untilText } from './shared/site-settings.tsx';
import { ActionRow, SiteControls, pauseSuffix } from './popup-site.tsx';
import { Tour, type TourStep } from './shared/tour.tsx';
import { PageSummary } from './popup-stats.tsx';
import {
  AdvancedHeader,
  AllSitesCard,
  OffHere,
  ModeSteps,
  Rail,
  SecurityView,
  SimpleHeader,
  SimpleView,
  StateLine,
  TAB_ORDER,
  siteState,
  type PopupTab,
} from './popup-views.tsx';
import { playPowerEffect } from './power.tsx';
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
  /** The page address (http(s) only), for Clean link. */
  url: string | null;
  /** In a private window. */
  incognito: boolean;
}

async function activeTab(): Promise<ActiveTab> {
  const [tab] = (await api.tabs.query?.({ active: true, currentWindow: true })) ?? [];
  let hostname: string | null = null;
  let href: string | null = null;
  try {
    const url = new URL(tab?.url ?? '');
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      hostname = url.hostname;
      href = url.href;
    }
  } catch {
    // No URL: a browser page, or no access to this tab.
  }
  return { id: tab?.id ?? null, hostname, url: href, incognito: tab?.incognito === true };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Tone = 'lime' | 'amber' | 'crimson' | 'muted';

function protectionStatus(state: ProtectionState, sitePaused: boolean): { tone: Tone; text: string } {
  const { settings, backend } = state;
  if (!settings.enabled) return { tone: 'muted', text: 'Off everywhere' };
  if (backend.error) return { tone: 'crimson', text: `Filtering failed: ${backend.error}` };
  if (!backend.ready) return { tone: 'amber', text: 'Loading filters…' };
  if (sitePaused) return { tone: 'amber', text: 'Paused' };
  return { tone: 'lime', text: 'Protected' };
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
  look,
}: {
  look: ModePickerStyle;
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
  return (
    <div className="flex flex-col gap-2" data-testid="mode-control">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-muted text-[10px] font-semibold tracking-[0.18em] uppercase">
          Mode
        </span>
        {host !== null && (
          <ScopeChip
            label="Apply the mode to"
            testIdPrefix="mode-scope"
            value={forSite ? 'site' : 'all'}
            options={[
              { value: 'all', label: 'All sites' },
              { value: 'site', label: 'This site' },
            ]}
            onChange={setScope}
          />
        )}
      </div>
      <ModeSelector
        compact
        look={look}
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
                className="text-accent underline-offset-2 hover:underline disabled:opacity-50"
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
                className="noad-row group flex items-center gap-2 px-1 py-0.5 text-xs"
                style={{ '--row': SERIES[d.category].color } as CSSProperties}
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
                <span className="noad-count text-muted font-mono tabular-nums">{formatCount(d.count)}</span>
                {hostname !== null && (
                  <button
                    type="button"
                    className={`w-14 shrink-0 border px-1.5 py-0.5 text-[11px] disabled:opacity-50 ${
                      isAllowed
                        ? 'neon border-amber text-amber'
                        : 'neon noad-row-action border-accent text-accent'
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
          className="text-accent self-start text-xs underline-offset-2 hover:underline"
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
                className="noad-row group flex items-center gap-2 px-1 py-0.5 text-xs"
                data-testid="loaded-domain"
              >
                <span className="min-w-0 flex-1 truncate font-mono" title={d.domain}>
                  {d.domain}
                </span>
                <span className="text-muted font-mono tabular-nums">{formatCount(d.count)}</span>
                <button
                  type="button"
                  className={`w-14 shrink-0 border px-1.5 py-0.5 text-[11px] disabled:opacity-50 ${
                    isBlocked
                      ? 'neon border-amber text-amber'
                      : 'neon noad-row-action border-crimson text-crimson'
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
          className="text-accent self-start text-xs underline-offset-2 hover:underline"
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

/** "Blocked" and "Loaded" domains of this page, one at a time (the popup is 520 px tall at most). */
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
      className={`noad-view-tab px-2 py-0.5 text-[11px] tracking-wider uppercase ${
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

/** "Paused for 45 min more. Resume now" while a timed pause runs. */
function PauseUntil({
  state,
  hostname,
  busy,
  onResume,
}: {
  state: ProtectionState;
  hostname: string;
  busy: boolean;
  onResume: () => void;
}) {
  const [now] = useState(() => Date.now());
  const entry = state.settings.pausedSites.find((h) => isSitePaused([h], hostname));
  const until = entry === undefined ? undefined : state.settings.pauseUntil?.[entry];
  if (until === undefined) return null;
  return (
    <div className="border-amber/60 bg-amber/10 flex items-center gap-2 border px-2.5 py-1.5 text-xs">
      <span className="text-amber min-w-0 flex-1" data-testid="pause-until">
        Paused for {untilText(until, now)} more.
      </span>
      <button
        type="button"
        disabled={busy}
        data-testid="resume-now"
        onClick={onResume}
        className="neon border-amber text-amber shrink-0 border px-2 py-0.5 text-[11px] font-semibold tracking-wider uppercase disabled:opacity-50"
      >
        Resume now
      </button>
    </div>
  );
}

/** The popup tour (a new user, once): the Simple view, then the Advanced views behind their icons. */
const TOUR: readonly (Omit<TourStep, 'show'> & { tab: PopupTab | 'messages' | null })[] = [
  {
    tab: null,
    targets: ['[data-testid="popup-hero"]'],
    title: 'This page',
    text: 'The shield counts the ads and trackers that NoAd blocked here.',
  },
  {
    tab: null,
    targets: ['[data-testid="simple-protect"]'],
    title: 'A site does not work?',
    text: 'Turn NoAd off for this site, or pause it for 1 hour.',
  },
  {
    tab: 'hide',
    targets: ['#popup-tab-hide'],
    title: 'Hide',
    text: 'Remove a cookie box, chat or leftover ad. Click it once and it is gone.',
  },
  {
    tab: 'stats',
    targets: ['#popup-tab-stats'],
    title: 'Page',
    text: 'See each blocked domain and allow one if you need it.',
  },
  {
    tab: 'security',
    targets: ['#popup-tab-security'],
    title: 'Security and privacy',
    text: 'A grade for this site, the reason, and the guards that are on. More privacy settings are in the dashboard.',
  },
  {
    tab: 'messages',
    targets: ['#popup-tab-messages'],
    title: 'Messages',
    text: 'Blocked pop-ups, blocked pages and password warnings of this session, with the reasons.',
  },
];

const POPUP_ZOOM = { small: 0.92, medium: 1, large: 1.1 } as const;
/** localStorage keys: the last Advanced view, and the one-time rail tip. */
const LAST_TAB_KEY = 'noad.popup.lastTab';
const TIP_KEY = 'noad.popup.railTip';

function isTab(v: unknown): v is PopupTab {
  return typeof v === 'string' && (TAB_ORDER as readonly string[]).includes(v);
}

function startView(ui: UiSettings): PopupView {
  return ui.popupOpens === 'last' ? ui.popupView : ui.popupOpens;
}

function startTab(ui: UiSettings): PopupTab {
  if (ui.popupStart !== 'last') return ui.popupStart;
  const saved = localStorage.getItem(LAST_TAB_KEY);
  return isTab(saved) ? saved : 'site';
}

function Popup() {
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [state, setState] = useState<ProtectionState | null>(null);
  // First meaningful render: the tab and protection state are on screen.
  const ready = state !== null && tab !== null;
  useEffect(() => {
    if (ready) markReady();
  }, [ready]);
  // Motion → Turning on or off: the effect plays over the popup when NoAd turns on or off here.
  const isOn =
    state && tab
      ? state.settings.enabled &&
        !(tab.hostname !== null && isSitePaused(state.settings.pausedSites, tab.hostname))
      : null;
  const lastOn = useRef<boolean | null>(null);
  useEffect(() => {
    if (isOn === null) return;
    const before = lastOn.current;
    lastOn.current = isOn;
    if (before === null || before === isOn) return;
    return playPowerEffect(isOn, '[data-testid="popup-main"] .noad-switch');
  }, [isOn]);
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [caps, setCaps] = useState<CapabilityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: unknown) => setError(errorText(e)), []);
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [profiles, setProfiles] = useState<ProfilesView | null>(null);
  // The display settings arrive before the first render (bootstrap); Appearance → Popup.
  const [ui, setUi] = useState<UiSettings>(() => currentUi() ?? defaultUiSettings());
  const logo = useLogo(ui.accent, 48);
  const [view, setView] = useState<PopupView>(() => startView(ui));
  const [section, setSection] = useState<PopupTab>(() => startTab(ui));
  // Messages opens over either view; the view under it stays as it was.
  const [inMessages, setInMessages] = useState(false);
  const [focus, setFocus] = useState<MessageFocus | null>(null);
  const [messages, setMessages] = useState<NoadMessage[] | null>(null);
  // The user's own choice wins over settings that arrive later.
  const chosen = useRef(false);
  const [tip, setTip] = useState(() => localStorage.getItem(TIP_KEY) === null);
  const now = useNow();
  // The tour changes the view for its steps only; the user's own view comes back at the end.
  const [tour, setTour] = useState(false);
  const before = useRef<{ view: PopupView; section: PopupTab } | null>(null);
  const tourSteps = useMemo<TourStep[]>(
    () =>
      TOUR.filter((s) => s.tab !== 'messages' || messagesOn()).map(({ tab: t, ...s }) => ({
        ...s,
        show: () => {
          setView(t === null ? 'simple' : 'advanced');
          setInMessages(t === 'messages');
          if (t !== null && t !== 'messages') setSection(t);
        },
      })),
    [],
  );
  const endTour = () => {
    setTour(false);
    setInMessages(false);
    if (before.current) {
      setView(before.current.view);
      setSection(before.current.section);
    }
    closeTip();
  };

  useEffect(() => {
    const none: ActiveTab = { id: null, hostname: null, url: null, incognito: false };
    void activeTab()
      .catch(() => none)
      .then(async (t) => {
        // A message NoAd opened the popup for, or the blocked page this tab still shows.
        const f = t.id === null ? null : await rpc.call('messages.focus', { tabId: t.id }).catch(() => null);
        if (f !== null) {
          chosen.current = true;
          setTour(false);
          setFocus(f);
          setInMessages(true);
        }
        setTab(t);
      });
    rpc.call('protection.get').then(setState, (e: unknown) => setError(errorText(e)));
    rpc.call('profiles.get').then(setProfiles, () => undefined);
    rpc.call('capabilities.get').then(setCaps, () => undefined);
    rpc.call('config.get').then(
      ({ config }) => {
        setUi(config.ui);
        if (chosen.current) return;
        setView(startView(config.ui));
        setSection(startTab(config.ui));
        if (config.onboarding.completedAt === null || config.tours.popup) return;
        before.current = { view: startView(config.ui), section: startTab(config.ui) };
        chosen.current = true;
        setTour(true);
        // Seen from now on: a click outside closes the popup in the middle of the tour.
        rpc.call('config.update', { tours: { popup: true } }).catch(() => undefined);
      },
      () => undefined,
    );
  }, []);

  const leaveMessages = useCallback(() => {
    setInMessages(false);
    setFocus(null);
  }, []);
  const changeView = useCallback((v: PopupView) => {
    chosen.current = true;
    setInMessages(false);
    setFocus(null);
    setView(v);
    // The last view used is kept for "Opens in: Last view used".
    rpc.call('config.update', { ui: { popupView: v } }).catch(() => undefined);
  }, []);
  const changeSection = useCallback((t: PopupTab) => {
    chosen.current = true;
    setInMessages(false);
    setFocus(null);
    setSection(t);
    localStorage.setItem(LAST_TAB_KEY, t);
  }, []);
  const closeTip = () => {
    setTip(false);
    localStorage.setItem(TIP_KEY, '1');
  };
  // The tip lets clicks through to the controls under it, and the first
  // click anywhere closes it.
  const tipShown = tip && !tour && view === 'advanced';
  useEffect(() => {
    if (!tipShown) return;
    const close = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-testid="rail-tip"]')) return;
      setTip(false);
      localStorage.setItem(TIP_KEY, '1');
    };
    window.addEventListener('pointerdown', close, { capture: true });
    return () => window.removeEventListener('pointerdown', close, { capture: true });
  }, [tipShown]);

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

  // Messages: the list, and the number of new ones on the rail.
  const isPrivate = tab?.incognito === true;
  const loadMessages = useCallback(
    () =>
      void rpc.call('messages.list', { private: isPrivate }).then(keepIfSame(setMessages), () => undefined),
    [isPrivate],
  );
  const tabKnown = tab !== null;
  useEffect(() => {
    if (!tabKnown || !messagesOn()) return;
    loadMessages();
    const timer = setInterval(loadMessages, 1000);
    return () => clearInterval(timer);
  }, [tabKnown, loadMessages]);
  // "Proceed once": this tab loads the page now, so the popup follows it.
  const followTab = () => {
    leaveMessages();
    for (const ms of [300, 1000, 2500]) setTimeout(() => void activeTab().then(setTab, () => undefined), ms);
  };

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
  const [undo, setUndo] = useState<UndoAction | null>(null);
  const pauseSite = (paused: boolean, minutes?: number) => {
    if (!host) return;
    void mutate(
      () =>
        rpc.call('protection.pauseSite', {
          hostname: host,
          paused,
          ...(minutes === undefined ? {} : { minutes }),
        }),
      true,
    );
    setUndo(
      paused
        ? {
            id: Date.now(),
            text: 'Paused on',
            host,
            suffix: pauseSuffix(minutes),
            run: () =>
              void mutate(() => rpc.call('protection.pauseSite', { hostname: host, paused: false }), true),
          }
        : null,
    );
  };
  const turnOn = () => void mutate(() => rpc.call('protection.update', { enabled: true }), true);
  const onSite = (h: string, patch: SitePolicyPatch) =>
    void mutate(() => rpc.call('sites.set', { host: h, patch }), true);
  const onSiteMode = (h: string, mode: ProtectionMode | null) =>
    void mutate(() => rpc.call('sites.set', { host: h, patch: { mode } }), true);
  const site = state ? siteState(state, host) : 'none';

  const pageCounts = stats?.page ?? zeroCounts();
  const status = state
    ? protectionStatus(state, host !== null && isSitePaused(state.settings.pausedSites, host))
    : null;
  const dim = state !== null && (!state.settings.enabled || (host === null && section !== 'stats'));

  return (
    <main
      className="relative flex overflow-hidden"
      data-testid="popup-main"
      data-view={view}
      style={{
        // Text size scales the whole popup (CSS zoom): 460 × 480 px at medium text.
        zoom: POPUP_ZOOM[ui.popupText],
        width: POPUP_SIZE.width,
        height: POPUP_SIZE.height,
      }}
    >
      <Rail
        view={view}
        section={section}
        grade={security?.score.grade ?? null}
        dimSite={host === null}
        tabId={tabId}
        hasMessages={messagesOn()}
        messages={inMessages}
        fresh={(messages ?? []).filter((m) => m.fresh).length}
        onMessages={() => {
          // The bell in the Simple view also goes back.
          if (inMessages && view === 'simple') return leaveMessages();
          chosen.current = true;
          setInMessages(true);
          closeTip();
        }}
        logo={state !== null && !state.settings.enabled ? '/icons/off-48.png' : logo}
        onView={(v) => {
          changeView(v);
          if (v === 'simple') closeTip();
        }}
        onSection={(t) => {
          changeSection(t);
          closeTip();
        }}
      />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <StateLine state={site} />
        {inMessages && tab && (
          <MessagesView
            // Not a bare number: the undo bar below has one.
            key={`messages-${focus?.id ?? 0}`}
            items={messages ?? []}
            isPrivate={isPrivate}
            openId={focus?.id ?? null}
            countdown={focus?.countdown === true}
            onBack={view === 'simple' ? leaveMessages : null}
            onStay={() => setFocus((f) => f && { ...f, countdown: false })}
            onProceed={followTab}
            onChanged={loadMessages}
          />
        )}
        {state &&
          tab &&
          !inMessages &&
          status &&
          (view === 'simple' ? (
            <SimpleHeader
              state={state}
              hostname={host}
              page={pageCounts}
              status={status}
              site={site}
              modeAction={
                host !== null &&
                site === 'on' && (
                  <ModeSteps state={state} hostname={host} busy={busy} onSiteMode={onSiteMode} />
                )
              }
            />
          ) : (
            <AdvancedHeader
              state={state}
              hostname={host}
              page={pageCounts}
              status={status}
              site={site}
              busy={busy}
              onPause={(p) => pauseSite(p)}
            />
          ))}
        {(error || blockingUnsupported || noHostAccess) && (
          <div className="flex flex-col gap-1 px-3.5 pt-2">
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
          </div>
        )}
        {!state && !error && <p className="text-muted px-3.5 py-3 text-sm">Loading…</p>}
        {state && tab && !inMessages && (
          <div
            id="popup-panel"
            role={view === 'advanced' ? 'tabpanel' : undefined}
            aria-labelledby={view === 'advanced' ? `popup-tab-${section}` : undefined}
            data-testid="popup-panel"
            data-section={view === 'advanced' ? section : 'simple'}
            className="noad-popup-panel min-h-0 flex-1 overflow-y-auto"
          >
            <div
              key={view === 'advanced' ? section : 'simple'}
              className={`noad-section-in flex h-full flex-col gap-2 px-3.5 ${view === 'simple' ? 'pt-0 pb-2.5' : 'py-2'}`}
            >
              {!state.settings.enabled && (
                <div
                  className="bg-surface border-muted/60 flex items-center gap-2 border px-2.5 py-2"
                  data-testid="off-note"
                >
                  <p className="text-muted min-w-0 flex-1 text-xs">
                    <b className="text-text">NoAd is off on all sites.</b> {offText(state.settings, now)}
                  </p>
                  <button
                    type="button"
                    className="noad-btn-primary chamfer-sm bg-volt text-on-volt shrink-0 px-3 py-1.5 text-[11px] font-bold tracking-[0.14em] uppercase disabled:opacity-50"
                    disabled={busy}
                    data-testid="turn-on"
                    onClick={turnOn}
                  >
                    Turn on
                  </button>
                </div>
              )}
              <div className={`flex min-h-0 flex-1 flex-col gap-2 ${dim ? 'grayscale' : ''}`}>
                {view === 'simple' && (
                  <SimpleView
                    state={state}
                    hostname={host}
                    tabId={tabId}
                    url={tab.url}
                    stats={stats}
                    busy={busy}
                    onPause={pauseSite}
                    onSite={onSite}
                    onSiteMode={onSiteMode}
                    onError={onError}
                  />
                )}
                {view === 'advanced' &&
                  section === 'site' &&
                  (host !== null && tabId !== null && site === 'off-here' ? (
                    <OffHere
                      hostname={host}
                      tabId={tabId}
                      url={tab.url}
                      busy={busy}
                      onResume={() => pauseSite(false)}
                      onError={onError}
                    />
                  ) : (
                    <>
                      {paywall && (
                        <p className="text-muted text-xs" data-testid="popup-paywall">
                          The site marks this page as for subscribers only. NoAd blocks ads and trackers, but
                          it does not bypass paywalls.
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
                      {host !== null && (
                        <PauseUntil
                          state={state}
                          hostname={host}
                          busy={busy}
                          onResume={() => pauseSite(false)}
                        />
                      )}
                      <ModeControl
                        look={ui.modePicker}
                        state={state}
                        hostname={host}
                        target={caps?.target ?? null}
                        busy={busy}
                        onGlobal={(mode) => void mutate(() => rpc.call('protection.update', { mode }), true)}
                        onSite={(h, mode) =>
                          void mutate(() => rpc.call('sites.set', { host: h, patch: { mode } }), true)
                        }
                      />
                      {host !== null && tabId !== null ? (
                        <>
                          <ActionRow
                            hostname={host}
                            tabId={tabId}
                            url={tab.url}
                            paused={isSitePaused(state.settings.pausedSites, host)}
                            disabled={busy || !state.settings.enabled}
                            busy={busy}
                            onPause={(minutes) => pauseSite(true, minutes)}
                            onResume={() => pauseSite(false)}
                            onError={onError}
                          />
                          <SiteControls
                            state={state}
                            hostname={host}
                            tabId={tabId}
                            busy={busy}
                            siteProfiles={profiles?.site ?? []}
                            onSite={onSite}
                            onAssign={(h, id) =>
                              void mutate(() => rpc.call('profiles.assign', { host: h, id }), true)
                            }
                            onReset={(h) => void mutate(() => rpc.call('sites.reset', { host: h }), true)}
                            onPause={(minutes) => pauseSite(true, minutes)}
                            onSiteMode={onSiteMode}
                            onError={onError}
                          />
                        </>
                      ) : (
                        <p className="text-muted text-xs">NoAd does not filter this page.</p>
                      )}
                      <AllSitesCard stats={stats} full />
                    </>
                  ))}
                {view === 'advanced' &&
                  section === 'hide' &&
                  (host !== null && tabId !== null ? (
                    <HideTab
                      state={state}
                      hostname={host}
                      tabId={tabId}
                      busy={busy}
                      onSite={onSite}
                      onError={onError}
                    />
                  ) : (
                    <p className="text-muted text-sm">Hiding works on web pages only.</p>
                  ))}
                {view === 'advanced' &&
                  section === 'stats' &&
                  (stats ? (
                    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="popup-stats">
                      <PageSummary stats={stats} tabId={tabId} />
                      {stats.page !== null && (
                        <div className="min-h-0 flex-1 overflow-y-auto">
                          <DomainLists
                            stats={stats}
                            hostname={host}
                            tabId={tabId}
                            onChanged={() => setNeedsReload(true)}
                          />
                        </div>
                      )}
                      {stats.page !== null && (
                        <LiveFeed recent={stats.recent} pageTotal={sumCounts(stats.page)} />
                      )}
                    </div>
                  ) : (
                    <p className="text-muted text-sm">Loading…</p>
                  ))}
                {view === 'advanced' &&
                  section === 'security' &&
                  (security && tabId !== null ? (
                    <SecurityView site={security} tabId={tabId} />
                  ) : (
                    <p className="text-muted text-sm">
                      {host === null ? 'NoAd does not check this page.' : 'Checking this page…'}
                    </p>
                  ))}
              </div>
            </div>
          </div>
        )}
        <UndoBar
          key={undo?.id ?? 0}
          undo={undo}
          onExpire={() => setUndo(null)}
          onUndo={() => {
            undo?.run();
            setUndo(null);
          }}
          onReload={
            needsReload && tabId !== null
              ? () => void api.tabs.reload?.(tabId).then(() => window.close())
              : null
          }
        />
      </div>
      {tour && ready && <Tour label="Popup tour" steps={tourSteps} onEnd={endTour} />}
      {tipShown && (
        <div
          role="note"
          data-testid="rail-tip"
          className="bg-surface2 border-volt pointer-events-none absolute top-[96px] left-[52px] z-40 w-[220px] border px-2.5 py-2 text-[11.5px] shadow-lg"
        >
          <b className="text-text block">The views are now on the left.</b>
          <span className="text-muted">Click an icon to open its view, or S for the Simple view.</span>
          <button
            type="button"
            className="text-accent pointer-events-auto mt-1 block text-[11px] font-semibold hover:underline"
            data-testid="rail-tip-close"
            onClick={closeTip}
          >
            Got it
          </button>
        </div>
      )}
    </main>
  );
}

interface UndoAction {
  /** A new id restarts the bar's clock. */
  id: number;
  text: string;
  host: string | null;
  /** Text after the host ("for 1 hour"). */
  suffix?: string;
  run: () => void;
}

const UNDO_MS = 5000;

/**
 * After a pause or "off": what changed, Undo for 5 s (the line shrinks; the
 * pointer on the bar stops the clock), and Reload while the page needs it.
 */
function UndoBar({
  undo,
  onUndo,
  onExpire,
  onReload,
}: {
  undo: UndoAction | null;
  onUndo: () => void;
  onExpire: () => void;
  onReload: (() => void) | null;
}) {
  const [left, setLeft] = useState(UNDO_MS);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!undo || held) return;
    const timer = setTimeout(() => (left <= 100 ? onExpire() : setLeft(left - 100)), 100);
    return () => clearTimeout(timer);
  }, [undo, held, left, onExpire]);
  if (!undo && !onReload) return null;
  return (
    <div
      className="bg-surface2 border-volt relative mx-4 mb-2 flex items-center gap-2 border-l-2 px-3 py-2 text-xs"
      role="status"
      data-testid="undo-bar"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="text-text min-w-0 flex-1 truncate">
        {undo ? (
          <>
            {undo.text}
            {undo.host !== null && <span className="font-semibold"> {undo.host}</span>}
            {undo.suffix}
          </>
        ) : (
          'Reload the page to apply'
        )}
      </span>
      {onReload && (
        <button
          type="button"
          className="neon text-accent border-accent border px-2 py-0.5 font-semibold tracking-wider uppercase"
          data-testid="reload-page"
          onClick={onReload}
        >
          Reload
        </button>
      )}
      {undo && (
        <button
          type="button"
          className="neon text-volt light:text-text border-volt border px-2 py-0.5 font-semibold tracking-wider uppercase"
          data-testid="undo"
          onClick={onUndo}
        >
          Undo
        </button>
      )}
      {undo && (
        <span
          aria-hidden="true"
          className="bg-volt absolute bottom-0 left-0 h-0.5 transition-[width] duration-100 ease-linear"
          style={{ width: `${(Math.max(0, left) / UNDO_MS) * 100}%` }}
        />
      )}
    </div>
  );
}

void mount(
  // .noad-ambient and the effect layer: Motion → Turning on or off plays over the popup too.
  <div className="noad-ambient">
    <div aria-hidden="true" className="noad-power-fx" />
    <Popup />
  </div>,
  'popup',
);
