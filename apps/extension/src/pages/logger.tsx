/**
 * Dashboard Logger section: what NoAd did with each request, live. The
 * background keeps the last requests in memory only while this view reads.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type LogEntry,
  type LogOutcome,
  type LoggerRead,
  type TempRulesView,
  logEntriesToCsv,
  logEntriesToJson,
} from '@noad/shared-types';
import { Button, Panel, StatusDot } from '@noad/ui-components';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Rows drawn at once; the rest is reachable with the filters. */
const MAX_ROWS = 500;
const POLL_MS = 1000;

const OUTCOME_TONE: Record<LogOutcome, 'crimson' | 'amber' | 'lime' | 'muted'> = {
  blocked: 'crimson',
  redirected: 'amber',
  allowed: 'lime',
  passed: 'muted',
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour12: false }) + `.${String(ms % 1000).padStart(3, '0')}`;

function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Polls `logger.read` and keeps the entries, newest last. */
function useLog(running: boolean) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [info, setInfo] = useState<Omit<LoggerRead, 'entries' | 'rev' | 'overflowed'> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const since = useRef(0);
  const byId = useRef(new Map<number, LogEntry>());
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const r = await rpc.call('logger.read', { since: since.current });
        if (cancelled) return;
        since.current = r.rev;
        for (const e of r.entries) byId.current.set(e.id, e);
        // Keep what the background keeps.
        const ids = [...byId.current.keys()].sort((a, b) => a - b);
        const drop = ids.slice(0, Math.max(0, ids.length - r.capacity));
        for (const id of drop) byId.current.delete(id);
        if (r.entries.length > 0 || drop.length > 0) {
          setEntries([...byId.current.values()].sort((a, b) => a.id - b.id));
        }
        setInfo({ capacity: r.capacity, source: r.source, allSites: r.allSites });
        setError(null);
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, nonce]);

  const clear = useCallback(async () => {
    await rpc.call('logger.clear');
    byId.current.clear();
    setEntries([]);
  }, []);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { entries, info, error, clear, refresh };
}

