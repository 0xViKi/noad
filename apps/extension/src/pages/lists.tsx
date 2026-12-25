import { useCallback, useEffect, useState } from 'react';
import type {
  ListIntelligence,
  ListRow,
  ListUpdateOutcome,
  ListUpdateSummary,
  ListsOverview,
  NoAdListsView,
  ProtectionState,
  RuleBudget,
} from '@noad/shared-types';
import { NOAD_LIST_IDS, isNoAdList } from '@noad/catalog';
import { Button, Panel, StatusDot, formatCount } from '@noad/ui-components';
import { RecommendationsPanel } from './recommendations.tsx';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (ms: number | null) => (ms === null ? '—' : new Date(ms).toLocaleString());
const day = (ms: number | null) => (ms === null ? '—' : new Date(ms).toLocaleDateString());

const CATEGORY_LABEL: Record<string, string> = {
  unbreak: 'Fixes',
  ads: 'Ads',
  privacy: 'Privacy',
  security: 'Security',
  annoyances: 'Annoyances',
  hosts: 'Hosts files',
};

const OUTCOME_TEXT: Record<ListUpdateOutcome, string> = {
  updated: 'updated',
  unchanged: 'already up to date',
  'not-modified': 'not changed on the server',
  held: 'held for your review',
  skipped: 'skipped (the version you rolled back from)',
  failed: 'update failed',
  'activation-failed': 'could not be applied; the previous version stays',
};

const SOURCE_TEXT = {
  bundled: 'Bundled snapshot',
  download: 'Downloaded',
  file: 'Imported from a file',
} as const;

/** One line per list from an update: what happened. */
function summarize(
  s: ListUpdateSummary,
  rows: readonly ListRow[],
): { tone: 'lime' | 'amber' | 'crimson'; text: string }[] {
  const title = (id: string) => rows.find((r) => r.id === id)?.title ?? id;
  return s.results.map((r) => ({
    tone:
      r.outcome === 'failed' || r.outcome === 'activation-failed'
        ? 'crimson'
        : r.outcome === 'held'
          ? 'amber'
          : 'lime',
    text: `${title(r.id)}: ${OUTCOME_TEXT[r.outcome]}${r.problems[0] ? ` — ${r.problems[0].message}` : ''}`,
  }));
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const share = limit === 0 ? 0 : Math.min(1, used / limit);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-3 text-xs">
        <span className="text-muted">{label}</span>
        <span className="text-text font-mono">
          {formatCount(used)} / {formatCount(limit)}
        </span>
      </div>
      <div
        className="bg-surface2 h-1.5"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        <div
          className={`h-1.5 ${share > 0.9 ? 'bg-crimson' : share > 0.7 ? 'bg-amber' : 'bg-cyan'}`}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}

