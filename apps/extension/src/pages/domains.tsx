/**
 * Dashboard → Blocked domains: block a domain (and its subdomains) as an ad,
 * privacy or malware domain; see, change, remove, import and export the list.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DOMAIN_KINDS, type DomainKind, type MyDomainsChange, type MyDomainsView } from '@noad/shared-types';
import { Button, Panel } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const KIND_INFO: Record<DomainKind, { label: string; does: string }> = {
  ads: { label: 'Ads', does: 'Requests from every site and pop-ups to it are blocked. Counted as ads.' },
  privacy: {
    label: 'Privacy',
    does: 'Requests from every site and pop-ups to it are blocked. Counted as trackers.',
  },
  malware: {
    label: 'Malware',
    does: 'Requests, pop-ups and opening it are blocked; opening it shows NoAd’s warning page. Counted as threats.',
  },
};

function KindPicker({
  value,
  onChange,
  name,
}: {
  value: DomainKind;
  onChange: (k: DomainKind) => void;
  name: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-muted mb-1 text-sm">Type</legend>
      {DOMAIN_KINDS.map((k) => (
        <label key={k} className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name={name}
            className="mt-1"
            checked={value === k}
            data-testid={`${name}-${k}`}
            onChange={() => onChange(k)}
          />
          <span>
            <span className="text-text">{KIND_INFO[k].label}</span>
            <span className="text-muted block text-xs">{KIND_INFO[k].does}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Refused({ change }: { change: MyDomainsChange | null }) {
  if (change === null || change.refused.length === 0) return null;
  return (
    <ul className="text-crimson flex flex-col gap-0.5 text-xs" data-testid="domains-refused">
      {change.refused.slice(0, 10).map((r) => (
        <li key={r.input}>
          <span className="font-mono">{r.input}</span>: {r.reason}
        </li>
      ))}
      {change.refused.length > 10 && <li>…and {change.refused.length - 10} more.</li>}
    </ul>
  );
}

function exportText(view: MyDomainsView): string {
  const lines = ['! NoAd blocked domains (one per line; import them per type)'];
  for (const k of DOMAIN_KINDS) {
    const ds = view.domains.filter((d) => d.kind === k).map((d) => d.domain);
    if (ds.length > 0) lines.push('', `! ${KIND_INFO[k].label}`, ...ds);
  }
  return `${lines.join('\n')}\n`;
}

export function DomainsPage() {
  const [view, setView] = useState<MyDomainsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [kind, setKind] = useState<DomainKind>('ads');
  const [importKind, setImportKind] = useState<DomainKind>('ads');
  const [importText, setImportText] = useState('');
  const [change, setChange] = useState<MyDomainsChange | null>(null);
  const [filter, setFilter] = useState('');

  const load = useCallback(() => {
    rpc.call('myDomains.get').then(setView, (e: unknown) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  const run = (p: Promise<MyDomainsChange>, after?: () => void) => {
    setBusy(true);
    setError(null);
    p.then(
      (c) => {
        setView(c.view);
        setChange(c);
        after?.();
      },
      (e: unknown) => setError(errorText(e)),
    ).finally(() => setBusy(false));
  };

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (view?.domains ?? []).filter((d) => f === '' || d.domain.includes(f));
  }, [view, filter]);

  return (
    <div className="flex flex-col gap-5" data-testid="domains-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">
          Blocked domains
        </h1>
        <p className="text-muted text-sm">
          Domains you block yourself, with their subdomains. They apply in every mode, also where the filter
          lists do not know them.
        </p>
      </header>
      <Panel title="Block a domain">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim() !== '')
              run(rpc.call('myDomains.add', { domains: [input], kind }), () => setInput(''));
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Domain or web address (its subdomains are blocked too)</span>
            <input
              className="bg-surface2 border-line text-text border px-2 py-1.5 font-mono"
              value={input}
              placeholder="ads.example.com"
              data-testid="domain-input"
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          <KindPicker value={kind} onChange={setKind} name="domain-kind" />
          <div>
            <Button type="submit" disabled={busy || input.trim() === ''} data-testid="domain-add">
              Block
            </Button>
          </div>
          <Refused change={change} />
          <p className="text-muted text-xs">
            Blocks apply on every site and in every mode, also when the lists do not know the domain. A paused
            site is not filtered. To let a blocked domain through on one site, add an exception in My filters
            (<span className="font-mono">@@||domain^$domain=site</span>).
          </p>
        </form>
      </Panel>

      <Panel title={`Your blocked domains (${view?.domains.length ?? 0} of ${view?.max ?? 0})`}>
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {view !== null && view.domains.length === 0 && (
          <p className="text-muted text-sm" data-testid="domains-empty">
            No domains yet.
          </p>
        )}
        {view !== null && view.domains.length > 0 && (
          <div className="flex flex-col gap-2">
            <input
              className="bg-surface2 border-line text-text border px-2 py-1 text-sm"
              placeholder="Search"
              aria-label="Search blocked domains"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <table className="w-full text-sm" data-testid="domains-table">
              <thead>
                <tr className="text-muted text-left text-xs">
                  <th className="py-1 font-normal">Domain</th>
                  <th className="py-1 font-normal">Type</th>
                  <th className="py-1" />
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 500).map((d) => (
                  <tr key={d.domain} className="border-line border-t" data-testid="domain-row">
                    <td className="py-1.5 font-mono break-all">{d.domain}</td>
                    <td className="py-1.5">
                      <select
                        className="border-line bg-surface2 text-text border px-1 py-0.5 text-xs"
                        aria-label={`Type of ${d.domain}`}
                        value={d.kind}
                        disabled={busy}
                        onChange={(e) =>
                          run(
                            rpc.call('myDomains.add', {
                              domains: [d.domain],
                              kind: e.target.value as DomainKind,
                            }),
                          )
                        }
                      >
                        {DOMAIN_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {KIND_INFO[k].label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 text-right">
                      <Button
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Unblock ${d.domain}`}
                        onClick={() => run(rpc.call('myDomains.remove', { domain: d.domain }))}
                      >
                        Unblock
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 500 && (
              <p className="text-muted text-xs">Showing 500 of {shown.length}: search to narrow.</p>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Import and export">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">
              Domains, one per line. Hosts files (<span className="font-mono">0.0.0.0 ads.example</span>) and{' '}
              <span className="font-mono">||ads.example^</span> rules work too; comments are skipped.
            </span>
            <textarea
              className="bg-surface2 border-line text-text h-28 border px-2 py-1.5 font-mono text-xs"
              value={importText}
              data-testid="domains-import-text"
              onChange={(e) => setImportText(e.target.value)}
            />
          </label>
          <label className="text-sm">
            <span className="text-muted mr-2">Or a file</span>
            <input
              type="file"
              accept=".txt,text/plain"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void f.text().then(setImportText);
              }}
            />
          </label>
          <KindPicker value={importKind} onChange={setImportKind} name="import-kind" />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || importText.trim() === ''}
              data-testid="domains-import"
              onClick={() =>
                run(rpc.call('myDomains.import', { text: importText, kind: importKind }), () =>
                  setImportText(''),
                )
              }
            >
              Import
            </Button>
            <Button
              variant="secondary"
              disabled={!view || view.domains.length === 0}
              onClick={() => {
                if (!view) return;
                const url = URL.createObjectURL(new Blob([exportText(view)], { type: 'text/plain' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = 'noad-blocked-domains.txt';
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Export
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