function RuleMaker({ entry, onTemp }: { entry: LogEntry; onTemp: () => void }) {
  const host = hostOf(entry.url);
  const suggestions = [
    { label: 'Block this host', filter: `||${host}^` },
    ...(entry.page ? [{ label: 'Allow it on this site', filter: `@@||${host}^$domain=${entry.page}` }] : []),
  ];
  const [filter, setFilter] = useState(suggestions[0]!.filter);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const save = () => {
    setBusy(true);
    setResult(null);
    rpc
      .call('myFilters.add', { filter })
      .then(
        () => setResult({ ok: true, text: 'Saved to My filters. It applies to new requests.' }),
        (e: unknown) => setResult({ ok: false, text: errorText(e) }),
      )
      .finally(() => setBusy(false));
  };
  const applyTemp = () => {
    setBusy(true);
    setResult(null);
    rpc
      .call('sessionRules.add', { filter })
      .then(
        () => {
          setResult({ ok: true, text: 'Applied until the browser closes. Reload the page to see it.' });
          onTemp();
        },
        (e: unknown) => setResult({ ok: false, text: errorText(e) }),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div className="border-line flex flex-col gap-2 border-t pt-3">
      <span className="text-muted text-xs tracking-wider uppercase">Make a rule</span>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <button
            key={s.filter}
            type="button"
            className="bg-surface2 hover:bg-line px-2 py-1 text-xs"
            onClick={() => setFilter(s.filter)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <input
        className="bg-surface2 text-text border-line border px-2 py-1.5 font-mono text-xs"
        value={filter}
        spellCheck={false}
        aria-label="Rule"
        onChange={(e) => setFilter(e.target.value)}
        data-testid="logger-rule"
      />
      <div className="flex items-center gap-3">
        <Button disabled={busy || filter.trim() === ''} onClick={save} data-testid="logger-save-rule">
          Save to My filters
        </Button>
        <Button
          variant="secondary"
          disabled={busy || filter.trim() === ''}
          onClick={applyTemp}
          data-testid="logger-temp-rule"
        >
          Until the browser closes
        </Button>
        {result && (
          <span className={result.ok ? 'text-lime text-xs' : 'text-crimson text-xs'} role="status">
            {result.text}
          </span>
        )}
      </div>
    </div>
  );
}

function Details({ entry, onClose, onTemp }: { entry: LogEntry; onClose: () => void; onTemp: () => void }) {
  return (
    <Panel title="Request" accent={entry.outcome === 'blocked' ? 'crimson' : 'line'}>
      <div className="flex flex-col gap-3 text-sm" data-testid="logger-details">
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">Address</dt>
          <dd className="font-mono text-xs break-all">{entry.url}</dd>
          <dt className="text-muted">Outcome</dt>
          <dd>{entry.outcome}</dd>
          <dt className="text-muted">Type</dt>
          <dd>
            {entry.type} · {entry.method}
          </dd>
          <dt className="text-muted">Page</dt>
          <dd>
            {entry.page ?? 'unknown'}
            {entry.thirdParty !== null && ` · ${entry.thirdParty ? 'third-party' : 'first-party'}`}
          </dd>
          <dt className="text-muted">Rule</dt>
          <dd className="font-mono text-xs break-all" data-testid="logger-detail-rule">
            {entry.rule ? entry.rule.text : 'none'}
          </dd>
          {entry.rule && (
            <>
              <dt className="text-muted">List</dt>
              <dd>
                {entry.rule.listId}
                {entry.rule.line !== null && `, line ${entry.rule.line}`}
              </dd>
              <dt className="text-muted">Attribution</dt>
              <dd data-testid="logger-detail-attribution">
                {entry.attribution === 'observed'
                  ? 'Observed: reported by the part of NoAd that decided.'
                  : 'Inferred: the browser did not say; NoAd ran its engine on the request afterwards.'}
              </dd>
            </>
          )}
          {entry.note && (
            <>
              <dt className="text-muted">Note</dt>
              <dd>{entry.note}</dd>
            </>
          )}
        </dl>
        <RuleMaker key={entry.id} entry={entry} onTemp={onTemp} />
        <div>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** Temporary rules (this browser session only): list, remove, clear. */
function TempRules({ nonce }: { nonce: number }) {
  const [view, setView] = useState<TempRulesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Rules may also change from another page: re-read now and then.
    const read = () =>
      void rpc.call('sessionRules.get').then(setView, (e: unknown) => setError(errorText(e)));
    read();
    const timer = setInterval(read, 3000);
    return () => clearInterval(timer);
  }, [nonce]);
  const run = (p: Promise<TempRulesView>) => {
    setError(null);
    p.then(setView, (e: unknown) => setError(errorText(e)));
  };
  if (!view || (view.rules.length === 0 && !error)) return null;
  return (
    <Panel title={`Temporary rules · ${view.rules.length}`} accent="amber">
      <div className="flex flex-col gap-2 text-sm" data-testid="temp-rules">
        <p className="text-muted text-xs">
          They win over site settings and every list, and end when the browser closes. They are not in
          backups.
        </p>
        <ul className="flex flex-col">
          {view.rules.map((r) => (
            <li key={r.filter} className="border-line flex items-center justify-between gap-3 border-b py-1">
              <code className="min-w-0 font-mono text-xs break-all">{r.filter}</code>
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  aria-label={`Save ${r.filter} to My filters`}
                  onClick={() =>
                    run(
                      rpc
                        .call('myFilters.add', { filter: r.filter })
                        .then(() => rpc.call('sessionRules.remove', { filter: r.filter })),
                    )
                  }
                >
                  Keep
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`Remove ${r.filter}`}
                  onClick={() => run(rpc.call('sessionRules.remove', { filter: r.filter }))}
                >
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <div>
          <Button variant="secondary" onClick={() => run(rpc.call('sessionRules.clear'))}>
            Remove all
          </Button>
        </div>
        {error && (
          <p className="text-crimson text-xs" role="alert">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}

/** The tab the popup asked for (`dashboard.html?tab=7#logger`), or null. */
function requestedTab(): number | null {
  const raw = new URLSearchParams(window.location.search).get('tab');
  const id = raw === null ? NaN : Number(raw);
  return Number.isInteger(id) && id >= 0 ? id : null;
}

export function LoggerPage() {
  const [running, setRunning] = useState(true);
  const [askedTab] = useState(requestedTab);
  const { entries, info, error, clear, refresh } = useLog(running);
  const [query, setQuery] = useState('');
  const [outcome, setOutcome] = useState<'all' | LogOutcome>('all');
  const [tab, setTab] = useState<'all' | number>(askedTab ?? 'all');
  const [selected, setSelected] = useState<number | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [tempNonce, setTempNonce] = useState(0);

  const tabs = useMemo(() => {
    const m = new Map<number, string>();
    if (askedTab !== null) m.set(askedTab, 'the tab from the popup');
    for (const e of entries) if (e.tabId >= 0 && e.page) m.set(e.tabId, e.page);
    return [...m];
  }, [entries, askedTab]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = entries.filter(
      (e) =>
        (outcome === 'all' || e.outcome === outcome) &&
        (tab === 'all' || e.tabId === tab) &&
        (q === '' || `${e.url} ${e.rule?.text ?? ''} ${e.rule?.listId ?? ''}`.toLowerCase().includes(q)),
    );
    return out;
  }, [entries, query, outcome, tab]);
  const rows = shown.slice(-MAX_ROWS).reverse();
  const current = selected === null ? null : (entries.find((e) => e.id === selected) ?? null);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  const allowObserving = () => {
    setPermError(null);
    api.permissions.request({ permissions: ['webRequest'] }).then(
      (granted) => (granted ? refresh() : setPermError('Not allowed.')),
      (e: unknown) => setPermError(errorText(e)),
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Logger</h1>
        <p className="text-muted text-sm">
          Requests from every tab while this page is open: what NoAd did and which rule decided. Kept in
          memory only (the last {info?.capacity.toLocaleString() ?? '…'}), and dropped when you close this
          page.
        </p>
        {askedTab !== null && tab === askedTab && (
          <p className="text-muted flex flex-wrap items-center gap-x-3 text-sm" data-testid="logger-tab-note">
            Showing one tab. Requests made before the logger opened are not recorded.
            <button
              type="button"
              className="text-accent underline-offset-2 hover:underline"
              data-testid="logger-reload-tab"
              onClick={() => void api.tabs.reload?.(askedTab)}
            >
              Reload that tab
            </button>
          </p>
        )}
      </header>
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      {info?.source === 'needs-permission' && (
        <Panel accent="amber">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              On Chromium, NoAd needs permission to observe requests (it never changes them through this).
            </span>
            <Button onClick={allowObserving} data-testid="logger-allow">
              Allow
            </Button>
            {permError && <span className="text-crimson">{permError}</span>}
          </div>
        </Panel>
      )}
      {info && !info.allSites && (
        <Panel accent="amber">
          <p className="text-sm">
            NoAd has no access to all sites, so it sees no requests on most of them. Grant it in Setup.
          </p>
        </Panel>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="bg-surface2 text-text border-line min-w-48 flex-1 border px-2 py-1.5 text-sm"
          placeholder="Filter by address, rule or list"
          aria-label="Filter"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="bg-surface2 text-text border-line border px-2 py-1.5 text-sm"
          aria-label="Outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as 'all' | LogOutcome)}
          data-testid="logger-outcome"
        >
          <option value="all">All outcomes</option>
          <option value="blocked">Blocked</option>
          <option value="redirected">Redirected</option>
          <option value="allowed">Allowed by a rule</option>
          <option value="passed">No rule</option>
        </select>
        <select
          className="bg-surface2 text-text border-line border px-2 py-1.5 text-sm"
          aria-label="Tab"
          value={String(tab)}
          onChange={(e) => setTab(e.target.value === 'all' ? 'all' : Number(e.target.value))}
        >
          <option value="all">All tabs</option>
          {tabs.map(([id, page]) => (
            <option key={id} value={id}>
              {page} (tab {id})
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={() => setRunning((r) => !r)} data-testid="logger-pause">
          {running ? 'Pause' : 'Resume'}
        </Button>
        <Button variant="secondary" onClick={() => void clear()}>
          Clear
        </Button>
        <Button
          variant="secondary"
          disabled={shown.length === 0}
          onClick={() =>
            download(`noad-log-${stamp}.json`, 'application/json', logEntriesToJson(shown, Date.now()))
          }
          data-testid="logger-export-json"
        >
          JSON
        </Button>
        <Button
          variant="secondary"
          disabled={shown.length === 0}
          onClick={() => download(`noad-log-${stamp}.csv`, 'text/csv', logEntriesToCsv(shown))}
          data-testid="logger-export-csv"
        >
          CSV
        </Button>
      </div>
      <p className="text-muted text-xs" role="status" data-testid="logger-count">
        {shown.length.toLocaleString()} of {entries.length.toLocaleString()} requests
        {shown.length > MAX_ROWS && ` · showing the newest ${MAX_ROWS}`}
        {!running && ' · paused'} · exports contain the filtered requests
      </p>
      {current && (
        <Details
          entry={current}
          onClose={() => setSelected(null)}
          onTemp={() => setTempNonce((n) => n + 1)}
        />
      )}
      <TempRules nonce={tempNonce} />
      <div className="border-line overflow-x-auto border">
        <table className="w-full table-fixed text-left text-xs" data-testid="logger-table">
          <thead className="text-muted bg-surface2">
            <tr>
              <th className="w-24 px-2 py-1.5 font-normal">Time</th>
              <th className="w-24 px-2 py-1.5 font-normal">Outcome</th>
              <th className="w-24 px-2 py-1.5 font-normal">Type</th>
              <th className="px-2 py-1.5 font-normal">Address</th>
              <th className="w-1/3 px-2 py-1.5 font-normal">Rule</th>
            </tr>
          </thead>
          <tbody className="noad-feed">
            {rows.map((e) => (
              <tr
                key={e.id}
                className={`border-line hover:bg-surface2 cursor-pointer border-t ${selected === e.id ? 'bg-surface2' : ''}`}
                onClick={() => setSelected(e.id)}
                data-outcome={e.outcome}
              >
                <td className="px-2 py-1 font-mono">{time(e.time)}</td>
                <td className="px-2 py-1">
                  <span className="flex items-center gap-1.5">
                    <StatusDot tone={OUTCOME_TONE[e.outcome]} />
                    {e.outcome}
                  </span>
                </td>
                <td className="px-2 py-1">{e.type}</td>
                <td className="truncate px-2 py-1 font-mono" title={e.url}>
                  {e.url}
                </td>
                <td className="truncate px-2 py-1 font-mono" title={e.rule?.text}>
                  {e.rule ? (
                    <>
                      {e.attribution === 'inferred' && <span className="text-amber">inferred · </span>}
                      {e.rule.text}
                    </>
                  ) : (
                    <span className="text-muted">{e.note ? e.note : '—'}</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="text-muted px-2 py-6 text-center">
                  {entries.length === 0 ? 'No requests yet. Load a page in another tab.' : 'Nothing matches.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