function BudgetPanel({ budget }: { budget: RuleBudget }) {
  const changed = budget.lists.filter((l) => l.added + l.disabled + l.dropped + l.notDisabled > 0);
  return (
    <Panel title="Rule budget · Chromium" accent="cyan">
      <div className="flex flex-col gap-3" data-testid="rule-budget">
        <p className="text-muted text-sm">
          Updated lists are applied on top of the rules built into this version of NoAd: new rules are added
          as dynamic rules, removed ones are switched off. Counts are read from the browser.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Meter label="Rules added by updates" used={budget.used.dynamic} limit={budget.reserved.dynamic} />
          <Meter
            label="Built-in rules switched off"
            used={budget.used.disabledStatic}
            limit={budget.reserved.disabledStatic}
          />
          <Meter label="Redirect and header rules" used={budget.used.unsafe} limit={budget.reserved.unsafe} />
          <Meter label="Regular-expression rules" used={budget.used.regex} limit={budget.reserved.regex} />
        </div>
        {changed.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs">
            {changed.map((l) => (
              <li key={l.listId} className="flex flex-wrap gap-x-3">
                <span className="text-text font-mono">{l.listId}</span>
                <span className="text-muted">+{formatCount(l.added)} added</span>
                <span className="text-muted">−{formatCount(l.disabled)} switched off</span>
                {l.dropped > 0 && <span className="text-amber">{formatCount(l.dropped)} did not fit</span>}
                {l.notDisabled > 0 && (
                  <span className="text-amber">{formatCount(l.notDisabled)} could not be switched off</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function Toggle({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-lime' : 'bg-line'}`}
    >
      <span
        className={`bg-bg absolute top-0.5 size-4 rounded-full transition-[left] ${on ? 'left-[18px]' : 'left-0.5'}`}
      />
    </button>
  );
}

function ListRowView({
  row,
  mode,
  busy,
  act,
}: {
  row: ListRow;
  mode: string;
  busy: boolean;
  act: (run: () => Promise<ListsOverview | ListUpdateSummary>) => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const a = row.active;
  const status: { tone: 'lime' | 'amber' | 'crimson' | 'muted'; text: string } = !row.enabled
    ? { tone: 'muted', text: row.optional ? 'Off (optional)' : 'Off' }
    : row.inUse
      ? { tone: 'lime', text: 'In use' }
      : a === null
        ? { tone: 'amber', text: 'Not downloaded yet' }
        : { tone: 'muted', text: `Not used in ${mode} mode` };
  return (
    <li
      className="border-line flex flex-col gap-2 border-t py-3 first:border-t-0"
      data-testid={`list-${row.id}`}
    >
      <div className="flex items-start gap-3">
        <Toggle
          on={row.enabled}
          label={`${row.enabled ? 'Turn off' : 'Turn on'} ${row.title}`}
          disabled={busy}
          onChange={(enabled) => act(() => rpc.call('lists.setEnabled', { id: row.id, enabled }))}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-text font-semibold">{row.title}</span>
            <span className="flex items-center gap-1.5 text-xs" data-testid="list-status">
              <StatusDot tone={status.tone} />
              <span className="text-muted">{status.text}</span>
            </span>
          </div>
          <div className="text-muted flex flex-wrap gap-x-3 text-xs">
            {a ? (
              <span data-testid="list-version">
                {SOURCE_TEXT[a.source]} · {day(a.fetchedAt)}
                {a.rules !== null && ` · ${formatCount(a.rules)} rules`}
              </span>
            ) : (
              <span>No version yet</span>
            )}
            {row.retained > 0 && <span>{row.retained} kept for rollback</span>}
            {row.license && (
              <span>
                Licence:{' '}
                {row.homepage ? (
                  <a
                    className="text-accent underline decoration-dotted underline-offset-2 hover:decoration-solid"
                    href={row.homepage}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.license}
                  </a>
                ) : (
                  row.license
                )}
              </span>
            )}
            {row.url && (
              <span className="max-w-full truncate font-mono" title={row.url}>
                {new URL(row.url).host}
              </span>
            )}
            {row.lastCheckAt !== null && <span>Checked {when(row.lastCheckAt)}</span>}
            {row.nextCheckAt !== null && <span>Next check {when(row.nextCheckAt)}</span>}
          </div>
          {row.optional && (
            <p className="text-muted text-xs" data-testid="list-optional">
              Optional: {row.optional}
            </p>
          )}
          {row.lastError && (
            <p className="text-crimson text-xs" role="alert">
              Last update failed ({when(row.lastError.at)}): {row.lastError.message}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {row.url && (
            <Button
              variant="secondary"
              className="px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => act(() => rpc.call('lists.update', { ids: [row.id] }))}
            >
              Update
            </Button>
          )}
          {row.canRollback && (
            <Button
              variant="secondary"
              className="px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => act(() => rpc.call('lists.rollback', { id: row.id }))}
            >
              Roll back
            </Button>
          )}
          {row.kind === 'custom' &&
            (confirmRemove ? (
              <>
                <Button
                  variant="secondary"
                  className="text-crimson px-3 py-1 text-xs"
                  disabled={busy}
                  onClick={() => act(() => rpc.call('lists.removeCustom', { id: row.id }))}
                >
                  Remove
                </Button>
                <Button
                  variant="secondary"
                  className="px-3 py-1 text-xs"
                  onClick={() => setConfirmRemove(false)}
                >
                  Keep
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                className="px-3 py-1 text-xs"
                onClick={() => setConfirmRemove(true)}
              >
                Remove…
              </Button>
            ))}
        </div>
      </div>
      {row.held && (
        <div className="border-amber ml-12 flex flex-col gap-2 border-l-2 pl-3 text-xs" data-testid="held">
          <p className="text-amber">
            A download from {when(row.held.fetchedAt)} ({formatCount(row.held.rules)} rules) was held back:
          </p>
          <ul className="text-text list-inside list-disc">
            {row.held.problems.map((p) => (
              <li key={p.code}>{p.message}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => act(() => rpc.call('lists.acceptHeld', { id: row.id }))}
            >
              Use it anyway
            </Button>
            <Button
              variant="secondary"
              className="px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => act(() => rpc.call('lists.discardHeld', { id: row.id }))}
            >
              Discard
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Subscribing by address: the page asks for the host first (only a page may show that prompt). */
/**
 * NoAd's own lists: kept in NoAd's repository (filters/), checked every 24
 * hours. Read-only here; each list's domains open in a table.
 */
function NoAdListsPanel({
  rows,
  mode,
  busy,
  act,
}: {
  rows: readonly ListRow[];
  mode: string;
  busy: boolean;
  act: (run: () => Promise<ListsOverview | ListUpdateSummary>) => void;
}) {
  const [view, setView] = useState<NoAdListsView | null>(null);
  // Read again when a list's version changes (after an update or a rollback).
  const versions = rows.map((r) => r.active?.sha256 ?? '').join(',');
  useEffect(() => {
    rpc.call('lists.noad').then(setView, () => setView(null));
  }, [versions]);
  const total = view?.lists.reduce((n, l) => n + l.entries.length, 0) ?? 0;
  return (
    <Panel title={`NoAd lists · ${formatCount(total)} ${total === 1 ? 'domain' : 'domains'}`} accent="volt">
      <div className="flex flex-col gap-3" data-testid="noad-lists">
        <p className="text-muted text-xs">
          Domains the big lists miss, kept by NoAd on GitHub. NoAd checks them every 24 hours. They are on in
          every mode; you can turn each one off.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="px-3 py-1 text-xs"
            disabled={busy}
            data-testid="noad-lists-update"
            onClick={() => act(() => rpc.call('lists.update', { ids: [...NOAD_LIST_IDS] }))}
          >
            Update NoAd lists
          </Button>
          {view && (
            <a
              className="border-line text-accent hover:text-text border px-3 py-1 text-xs"
              href={view.source}
              target="_blank"
              rel="noreferrer"
              data-testid="noad-lists-source"
            >
              Source on GitHub
            </a>
          )}
        </div>
        <ul>
          {rows.map((r) => {
            const l = view?.lists.find((x) => x.id === r.id);
            return (
              <li key={r.id} className="border-line border-t first:border-t-0">
                <ul>
                  <ListRowView row={r} mode={mode} busy={busy} act={act} />
                </ul>
                {l && (
                  <details className="mb-3 ml-12" data-testid={`noad-entries-${r.id}`}>
                    <summary className="text-muted hover:text-text cursor-pointer text-xs">
                      {l.entries.length} {l.entries.length === 1 ? 'domain' : 'domains'} · blocks {l.blocks}
                      {l.version && ` · version ${l.version}`}
                    </summary>
                    {l.entries.length === 0 ? (
                      <p className="text-muted mt-2 text-xs">No domains yet.</p>
                    ) : (
                      <table className="mt-2 w-full text-left text-xs">
                        <thead className="text-muted">
                          <tr>
                            <th className="py-1 pr-3 font-normal">Domain</th>
                            <th className="py-1 pr-3 font-normal">Why</th>
                            <th className="py-1 font-normal">Seen</th>
                          </tr>
                        </thead>
                        <tbody>
                          {l.entries.map((e) => (
                            <tr key={e.domain} className="border-line border-t align-top">
                              <td className="text-text py-1 pr-3 font-mono">{e.domain}</td>
                              <td className="text-muted py-1 pr-3">{e.why}</td>
                              <td className="text-muted py-1 whitespace-nowrap">{e.seen ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Panel>
  );
}

function AddCustomList({
  act,
  busy,
}: {
  act: (run: () => Promise<ListUpdateSummary>) => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const valid = (() => {
    try {
      const u = new URL(url);
      return (
        u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
      );
    } catch {
      return false;
    }
  })();
  const add = async () => {
    setProblem(null);
    const origin = `${new URL(url).origin}/*`;
    // Asked first, inside the click: browsers allow the prompt only in response to a user action.
    const granted = await api.permissions.request({ origins: [origin] }).catch(() => false);
    if (!granted) {
      setProblem(`NoAd needs access to ${new URL(url).host} to download this list.`);
      return;
    }
    act(() => rpc.call('lists.addCustom', { title: title.trim() || new URL(url).host, url }));
    setTitle('');
    setUrl('');
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void add();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <input
          className="bg-surface2 text-text border-line min-w-40 flex-1 border px-2 py-1.5 text-sm"
          placeholder="Name (optional)"
          aria-label="List name"
          maxLength={100}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="bg-surface2 text-text border-line min-w-64 flex-[2] border px-2 py-1.5 font-mono text-sm"
          placeholder="https://…/list.txt"
          aria-label="List address"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value.trim())}
        />
        <Button type="submit" disabled={!valid || busy}>
          Subscribe
        </Button>
      </div>
      <p className="text-muted text-xs">
        HTTPS only (plain HTTP only for a server on this computer). NoAd asks for access to that one host,
        then downloads and checks the list before using it.
      </p>
      {problem && (
        <p className="text-amber text-xs" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

function ImportFile({ act, busy }: { act: (run: () => Promise<ListUpdateSummary>) => void; busy: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <label className="text-text flex flex-wrap items-center gap-3 text-sm">
        <span>Import a list file</span>
        <input
          type="file"
          accept=".txt,.list,.hosts,.dat,text/plain"
          disabled={busy}
          data-testid="import-list-file"
          className="text-muted text-xs"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setProblem(null);
            if (file.size > 16 * 1024 * 1024) {
              setProblem('The file is larger than 16 MiB.');
              return;
            }
            void file.text().then(
              (text) =>
                act(() => rpc.call('lists.importCustom', { title: file.name.replace(/\.[^.]+$/, ''), text })),
              (err: unknown) => setProblem(errorText(err)),
            );
          }}
        />
      </label>
      <p className="text-muted text-xs">
        Filter lists or hosts files. An imported list does not update itself; import it again to refresh it.
      </p>
      {problem && (
        <p className="text-amber text-xs" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

function IntelligencePanel({ rows }: { rows: readonly ListRow[] }) {
  const [intel, setIntel] = useState<ListIntelligence | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = (id: string) => rows.find((r) => r.id === id)?.title ?? id;
  const run = () => {
    setRunning(true);
    setError(null);
    rpc
      .call('lists.intelligence')
      .then(setIntel, (e: unknown) => setError(errorText(e)))
      .finally(() => setRunning(false));
  };
  const top = intel?.lists[0]?.rules ?? 1;
  return (
    <Panel title="List analysis">
      <div className="flex flex-col gap-3" data-testid="list-analysis">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={running} onClick={run}>
            {running ? 'Analysing…' : intel ? 'Analyse again' : 'Analyse lists'}
          </Button>
          <span className="text-muted text-xs">
            Reads every list on this device: rules per list, overlap between lists, and anything worth a look.
            Nothing changes automatically.
          </span>
        </div>
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {intel && (
          <>
            <p className="text-muted text-xs">
              {formatCount(intel.totalUnique)} distinct rules across {intel.lists.length} lists ·{' '}
              {when(intel.computedAt)}
            </p>
            {intel.notAnalysed.length > 0 && (
              <p className="text-amber text-xs" data-testid="not-analysed">
                Not analysed: {intel.notAnalysed.map((n) => title(n.id)).join(', ')}. These lists have not
                been downloaded on this device yet (this build carries only their compiled rules); “Update all
                now” fetches them.
              </p>
            )}
            {intel.lists.length === 0 ? null : intel.warnings.length === 0 ? (
              <p className="text-lime text-sm">No warnings.</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-sm" data-testid="list-warnings">
                {intel.warnings.map((w, i) => (
                  <li key={`${w.code}-${i}`} className="flex gap-2">
                    <StatusDot tone={w.severity === 'warning' ? 'amber' : 'cyan'} />
                    <span className="text-text">{w.message}</span>
                  </li>
                ))}
              </ul>
            )}
            {intel.lists.length > 0 && (
              <table className="w-full text-xs">
                <caption className="text-muted mb-1 text-left">Which lists contribute the most rules</caption>
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 text-left font-normal">List</th>
                    <th className="py-1 text-right font-normal">Rules</th>
                    <th className="py-1 text-right font-normal">Only in this list</th>
                    <th className="py-1 text-right font-normal">Also elsewhere</th>
                    <th className="py-1 text-right font-normal">Ignored lines</th>
                  </tr>
                </thead>
                <tbody>
                  {intel.lists.map((l) => (
                    <tr key={l.id} className="border-line border-t">
                      <td className="py-1">
                        <div className="text-text">{title(l.id)}</div>
                        <div className="bg-surface2 mt-0.5 h-1">
                          <div className="bg-magenta h-1" style={{ width: `${(l.rules / top) * 100}%` }} />
                        </div>
                      </td>
                      <td className="text-text py-1 text-right font-mono">{formatCount(l.rules)}</td>
                      <td className="text-text py-1 text-right font-mono">{formatCount(l.unique)}</td>
                      <td className="text-muted py-1 text-right font-mono">
                        {formatCount(l.sharedWithOthers)}
                      </td>
                      <td className="text-muted py-1 text-right font-mono">{formatCount(l.dropped)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

export function ListsPage() {
  const [overview, setOverview] = useState<ListsOverview | null>(null);
  const [protection, setProtection] = useState<ProtectionState | null>(null);
  const [budget, setBudget] = useState<RuleBudget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{ tone: 'lime' | 'amber' | 'crimson'; text: string }[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const reload = useCallback(() => {
    rpc.call('lists.get').then(setOverview, (e: unknown) => setError(errorText(e)));
    rpc.call('protection.get').then(setProtection, () => undefined);
    rpc.call('lists.budget').then(setBudget, () => setBudget(null));
  }, []);
  useEffect(reload, [reload]);

  const act = useCallback((run: () => Promise<ListsOverview | ListUpdateSummary>) => {
    setBusy(true);
    setError(null);
    run()
      .then(
        (r) => {
          if ('results' in r) {
            setOverview(r.overview);
            setReport(summarize(r, r.overview.lists));
          } else {
            setOverview(r);
            setReport([]);
          }
          rpc.call('protection.get').then(setProtection, () => undefined);
          rpc.call('lists.budget').then(setBudget, () => setBudget(null));
        },
        (e: unknown) => setError(errorText(e)),
      )
      .finally(() => setBusy(false));
  }, []);

  const rows = overview?.lists ?? [];
  const match = (r: ListRow) =>
    (category === 'all' || (r.kind === 'custom' ? category === 'custom' : r.category === category)) &&
    (query === '' || `${r.title} ${r.id} ${r.url ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  const groups: { key: string; label: string; rows: ListRow[] }[] = [];
  for (const [key, label] of Object.entries(CATEGORY_LABEL)) {
    const inGroup = rows.filter(
      (r) => r.kind === 'catalog' && !isNoAdList(r.id) && r.category === key && match(r),
    );
    if (inGroup.length > 0) groups.push({ key, label, rows: inGroup });
  }
  const custom = rows.filter((r) => r.kind === 'custom' && match(r));
  const noad = rows.filter((r) => isNoAdList(r.id) && match(r));
  const mode = protection?.settings.mode ?? 'medium';
  const lastCheck = rows.reduce<number | null>(
    (m, r) => (r.lastCheckAt !== null && (m === null || r.lastCheckAt > m) ? r.lastCheckAt : m),
    null,
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Filter lists</h1>
        <p className="text-muted text-sm">
          The protection mode ({mode}) decides which bundled lists are used; you can turn single lists off and
          add your own.
        </p>
      </header>
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      <Panel title="Updates" accent="volt">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <Button
              disabled={busy || !overview}
              onClick={() => act(() => rpc.call('lists.update', {}))}
              data-testid="update-all"
            >
              {busy ? 'Working…' : 'Update all now'}
            </Button>
            {overview && (
              <label className="text-text flex items-center gap-2 text-sm">
                <Toggle
                  on={overview.autoUpdate}
                  label="Update lists automatically"
                  disabled={busy}
                  onChange={(enabled) => act(() => rpc.call('lists.setAutoUpdate', { enabled }))}
                />
                Update automatically
              </label>
            )}
            <span className="text-muted text-xs">Last check: {when(lastCheck)}</span>
          </div>
          <p className="text-muted text-xs">
            Each list is checked as often as it asks (between 12 hours and 14 days). A download that fails or
            looks wrong never replaces the version in use.
          </p>
          {report.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm" role="status" data-testid="update-report">
              {report.map((r, i) => (
                <li key={i} className="flex items-center gap-2">
                  <StatusDot tone={r.tone} />
                  <span className="text-text">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
      {budget && <BudgetPanel budget={budget} />}
      {noad.length > 0 && <NoAdListsPanel rows={noad} mode={mode} busy={busy} act={act} />}
      <div className="flex flex-wrap gap-2">
        <input
          className="bg-surface2 text-text border-line min-w-48 flex-1 border px-2 py-1.5 text-sm"
          placeholder="Search lists"
          aria-label="Search lists"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="bg-surface2 text-text border-line border px-2 py-1.5 text-sm"
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
          <option value="custom">Your lists</option>
        </select>
      </div>
      {groups.map((g) => (
        <Panel key={g.key} title={g.label}>
          <ul>
            {g.rows.map((r) => (
              <ListRowView key={r.id} row={r} mode={mode} busy={busy} act={act} />
            ))}
          </ul>
        </Panel>
      ))}
      {(category === 'all' || category === 'custom') && (
        <Panel title={`Your lists · ${rows.filter((r) => r.kind === 'custom').length} of 20`}>
          <div className="flex flex-col gap-4">
            {custom.length > 0 && (
              <ul data-testid="custom-lists">
                {custom.map((r) => (
                  <ListRowView key={r.id} row={r} mode={mode} busy={busy} act={act} />
                ))}
              </ul>
            )}
            <AddCustomList act={act} busy={busy} />
            <ImportFile act={act} busy={busy} />
          </div>
        </Panel>
      )}
      {category === 'all' && query === '' && <RecommendationsPanel act={act} busy={busy} />}
      {rows.length > 0 && <IntelligencePanel rows={rows} />}
    </div>
  );
}
