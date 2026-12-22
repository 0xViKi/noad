/**
 * Popup → Hide: the zapper (hide until the tab closes), the element picker
 * (hide for good), "Unlock scroll", per-site hiding on/off, per-site
 * annoyance kinds, and this site's temporary and saved hiding filters.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ANNOYANCE_KINDS,
  ANNOYANCE_LABEL,
  type AnnoyanceKind,
  type CosmeticScope,
  type ProtectionState,
  type SitePolicyPatch,
  type TempCosmeticsView,
  annoyancesFor,
} from '@noad/shared-types';
import { registrableDomain } from '@noad/filter-engine';
import { PowerSwitch } from '@noad/ui-components';
import { effectivePolicy } from './shared/site-settings.tsx';
import { rpc } from './shared/rpc.ts';

const chip =
  'lift chamfer-sm bg-surface2 border-line hover:border-volt hover:bg-volt/10 text-text border px-2.5 py-1.5 text-center text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50';
const small =
  'neon border-line hover:border-cyan hover:text-cyan text-text border px-1.5 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50';

/** The site part of a saved cosmetic filter, or null for other filters. */
function cosmeticSite(filter: string): { site: string; selector: string } | null {
  const i = filter.indexOf('##');
  if (i < 0 || filter.startsWith('+js(', i + 2) || filter.startsWith('^', i + 2)) return null;
  return { site: filter.slice(0, i), selector: filter.slice(i + 2) };
}

/** True when a saved filter's site list covers `host` (or it is generic). */
function covers(site: string, host: string): boolean {
  if (site === '') return true;
  return site.split(',').some((d) => !d.startsWith('~') && (host === d || host.endsWith(`.${d}`)));
}

