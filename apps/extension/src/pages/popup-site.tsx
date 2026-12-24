import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  ProtectionMode,
  ProtectionState,
  SiteLayout,
  SitePolicyPatch,
  SiteProfile,
  StatsSummary,
} from '@noad/shared-types';
import { sumCounts } from '@noad/shared-types';
import { isSitePaused, openExtensionPage } from '@noad/browser-adapters';
import { MODE_INFO, formatCount } from '@noad/ui-components';
import {
  ProfilePicker,
  SITE_SETTINGS,
  SiteSwitches,
  effectivePolicy,
  scopeNote,
} from './shared/site-settings.tsx';
import { api, rpc } from './shared/rpc.ts';
import { PAUSE_CHOICES, cleanLink, settingsSummary } from './popup-logic.ts';

export { PAUSE_CHOICES, cleanLink, pauseSuffix, settingsSummary } from './popup-logic.ts';

const MODE_ORDER: readonly ProtectionMode[] = ['light', 'medium', 'strong', 'aggressive'];

const ICON = {
  pause: 'M9 5v14M15 5v14',
  reader: 'M4 5h7v14H4zM13 5h7v14h-7z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  forget: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  scripts: 'M9 8l-4 4 4 4M15 8l4 4-4 4',
  thirdParty: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  frames: 'M4 5h16v14H4zM4 9h16',
  images: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  cosmetic: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  wrench: 'M14 6a4 4 0 0 0 5 5l-9 9-3-3 9-9a4 4 0 0 1-2-2z',
  chevron: 'M9 6l6 6-6 6',
} as const;

