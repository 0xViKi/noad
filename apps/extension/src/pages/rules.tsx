/**
 * Dashboard Rules: "My filters", the rules you made with the element picker,
 * the logger or here. NoAd checks each rule before it saves it; scriptlet
 * rules are refused (they run only from trusted lists).
 */
import { useEffect, useState } from 'react';
import { Button, Panel } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RulesPage() {
  const [filters, setFilters] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    rpc.call('myFilters.get').then(
      (r) => setFilters(r.filters),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const run = (call: () => Promise<{ filters: string[] }>, after?: () => void) => {
    setBusy(true);
    setError(null);
    call()
      .then((r) => {
        setFilters(r.filters);
        after?.();
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const shown = filters?.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Rules</h1>
        <p className="text-muted text-sm">
          Your own rules (the “My filters” list). They apply in every protection mode.
        </p>
      </header>
      <Panel title="Add a rule">
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => rpc.call('myFilters.addRule', { filter: draft }),
              () => setDraft(''),
            );
          }}
        >
          <label className="text-muted text-xs" htmlFor="rule-input">
            One rule in Adblock Plus / uBlock Origin syntax, for example <code>||ads.example^</code> or{' '}
            <code>example.com##.banner</code>.
          </label>
          <div className="flex gap-2">
            <input
              id="rule-input"
              className="bg-surface2 border-line text-text min-w-0 flex-1 border px-2 py-1.5 font-mono text-sm"
              value={draft}
              maxLength={2048}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button type="submit" disabled={busy || draft.trim() === ''}>
              Add
            </Button>
          </div>
        </form>
        {error && (
          <p className="text-crimson mt-2 text-sm" role="alert">
            {error}
          </p>
        )}
      </Panel>
      <Panel title={`My filters${filters ? ` · ${filters.length}` : ''}`}>
        <div className="flex flex-col gap-3">
          {filters !== null && filters.length > 5 && (
            <input
              type="search"
              aria-label="Find a rule"
              placeholder="Find a rule"
              className="bg-surface2 border-line text-text border px-2 py-1.5 text-sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {filters === null && !error && <p className="text-muted text-sm">Loading…</p>}
          {filters?.length === 0 && (
            <p className="text-muted text-sm">
              None yet. Add one above, use Hide an element in the NoAd popup, or block a request from the
              logger.
            </p>
          )}
          {shown.length > 0 && (
            <ul className="flex flex-col" data-testid="my-filters">
              {shown.map((f) => (
                <li key={f} className="border-line flex items-center justify-between gap-3 border-b py-1.5">
                  <code className="text-text min-w-0 font-mono text-xs break-all">{f}</code>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => run(() => rpc.call('myFilters.remove', { filter: f }))}
                    aria-label={`Remove ${f}`}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}
