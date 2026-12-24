/**
 * Popup → Site → Pop-ups: the site's pop-up policy (Filters, Block all,
 * Allow) and the pop-ups NoAd closed on this tab, each with its reason
 * ("Why?") and "Open it once".
 */
import { useCallback, useEffect, useState } from 'react';
import type { PopupPolicy, PopupsView, SiteLayout } from '@noad/shared-types';
import { rpc } from './shared/rpc.ts';

const BOX_CLASS: Record<SiteLayout, string> = {
  cards: 'bg-surface border-line border-l-volt border border-l-2 p-2.5',
  tiles: 'bg-surface border-line border p-2.5',
  chips: '',
};
const small =
  'neon border-line hover:border-accent hover:text-accent text-text border px-1.5 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50';

const CHOICES: { policy: PopupPolicy | null; label: string; title: string }[] = [
  { policy: null, label: 'Filters', title: 'Filter lists and the pop-up guard decide' },
  { policy: 'block', label: 'Block all', title: 'Close every new tab or window this site opens' },
  { policy: 'allow', label: 'Allow', title: 'No pop-up blocking on this site' },
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '(no address)';
  }
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

export function PopupsSection({
  tabId,
  hostname,
  layout = 'cards',
  disabled,
  onError,
}: {
  tabId: number;
  hostname: string;
  layout?: SiteLayout;
  disabled: boolean;
  onError: (e: unknown) => void;
}) {
  const [view, setView] = useState<PopupsView | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [working, setWorking] = useState(false);
  const [now, setNow] = useState(0);

  const load = useCallback(
    () =>
      rpc
        .call('popups.recent', { tabId })
        .then((v) => {
          setNow(Date.now());
          setView(v);
        })
        .catch(() => setView(null)),
    [tabId],
  );
  useEffect(() => void load(), [load]);

  const setPolicy = (policy: PopupPolicy | null) => {
    setWorking(true);
    rpc
      .call('popups.setPolicy', { host: hostname, policy })
      .then(load)
      .catch(onError)
      .finally(() => setWorking(false));
  };
  const openOnce = (id: number) => {
    rpc.call('popups.open', { tabId, id }).catch(onError);
  };

  if (view === null) return null;
  const note =
    view.policy === 'block'
      ? 'Every new tab or window this site opens is closed.'
      : view.policy === 'allow'
        ? 'NoAd does not block pop-ups on this site.'
        : view.guard
          ? 'Filter lists, and the pop-up guard: a new tab to another site is closed when your click was not on a link to it.'
          : 'Filter lists only (the pop-up guard works in Medium mode and up).';
  return (
    <section
      className={`flex flex-col gap-1.5 ${BOX_CLASS[layout]}`}
      aria-labelledby="popups-title"
      data-testid="site-popups"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="popups-title" className="text-muted text-[11px] tracking-wider uppercase">
          Pop-ups
        </h3>
        <div className="flex" role="group" aria-label={`Pop-ups on ${hostname}`}>
          {CHOICES.map((c) => {
            const on = view.policy === c.policy;
            return (
              <button
                key={c.label}
                type="button"
                aria-pressed={on}
                title={c.title}
                disabled={disabled || working}
                data-testid={`popups-${c.policy ?? 'filters'}`}
                onClick={() => !on && setPolicy(c.policy)}
                className={`noad-hov border-line -ml-px border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase first:ml-0 disabled:opacity-50 ${
                  on ? 'bg-volt text-on-volt border-volt' : 'text-muted hover:text-accent hover:border-accent'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-muted text-[11px]" data-testid="popups-note">
        {note}
      </p>
      {view.items.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="popups-list">
          {view.items.map((p) => (
            <li key={p.id} className="border-line border-t pt-1 first:border-t-0 first:pt-0">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-crimson shrink-0 text-[10px] font-semibold uppercase">Blocked</span>
                <span className="text-text min-w-0 flex-1 truncate font-mono" title={p.url}>
                  {p.url === '' ? '(no address yet)' : hostOf(p.url)}
                </span>
                <span className="text-muted shrink-0 text-[10px]">{ago(p.at, now)}</span>
                <button
                  type="button"
                  className={small}
                  aria-expanded={open === p.id}
                  onClick={() => setOpen(open === p.id ? null : p.id)}
                >
                  Why?
                </button>
                {p.url !== '' && (
                  <button type="button" className={small} onClick={() => openOnce(p.id)}>
                    Open
                  </button>
                )}
              </div>
              {open === p.id && (
                <p className="text-muted mt-0.5 text-[11px] break-words" data-testid="popups-why">
                  {p.why}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