export function Glyph({ d, className = 'size-4' }: { d: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`${className} fill-none stroke-current stroke-2`}>
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const actionBtn =
  'lift chamfer-sm bg-surface2 noad-raised border-line text-text hover:border-accent flex flex-col items-center justify-center gap-1 border py-2 text-[10px] font-semibold tracking-[0.12em] uppercase disabled:cursor-not-allowed disabled:opacity-50';

/**
 * One row of four actions for this site: Pause (with a menu of lengths),
 * Reader view, Clean link (copies the page address without tracking
 * parameters) and Forget (deletes the site's cookies and stored data, after
 * a confirmation).
 */
export function ActionRow({
  hostname,
  tabId,
  url,
  paused,
  disabled,
  busy,
  onPause,
  onError,
}: {
  hostname: string;
  tabId: number;
  url: string | null;
  paused: boolean;
  disabled: boolean;
  busy: boolean;
  onPause: (minutes: number | undefined) => void;
  onError: (e: unknown) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<ReactNode>(null);
  const [confirm, setConfirm] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu) menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [menu]);

  const copyClean = () => {
    setConfirm(false);
    if (url === null) return;
    const { url: clean, removed } = cleanLink(url);
    navigator.clipboard.writeText(clean).then(
      () =>
        setNote(
          <span data-testid="clean-link-note">
            <span className="text-lime font-semibold">Copied.</span>{' '}
            {removed.length === 0 ? (
              <span className="text-muted">The address had no tracking parameters.</span>
            ) : (
              <span className="text-muted">
                Removed {removed.length === 1 ? 'parameter' : 'parameters'}{' '}
                <span className="text-text font-mono">{removed.join(', ')}</span>.
              </span>
            )}
          </span>,
        ),
      (e: unknown) => onError(e),
    );
  };

  const forget = async () => {
    // Asked straight from the click: Firefox allows a permission prompt only there.
    const ok = await api.permissions.request({ permissions: ['browsingData'] });
    if (!ok) {
      setConfirm(false);
      setNote(<span className="text-amber">NoAd needs your permission to delete site data.</span>);
      return;
    }
    const r = await rpc.call('forget.site', { host: hostname });
    setConfirm(false);
    setNote(
      <span data-testid="forget-note">
        <span className="text-lime font-semibold">Forgot {r.domain}.</span>{' '}
        <span className="text-muted">Deleted: {r.types.join(', ')}. Reload the page.</span>
      </span>,
    );
  };

  return (
    <div className="flex flex-col gap-1.5">
      <nav
        aria-label="Actions for this site"
        className="relative grid grid-cols-4 gap-1.5"
        data-testid="action-row"
      >
        <button
          type="button"
          className={actionBtn}
          disabled={disabled || paused}
          aria-haspopup="menu"
          aria-expanded={menu}
          data-testid="action-pause"
          title={paused ? 'NoAd is paused here' : `Pause NoAd on ${hostname}`}
          onClick={() => {
            setConfirm(false);
            setMenu((m) => !m);
          }}
        >
          <Glyph d={ICON.pause} />
          Pause ▾
        </button>
        <button
          type="button"
          className={actionBtn}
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
          <Glyph d={ICON.reader} />
          Reader
        </button>
        <button
          type="button"
          className={actionBtn}
          disabled={url === null}
          data-testid="action-clean-link"
          title="Copy this page's address without tracking parameters"
          onClick={copyClean}
        >
          <Glyph d={ICON.link} />
          Clean link
        </button>
        <button
          type="button"
          className={actionBtn}
          disabled={busy}
          data-testid="action-forget"
          title={`Delete ${hostname}'s cookies and stored data`}
          onClick={() => {
            setMenu(false);
            setNote(null);
            setConfirm(true);
          }}
        >
          <Glyph d={ICON.forget} />
          Forget
        </button>
        {menu && (
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Pause NoAd on ${hostname}`}
            className="bg-surface2 border-volt absolute top-full left-0 z-20 mt-1 flex w-44 flex-col border py-1 shadow-lg"
            data-testid="pause-menu"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMenu(false);
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
              const i = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
            }}
          >
            <p className="text-muted px-3 pt-0.5 pb-1 text-[10px] tracking-wider uppercase">
              Pause on this site
            </p>
            {PAUSE_CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitem"
                className="hover:bg-volt/15 focus:bg-volt/15 text-text px-3 py-1.5 text-left text-xs"
                data-testid={`pause-${c.id}`}
                onClick={() => {
                  setMenu(false);
                  onPause(c.minutes ?? undefined);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </nav>
      {confirm && (
        <div
          className="border-crimson/60 bg-crimson/10 flex flex-col gap-1.5 border px-2.5 py-2 text-xs"
          role="alertdialog"
          aria-label="Forget this site"
          data-testid="forget-confirm"
        >
          <p>
            <span className="text-text font-semibold">Forget {hostname}?</span>{' '}
            <span className="text-muted">
              Deletes its cookies and stored data. You are signed out of it. Your history stays.
            </span>
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              className="neon border-crimson text-crimson border px-2 py-0.5 font-semibold tracking-wider uppercase"
              data-testid="forget-yes"
              onClick={() => void forget().catch(onError)}
            >
              Forget
            </button>
            <button
              type="button"
              className="neon border-line text-muted border px-2 py-0.5 tracking-wider uppercase"
              onClick={() => setConfirm(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {note !== null && !confirm && (
        <p className="text-xs" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

/** Day name ("Mon") of a YYYY-MM-DD date. */
export function dayName(date: string): string {
  return new Date(`${date}T00:00`).toLocaleDateString(undefined, { weekday: 'short' });
}

/** The last 7 days as bars; the busiest bar is brightest. */
export function WeekBars({
  days,
  height = 22,
  labels = false,
}: {
  days: StatsSummary['last7'];
  height?: number;
  labels?: boolean;
}) {
  const max = Math.max(1, ...days.map((d) => d.blocked));
  return (
    <div
      role="img"
      aria-label={`Last 7 days: ${days.map((d) => `${dayName(d.date)} ${d.blocked}`).join(', ')}`}
      className="flex items-end gap-[3px]"
      data-testid="week-bars"
    >
      {days.map((d, i) => (
        <div key={d.date} className="flex flex-1 flex-col items-center gap-0.5">
          <span
            className={`w-full ${i === days.length - 1 ? 'bg-volt' : 'bg-volt/55'} light:bg-text/70`}
            style={{ height: Math.max(2, Math.round((d.blocked / max) * height)) }}
          />
          {labels && <span className="text-muted text-[9px]">{dayName(d.date).slice(0, 2)}</span>}
        </div>
      ))}
    </div>
  );
}

/** Today, 7 days, all time and the week's bars. A click opens Dashboard → Statistics. */
export function StatsStrip({ stats, onOpen }: { stats: StatsSummary; onOpen: () => void }) {
  const week = stats.last7.reduce((n, d) => n + d.blocked, 0);
  const cell = (label: string, value: number, testId: string) => (
    <span className="flex flex-col gap-0.5 px-2 py-1.5 text-left">
      <span className="text-muted text-[9.5px] tracking-[0.14em] uppercase">{label}</span>
      <span className="text-text font-mono text-sm tabular-nums" data-testid={testId}>
        {formatCount(value)}
      </span>
    </span>
  );
  return (
    <button
      type="button"
      className="noad-tile bg-surface border-line grid grid-cols-[1fr_1fr_1fr_1.15fr] items-stretch border text-left"
      aria-label={`Blocked today ${sumCounts(stats.today)}, last 7 days ${week}, all time ${sumCounts(stats.total)}. Open Statistics in the dashboard.`}
      data-testid="stats-strip"
      onClick={onOpen}
    >
      {cell('Today', sumCounts(stats.today), 'strip-today')}
      {cell('7 days', week, 'strip-week')}
      {cell('All time', sumCounts(stats.total), 'strip-total')}
      <span className="flex min-w-0 flex-col gap-0.5 px-2 py-1.5">
        <span className="text-muted text-[9.5px] tracking-[0.14em] whitespace-nowrap uppercase">Trend</span>
        <span className="flex h-5 items-end">
          <WeekBars days={stats.last7} height={16} />
        </span>
      </span>
    </button>
  );
}

const SHORT_LABEL: Record<string, string> = {
  scripts: 'Scripts',
  thirdParty: '3rd-party',
  frames: 'Frames',
  images: 'Images',
  cosmetic: 'Cosmetic',
};

interface Fix {
  id: 'lower' | 'pause' | 'logger';
  title: string;
  sub: string;
  run: () => void;
  disabled: boolean;
}

/** "Site broken?" fixes, in the order to try them. */
function useFixes(props: SiteControlsProps): Fix[] {
  const { state, hostname, tabId, busy } = props;
  const { policy, own } = effectivePolicy(state, hostname);
  const current = (own ? policy.mode : undefined) ?? state.settings.mode;
  const lower = MODE_ORDER[MODE_ORDER.indexOf(current) - 1];
  const paused = isSitePaused(state.settings.pausedSites, hostname);
  const off = busy || !state.settings.enabled;
  const fixes: Fix[] = [];
  if (lower !== undefined)
    fixes.push({
      id: 'lower',
      title: `Use ${MODE_INFO[lower].label} on this site`,
      sub: `Now ${MODE_INFO[current].label}. Fewer filters on this site only.`,
      run: () => props.onSiteMode(own ? policy.host : hostname, lower),
      disabled: off,
    });
  if (!paused)
    fixes.push({
      id: 'pause',
      title: 'Pause NoAd on this site',
      sub: 'For 1 hour. Use Pause ▾ for other lengths.',
      run: () => props.onPause(60),
      disabled: off,
    });
  fixes.push({
    id: 'logger',
    title: 'Find the request in the Logger',
    sub: 'Opens the Logger for this tab.',
    run: () => void openExtensionPage(api, `dashboard.html?tab=${tabId}#logger`).then(() => window.close()),
    disabled: false,
  });
  return fixes;
}

export interface SiteControlsProps {
  layout: SiteLayout;
  state: ProtectionState;
  hostname: string;
  tabId: number;
  busy: boolean;
  siteProfiles: SiteProfile[];
  stats: StatsSummary | null;
  onOpenStats: () => void;
  onSite: (host: string, patch: SitePolicyPatch) => void;
  onAssign: (host: string, id: string | null) => void;
  onReset: (host: string) => void;
  onPause: (minutes: number | undefined) => void;
  onSiteMode: (host: string, mode: ProtectionMode) => void;
}

/** Profile picker, Reset and the scope note: the head of every layout. */
function SettingsHead({ props, compact }: { props: SiteControlsProps; compact: boolean }) {
  const { state, hostname, busy } = props;
  const { policy, own } = effectivePolicy(state, hostname);
  const paused = isSitePaused(state.settings.pausedSites, hostname);
  const pauseEntry = state.settings.pausedSites.find((h) => isSitePaused([h], hostname));
  const resetHost = own ? policy.host : (pauseEntry ?? hostname);
  const note = scopeNote(state.siteScope);
  const profile = props.siteProfiles.find((p) => p.id === policy.profile);
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {compact && <span className="text-muted text-[11px] tracking-wider uppercase">Site settings</span>}
        <ProfilePicker
          policy={policy}
          profiles={props.siteProfiles}
          busy={busy || !state.settings.enabled}
          testId="site-profile"
          onAssign={(id) => props.onAssign(own ? policy.host : hostname, id)}
        />
        {(own || paused) && (
          <button
            type="button"
            className="text-cyan text-xs underline-offset-2 hover:underline disabled:opacity-50"
            disabled={busy}
            data-testid="site-reset"
            title={`Reset ${resetHost} to defaults`}
            onClick={() => props.onReset(resetHost)}
          >
            {compact ? 'Reset' : `Reset ${resetHost} to defaults`}
          </button>
        )}
      </div>
      {own && policy.host !== hostname && (
        <p className="text-muted text-xs">These settings are for {policy.host} and its subdomains.</p>
      )}
      {paused && (
        <p className="text-amber text-xs">NoAd is paused here: these settings wait until you resume.</p>
      )}
      {profile && (
        <p className="text-muted text-xs">
          From the site profile “{profile.name}”. Change it in Dashboard → Profiles.
        </p>
      )}
      {note && <p className="text-muted text-xs">{note}</p>}
    </>
  );
}

