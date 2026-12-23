/**
 * Dashboard → Hiding: saved hiding filters (My filters) by site, temporary
 * (zapped) filters in open tabs, per-site annoyance kinds, and sites where
 * hiding is off.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ANNOYANCE_LABEL, type Config } from '@noad/shared-types';
import { Button, Panel } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const small =
  'border-line hover:border-volt text-text border px-1.5 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50';

/** Saved element-hiding filters grouped by their site part ('' = all sites). */
function groupBySite(filters: readonly string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const f of filters) {
    const i = f.indexOf('##');
    // Not element hiding: no '##' (#@# exceptions), scriptlets (##+js), HTML filters (##^).
    if (i < 0 || f.startsWith('+js(', i + 2) || f.startsWith('^', i + 2)) continue;
    const site = f.slice(0, i);
    groups.set(site, [...(groups.get(site) ?? []), f]);
  }
  return [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
}

export function HidingPage() {
  const [filters, setFilters] = useState<string[] | null>(null);
  const [temp, setTemp] = useState<{ tabId: number; host: string; selectors: string[] }[] | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(
    () =>
      Promise.all([
        rpc.call('myFilters.get'),
        rpc.call('hiding.tempAll').catch(() => []),
        rpc.call('config.get'),
      ]).then(([f, t, c]) => {
        setFilters(f.filters);
        setTemp(t);
        setConfig(c.config);
      }),
    [],
  );
  const load = fetchAll;
  useEffect(() => {
    fetchAll().catch((e: unknown) => setError(errorText(e)));
  }, [fetchAll]);

  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    f()
      .then(load)
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupBySite(filters ?? []).filter(
      ([site, list]) => q === '' || site.includes(q) || list.some((f) => f.toLowerCase().includes(q)),
    );
  }, [filters, query]);
  const offSites = (config?.protection.sites ?? []).filter((s) => !s.cosmetic);
  const annoyances = config?.hiding.annoyances ?? [];

  return (
    <div className="flex flex-col gap-4" data-testid="hiding-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Hiding</h1>
        <p className="text-muted text-sm">
          Elements NoAd hides for you: saved filters, zapped ones in open tabs, annoyances by site, and sites
          where hiding is off. Popup → Hide adds to them.
        </p>
      </header>
      {error && (
        <p className="text-crimson border-crimson/50 border px-2 py-1 text-xs" role="alert">
          {error}
        </p>
      )}
      <Panel title="Saved hiding filters" accent="volt">
        <p className="text-muted mb-3 text-xs">
          Element-hiding filters in My filters (from the picker, the zapper&apos;s Keep, or typed in Rules).
          Deleting one applies at the next page load.
        </p>
        <input
          type="search"
          className="bg-surface2 border-line mb-3 w-full border px-2 py-1 text-sm"
          placeholder="Filter by site or selector"
          aria-label="Filter saved hiding filters"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {filters === null ? (
          <p className="noad-loading text-muted text-sm">Loading…</p>
        ) : groups.length === 0 ? (
          <p className="text-muted text-sm" data-testid="hiding-none">
            {query ? 'No saved hiding filter matches.' : 'No saved hiding filter.'}
          </p>
        ) : (
          <div className="flex flex-col gap-3" data-testid="hiding-groups">
            {groups.map(([site, list]) => (
              <section key={site} aria-label={site || 'All sites'}>
                <h3 className="mb-1 text-xs font-semibold">
                  {site === '' ? (
                    <span className="text-amber">All sites</span>
                  ) : (
                    <span className="font-mono">{site}</span>
                  )}{' '}
                  <span className="text-muted font-normal">({list.length})</span>
                </h3>
                <ul className="flex flex-col gap-1">
                  {list.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate font-mono text-xs" title={f}>
                        {f.slice(site.length + 2)}
                      </code>
                      <button
                        type="button"
                        className={small}
                        disabled={busy}
                        data-testid="hiding-delete"
                        onClick={() => run(() => rpc.call('myFilters.remove', { filter: f }))}
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Zapped (temporary)" accent="cyan">
        <p className="text-muted mb-3 text-xs">
          Hidden with the zapper. Each stays until its tab closes. Keep one to save it as a filter.
        </p>
        {temp === null ? (
          <p className="noad-loading text-muted text-sm">Loading…</p>
        ) : temp.length === 0 ? (
          <p className="text-muted text-sm" data-testid="hiding-temp-none">
            Nothing zapped in open tabs.
          </p>
        ) : (
          <div className="flex flex-col gap-3" data-testid="hiding-temp">
            {temp.map((t) => (
              <section key={`${t.tabId}:${t.host}`} aria-label={`${t.host}, tab ${t.tabId}`}>
                <h3 className="mb-1 text-xs font-semibold">
                  <span className="font-mono">{t.host}</span>{' '}
                  <span className="text-muted font-normal">(tab {t.tabId})</span>
                </h3>
                <ul className="flex flex-col gap-1">
                  {t.selectors.map((sel) => (
                    <li key={sel} className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate font-mono text-xs" title={sel}>
                        {sel}
                      </code>
                      <button
                        type="button"
                        className={small}
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            rpc.call('hiding.tempKeep', {
                              tabId: t.tabId,
                              host: t.host,
                              selector: sel,
                              scope: 'site',
                            }),
                          )
                        }
                      >
                        Keep for {t.host}
                      </button>
                      <button
                        type="button"
                        className={small}
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            rpc.call('hiding.tempRemove', { tabId: t.tabId, host: t.host, selector: sel }),
                          )
                        }
                      >
                        Show
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Annoyances by site">
        {annoyances.length === 0 ? (
          <p className="text-muted text-sm">
            No site set. Turn kinds on in the popup: Hide, &quot;Annoyances on this site&quot;.
          </p>
        ) : (
          <ul className="flex flex-col gap-1" data-testid="hiding-annoyances">
            {annoyances.map((s) => (
              <li key={s.host} className="flex items-center gap-2 text-xs">
                <span className="w-48 shrink-0 truncate font-mono">{s.host}</span>
                <span className="text-muted min-w-0 flex-1">
                  {s.kinds.map((k) => ANNOYANCE_LABEL[k]).join(', ')}
                </span>
                <button
                  type="button"
                  className={small}
                  disabled={busy}
                  onClick={() => run(() => rpc.call('hiding.setAnnoyances', { host: s.host, kinds: [] }))}
                >
                  Clear
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Hiding off">
        {offSites.length === 0 ? (
          <p className="text-muted text-sm">Element hiding is on for every site.</p>
        ) : (
          <ul className="flex flex-col gap-1" data-testid="hiding-off">
            {offSites.map((s) => (
              <li key={s.host} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate font-mono">{s.host}</span>
                <Button
                  variant="secondary"
                  className="px-2 py-0.5 text-[11px]"
                  disabled={busy}
                  onClick={() =>
                    run(() => rpc.call('sites.set', { host: s.host, patch: { cosmetic: true } }))
                  }
                >
                  Turn on
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