export function HideTab({
  state,
  hostname,
  tabId,
  busy,
  onSite,
  onError,
}: {
  state: ProtectionState;
  hostname: string;
  tabId: number;
  busy: boolean;
  onSite: (host: string, patch: SitePolicyPatch) => void;
  onError: (e: unknown) => void;
}) {
  const { policy, own } = effectivePolicy(state, hostname);
  const [temp, setTemp] = useState<TempCosmeticsView | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [kinds, setKinds] = useState<AnnoyanceKind[] | null>(null);
  const [scope, setScope] = useState<CosmeticScope>('site');
  const [note, setNote] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([
        rpc.call('hiding.temp', { tabId }).catch(() => null),
        rpc.call('myFilters.get', {}),
        rpc.call('config.get', {}),
      ]).then(([t, f, c]) => {
        setTemp(t);
        setSaved(
          f.filters.filter((x) => {
            const c2 = cosmeticSite(x);
            return c2 !== null && c2.site !== '' && covers(c2.site, hostname);
          }),
        );
        setKinds(annoyancesFor(c.config.hiding.annoyances, hostname));
      }),
    [tabId, hostname],
  );
  useEffect(() => {
    load().catch(onError);
  }, [load, onError]);

  const run = async (f: () => Promise<unknown>) => {
    setWorking(true);
    setNote(null);
    try {
      await f();
      await load();
    } catch (e) {
      onError(e);
    } finally {
      setWorking(false);
    }
  };

  const off = busy || working || !state.settings.enabled;
  const site = own ? policy.host : hostname;
  const toggleKind = (k: AnnoyanceKind, on: boolean) =>
    void run(async () => {
      const next = on ? [...(kinds ?? []), k] : (kinds ?? []).filter((x) => x !== k);
      await rpc.call('hiding.setAnnoyances', { host: hostname, kinds: next });
      setNote('Reload the page to apply.');
    });

  return (
    <div className="flex flex-col gap-3" data-testid="popup-hide">
      <nav aria-label="Hide elements" className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          className={chip}
          disabled={off}
          data-testid="start-zapper"
          title="Click elements to hide them until this tab closes"
          onClick={() => void rpc.call('zapper.start', { tabId }).then(() => window.close(), onError)}
        >
          Zapper
        </button>
        <button
          type="button"
          className={chip}
          disabled={off}
          data-testid="hide-start-picker"
          title="Pick an element and save a filter that hides it from now on"
          onClick={() => void rpc.call('picker.start', { tabId }).then(() => window.close(), onError)}
        >
          Picker
        </button>
        <button
          type="button"
          className={chip}
          disabled={busy || working}
          data-testid="unlock-scroll"
          title="Give scrolling back and remove page-covering backdrops"
          onClick={() =>
            void run(async () => {
              const r = await rpc.call('hiding.unlock', { tabId });
              setNote(
                r.unlocked || r.backdrops > 0
                  ? `Scrolling unlocked${r.backdrops > 0 ? `, ${r.backdrops} backdrop${r.backdrops === 1 ? '' : 's'} removed` : ''}.`
                  : 'The page did not lock scrolling.',
              );
            })
          }
        >
          Unlock scroll
        </button>
      </nav>
      {note && (
        <p className="text-cyan text-xs" role="status" data-testid="hide-note">
          {note}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs">
          Hide elements on <span className="font-mono">{site}</span>
        </span>
        <PowerSwitch
          size="sm"
          on={policy.cosmetic}
          disabled={off || policy.profile !== undefined}
          label={`Hide elements on ${site}`}
          onChange={(on) => onSite(site, { cosmetic: on })}
        />
      </div>

      <section className="flex flex-col gap-1.5" aria-labelledby="hide-temp" data-testid="hide-temp">
        <div className="flex items-center justify-between gap-2">
          <h3 id="hide-temp" className="text-muted text-[11px] tracking-wider uppercase">
            Zapped in this tab{temp && temp.selectors.length > 0 ? ` (${temp.selectors.length})` : ''}
          </h3>
          {temp && temp.selectors.length > 0 && (
            <div className="flex items-center gap-1">
              <label className="sr-only" htmlFor="hide-scope">
                Keep for
              </label>
              <select
                id="hide-scope"
                className="bg-surface2 border-line border text-[11px]"
                value={scope}
                onChange={(e) => setScope(e.target.value as CosmeticScope)}
                data-testid="hide-scope"
              >
                <option value="site">{hostname}</option>
                <option value="domain">All of {registrableDomain(hostname)}</option>
                <option value="all">All sites</option>
              </select>
            </div>
          )}
        </div>
        {temp === null ? (
          <p className="text-muted text-xs">Hiding works on web pages only.</p>
        ) : temp.selectors.length === 0 ? (
          <p className="text-muted text-xs">Nothing zapped. Start the Zapper and click what to hide.</p>
        ) : (
          <>
            <ul className="flex max-h-36 flex-col gap-1 overflow-auto">
              {[...temp.selectors].reverse().map((sel) => (
                <li key={sel} className="flex items-center gap-1.5">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11px]" title={sel}>
                    {sel}
                  </code>
                  <button
                    type="button"
                    className={small}
                    disabled={working}
                    title="Save as a filter in My filters"
                    data-testid="hide-keep"
                    onClick={() =>
                      void run(async () => {
                        const r = await rpc.call('hiding.tempKeep', { tabId, selector: sel, scope });
                        setNote(`Saved: ${r.filter}`);
                      })
                    }
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    className={small}
                    disabled={working}
                    title="Show it again"
                    data-testid="hide-remove"
                    onClick={() => void run(() => rpc.call('hiding.tempRemove', { tabId, selector: sel }))}
                  >
                    Show
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-1.5">
              <button
                type="button"
                className={small}
                disabled={working}
                data-testid="hide-undo-last"
                onClick={() => {
                  const last = temp.selectors.at(-1);
                  if (last !== undefined)
                    void run(() => rpc.call('hiding.tempRemove', { tabId, selector: last }));
                }}
              >
                Undo last
              </button>
              <button
                type="button"
                className={small}
                disabled={working}
                data-testid="hide-clear"
                onClick={() => void run(() => rpc.call('hiding.tempClear', { tabId }))}
              >
                Show all
              </button>
            </div>
          </>
        )}
      </section>

      <section className="flex flex-col gap-1.5" aria-labelledby="hide-saved" data-testid="hide-saved">
        <h3 id="hide-saved" className="text-muted text-[11px] tracking-wider uppercase">
          Saved for this site{saved && saved.length > 0 ? ` (${saved.length})` : ''}
        </h3>
        {saved === null ? null : saved.length === 0 ? (
          <p className="text-muted text-xs">No saved hiding filter names this site.</p>
        ) : (
          <ul className="flex max-h-36 flex-col gap-1 overflow-auto">
            {saved.map((f) => (
              <li key={f} className="flex items-center gap-1.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px]" title={f}>
                  {f}
                </code>
                <button
                  type="button"
                  className={small}
                  disabled={working}
                  data-testid="hide-delete-saved"
                  title="Delete from My filters (applies at the next page load)"
                  onClick={() => void run(() => rpc.call('myFilters.remove', { filter: f }))}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="group border-line border-t pt-2" data-testid="hide-annoyances">
        <summary className="text-muted hover:text-text cursor-pointer text-[11px] tracking-wider uppercase select-none">
          Annoyances on {hostname}
          {kinds && kinds.length > 0 ? ` · ${kinds.length} on` : ''}
        </summary>
        <div className="mt-2 flex flex-col gap-1.5">
          {kinds === null ? (
            <p className="text-muted text-xs">Loading…</p>
          ) : (
            ANNOYANCE_KINDS.map((k) => (
              <div key={k} className="flex items-center justify-between gap-3">
                <span className="text-xs">{ANNOYANCE_LABEL[k]}</span>
                <PowerSwitch
                  size="sm"
                  on={kinds.includes(k)}
                  disabled={off || !policy.cosmetic}
                  label={ANNOYANCE_LABEL[k]}
                  onChange={(on) => toggleKind(k, on)}
                />
              </div>
            ))
          )}
        </div>
      </details>
    </div>
  );
}