/** The five site settings as toggle tiles (layout A) or chips (layout B). */
function ToggleGrid({ props, look }: { props: SiteControlsProps; look: 'tiles' | 'chips' }) {
  const { state, hostname, busy } = props;
  const { policy, own } = effectivePolicy(state, hostname);
  const profile = props.siteProfiles.find((p) => p.id === policy.profile);
  const eff = profile ? { ...policy, ...profile.settings } : policy;
  const disabled = busy || !state.settings.enabled || profile !== undefined;
  return (
    <ul className="grid grid-cols-5 gap-1" data-testid="site-toggles">
      {SITE_SETTINGS.map((s) => {
        const on = eff[s.key] === true;
        // Blocking switches turn crimson when they block; cosmetic filtering is green when on.
        const tone = on ? (s.blocks ? 'crimson' : 'lime') : 'off';
        const word = s.blocks ? (on ? 'blocked' : 'allowed') : on ? 'on' : 'off';
        return (
          <li key={s.key}>
            <button
              type="button"
              aria-pressed={on}
              aria-label={`${s.label} on ${policy.host}`}
              title={s.hint}
              disabled={disabled}
              data-testid={`site-${s.key}`}
              data-tone={tone}
              className={`noad-toggle ${look === 'tiles' ? 'noad-toggle-tile' : 'noad-toggle-chip'}`}
              onClick={() => props.onSite(own ? policy.host : hostname, { [s.key]: !on })}
            >
              {look === 'tiles' && <Glyph d={ICON[s.key as keyof typeof ICON]} className="size-3.5" />}
              <span>{SHORT_LABEL[s.key]}</span>
              {look === 'tiles' && <span className="noad-toggle-word">{word}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A bottom sheet over the popup: Escape or Close shuts it; focus moves into it. */
function Sheet({
  title,
  aside,
  onClose,
  testId,
  accent,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  onClose: () => void;
  testId: string;
  accent: 'cyan' | 'amber';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end" data-testid={`${testId}-layer`}>
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="bg-bg/70 absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        tabIndex={-1}
        data-testid={testId}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
        className={`noad-sheet bg-surface noad-raised relative flex max-h-[85%] flex-col gap-2 overflow-y-auto border-t-2 px-4 pt-2 pb-3 ${accent === 'cyan' ? 'border-accent' : 'border-amber'}`}
      >
        <span aria-hidden="true" className="bg-line mx-auto h-1 w-9 rounded-full" />
        <div className="flex items-center justify-between gap-2">
          <h2
            id={`${testId}-title`}
            className="font-display text-text text-xs font-semibold tracking-[0.16em] uppercase"
          >
            {title}
          </h2>
          {aside}
        </div>
        {children}
        <button
          type="button"
          className="text-muted hover:text-text self-end text-xs"
          data-testid={`${testId}-close`}
          onClick={onClose}
        >
          Close ✕
        </button>
      </div>
    </div>
  );
}

/** A big card that opens a sheet (layout C). */
function OpenCard({
  icon,
  title,
  sub,
  tone,
  testId,
  onOpen,
}: {
  icon: string;
  title: string;
  sub: string;
  tone: 'cyan' | 'amber';
  testId: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-testid={testId}
      onClick={onOpen}
      className={`lift chamfer-sm noad-raised bg-surface2 border-line flex items-center gap-2 border px-2.5 py-2.5 text-left ${tone === 'cyan' ? 'hover:border-accent' : 'hover:border-amber'}`}
    >
      <span className={tone === 'cyan' ? 'text-accent' : 'text-amber'}>
        <Glyph d={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-display text-text text-[11px] font-semibold tracking-[0.12em] uppercase">
          {title}
        </span>
        <span
          className="text-muted text-[11px] leading-snug [overflow-wrap:anywhere]"
          data-testid={`${testId}-sub`}
        >
          {sub}
        </span>
      </span>
      <Glyph d={ICON.chevron} className="text-muted size-3.5" />
    </button>
  );
}

/** Numbered fix steps (layout A), fix buttons (B) or fix rows (the C sheet). */
function FixList({ fixes, look }: { fixes: Fix[]; look: 'steps' | 'buttons' | 'rows' }) {
  if (look === 'rows')
    return (
      <ol className="flex flex-col">
        {fixes.map((f, i) => (
          <li key={f.id} className="border-line border-b last:border-b-0">
            <button
              type="button"
              disabled={f.disabled}
              data-testid={`report-${f.id}`}
              onClick={f.run}
              className="hover:bg-volt/10 flex w-full items-center gap-2.5 px-1 py-2 text-left disabled:opacity-50"
            >
              <span className="bg-volt text-on-volt grid size-5 shrink-0 place-items-center text-[11px] font-bold">
                {i + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-text text-sm">{f.title}</span>
                <span className="text-muted text-xs">{f.sub}</span>
              </span>
              <Glyph d={ICON.chevron} className="text-muted size-3.5" />
            </button>
          </li>
        ))}
      </ol>
    );
  const short: Record<Fix['id'], [string, string]> = {
    lower: [fixes.find((f) => f.id === 'lower')?.title.replace(/ on this site$/, '') ?? '', 'on this site'],
    pause: ['Pause here', '1 hour'],
    logger: ['Logger', 'find it'],
  };
  return (
    <ol className="grid gap-1" style={{ gridTemplateColumns: `repeat(${fixes.length}, minmax(0, 1fr))` }}>
      {fixes.map((f, i) => (
        <li key={f.id} className="min-w-0">
          <button
            type="button"
            disabled={f.disabled}
            data-testid={`report-${f.id}`}
            title={`${f.title}. ${f.sub}`}
            onClick={f.run}
            className="lift chamfer-sm bg-surface2 border-line hover:border-volt hover:bg-volt/10 flex h-full w-full items-center gap-1.5 border px-2 py-1.5 text-left disabled:opacity-50"
          >
            {look === 'steps' && (
              <span className="bg-volt text-on-volt grid size-4 shrink-0 place-items-center text-[10px] font-bold">
                {i + 1}
              </span>
            )}
            <span className="flex min-w-0 flex-col">
              <span className="text-text truncate text-xs">{short[f.id][0]}</span>
              <span className="text-muted truncate text-[10px]">{short[f.id][1]}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * Site settings and "Site broken?" in the chosen layout: tiles and numbered
 * fix steps (A), chips and fix buttons (B), or two cards that open sheets (C).
 */
export function SiteControls(props: SiteControlsProps) {
  const { layout, state, hostname, stats } = props;
  const fixes = useFixes(props);
  const [sheet, setSheet] = useState<'settings' | 'broken' | null>(null);
  const { policy, own } = effectivePolicy(state, hostname);
  const profile = props.siteProfiles.find((p) => p.id === policy.profile);
  const strip = stats && <StatsStrip stats={stats} onOpen={props.onOpenStats} />;
  const label = (text: string) => <p className="text-muted text-[11px] tracking-wider uppercase">{text}</p>;

  if (layout === 'tiles')
    return (
      <div className="flex flex-col gap-2" data-testid="site-settings" data-layout="tiles">
        <SettingsHead props={props} compact />
        <ToggleGrid props={props} look="tiles" />
        <div className="flex flex-col gap-1.5" data-testid="report-broken">
          {label('Site broken? Try in order')}
          <FixList fixes={fixes} look="steps" />
        </div>
      </div>
    );

  if (layout === 'chips')
    return (
      <div className="flex flex-col gap-2">
        {strip}
        <div className="flex flex-col gap-2" data-testid="site-settings" data-layout="chips">
          <SettingsHead props={props} compact />
          <ToggleGrid props={props} look="chips" />
        </div>
        <div className="flex flex-col gap-1.5" data-testid="report-broken">
          {label('Site broken?')}
          <FixList fixes={fixes} look="buttons" />
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-2">
      {strip}
      <div className="grid grid-cols-2 gap-1.5" data-layout="cards">
        <OpenCard
          icon={ICON.gear}
          title="Site settings"
          sub={settingsSummary(policy, profile)}
          tone="cyan"
          testId="site-settings"
          onOpen={() => setSheet('settings')}
        />
        <OpenCard
          icon={ICON.wrench}
          title="Site broken?"
          sub={`${fixes.length} ${fixes.length === 1 ? 'fix' : 'fixes'} to try`}
          tone="amber"
          testId="report-broken"
          onOpen={() => setSheet('broken')}
        />
      </div>
      {sheet === 'settings' && (
        <Sheet
          title={
            <>
              Site settings ·{' '}
              <span className="normal-case tracking-normal">{own ? policy.host : hostname}</span>
            </>
          }
          accent="cyan"
          testId="settings-sheet"
          onClose={() => setSheet(null)}
        >
          <SettingsHead props={props} compact={false} />
          <SiteSwitches
            policy={profile ? { ...policy, ...profile.settings } : policy}
            disabled={props.busy || !state.settings.enabled || profile !== undefined}
            testPrefix="site"
            onChange={(patch) => props.onSite(own ? policy.host : hostname, patch)}
          />
        </Sheet>
      )}
      {sheet === 'broken' && (
        <Sheet
          title={
            <>
              Site broken? · <span className="normal-case tracking-normal">{hostname}</span>
            </>
          }
          aside={<span className="text-muted text-xs">Try in order</span>}
          accent="amber"
          testId="broken-sheet"
          onClose={() => setSheet(null)}
        >
          <FixList
            fixes={fixes.map((f) => ({
              ...f,
              run: () => {
                f.run();
                if (f.id !== 'logger') setSheet(null);
              },
            }))}
            look="rows"
          />
        </Sheet>
      )}
    </div>
  );
}
