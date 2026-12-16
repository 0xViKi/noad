import { useState } from 'react';
import type { BackupImportItem, BackupImportPlan, BackupImportResult } from '@noad/shared-types';
import { Button, Panel, StatusDot } from '@noad/ui-components';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const STATUS: Record<
  BackupImportItem['status'],
  { tone: 'lime' | 'amber' | 'crimson' | 'muted'; label: string }
> = {
  imported: { tone: 'lime', label: 'Imported' },
  approximated: { tone: 'amber', label: 'Approximated' },
  unsupported: { tone: 'crimson', label: 'Not supported' },
  skipped: { tone: 'muted', label: 'Skipped' },
};

const AREA: Record<BackupImportItem['area'], string> = {
  lists: 'Lists',
  'custom-lists': 'Lists by address',
  rules: 'Your rules',
  'trusted-sites': 'Trusted sites',
  settings: 'Settings',
  'dynamic-filtering': 'Dynamic filtering',
  switches: 'Per-site switches',
};

function Report({ items }: { items: readonly BackupImportItem[] }) {
  const counts = { imported: 0, approximated: 0, unsupported: 0, skipped: 0 };
  for (const i of items) counts[i.status]++;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted text-xs" data-testid="import-counts">
        {counts.imported} imported · {counts.approximated} approximated · {counts.unsupported} not supported ·{' '}
        {counts.skipped} skipped
      </p>
      <table className="w-full text-xs" data-testid="import-report">
        <thead className="text-muted">
          <tr>
            <th className="py-1 text-left font-normal">Area</th>
            <th className="py-1 text-left font-normal">In the backup</th>
            <th className="py-1 text-left font-normal">Result</th>
            <th className="py-1 text-left font-normal">Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i, n) => (
            <tr key={n} className="border-line border-t align-top">
              <td className="text-muted py-1 pr-2 whitespace-nowrap">{AREA[i.area]}</td>
              <td className="text-text max-w-48 truncate py-1 pr-2 font-mono" title={i.source}>
                {i.source}
              </td>
              <td className="py-1 pr-2 whitespace-nowrap">
                <span className="flex items-center gap-1.5">
                  <StatusDot tone={STATUS[i.status].tone} />
                  {STATUS[i.status].label}
                </span>
              </td>
              <td className="text-text py-1">{i.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Check({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  return (
    <label className="text-text flex items-start gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

const MODE_LABEL = { light: 'Light', medium: 'Medium', strong: 'Strong' } as const;

/** uBlock Origin / AdGuard backup import: preview with a compatibility report, then apply what the user picks. */
export function BackupImport({ onApplied }: { onApplied: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [plan, setPlan] = useState<BackupImportPlan | null>(null);
  const [choose, setChoose] = useState({ lists: true, userRules: true, pausedSites: true });
  const [urls, setUrls] = useState<string[]>([]);
  const [result, setResult] = useState<BackupImportResult | null>(null);
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setText(null);
    setPlan(null);
    setResult(null);
    setUndone(false);
    setError(null);
  };

  const pick = (file: File) => {
    reset();
    if (file.size > 16 * 1024 * 1024) {
      setError('The file is larger than 16 MiB.');
      return;
    }
    setBusy(true);
    file
      .text()
      .then(async (t) => {
        const p = await rpc.call('backup.preview', { text: t });
        setText(t);
        setPlan(p);
        setUrls(p.customLists.map((l) => l.url));
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const apply = async () => {
    if (!plan || text === null) return;
    setBusy(true);
    setError(null);
    // Hosts NoAd may not download from yet: asked here, in the click (a page-only prompt).
    const missing = plan.customLists.filter((l) => urls.includes(l.url) && !l.allowed);
    if (missing.length > 0) {
      const origins = [...new Set(missing.map((l) => `${new URL(l.url).origin}/*`))];
      await api.permissions.request({ origins }).catch(() => false);
    }
    try {
      const r = await rpc.call('backup.apply', { text, choose: { ...choose, customLists: urls } });
      setResult(r);
      setPlan(null);
      onApplied();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!result) return;
    setBusy(true);
    try {
      await rpc.call('config.restore', { key: result.backupKey });
      setUndone(true);
      onApplied();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const check = (k: keyof typeof choose) => ({
    checked: choose[k],
    onChange: (on: boolean) => setChoose({ ...choose, [k]: on }),
  });

  return (
    <Panel title="Import from uBlock Origin or AdGuard">
      <div className="flex flex-col gap-4" data-testid="backup-import">
        <p className="text-muted text-sm">
          Choose a settings backup (uBlock Origin: Settings → Back up to file; AdGuard: Settings → Export
          settings). NoAd shows what it can carry over before changing anything, and saves your current setup
          so the import can be undone.
        </p>
        <input
          type="file"
          accept=".json,.txt,application/json"
          aria-label="uBlock Origin or AdGuard settings backup file"
          disabled={busy}
          data-testid="backup-file"
          className="text-muted text-xs"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) pick(f);
          }}
        />
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {plan && (
          <div className="flex flex-col gap-3" data-testid="import-preview">
            <p className="text-text text-sm">
              {plan.format === 'ublock-origin' ? 'uBlock Origin' : 'AdGuard'} backup
              {plan.sourceVersion ? ` (version ${plan.sourceVersion})` : ''}
              {plan.exportedAt ? `, saved ${new Date(plan.exportedAt).toLocaleString()}` : ''}.
            </p>
            <div className="flex flex-col gap-2">
              {plan.catalogLists.length > 0 && (
                <Check
                  {...check('lists')}
                  label={`Use the same bundled lists: ${MODE_LABEL[plan.mode]} mode${
                    plan.turnOff.length > 0 ? `, with ${plan.turnOff.length} of its lists turned off` : ''
                  }.`}
                />
              )}
              {plan.userRules && (
                <Check
                  {...check('userRules')}
                  label={`Import your ${plan.userRules.rules} rules as a list.`}
                />
              )}
              {plan.pausedSites.length > 0 && (
                <Check
                  {...check('pausedSites')}
                  label={`Pause NoAd on ${plan.pausedSites.length} trusted site(s): ${plan.pausedSites.join(', ')}.`}
                />
              )}
              {plan.customLists.map((l) => (
                <label key={l.url} className="text-text flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={urls.includes(l.url)}
                    onChange={(e) =>
                      setUrls(e.target.checked ? [...urls, l.url] : urls.filter((u) => u !== l.url))
                    }
                  />
                  <span>
                    Subscribe to {l.title}{' '}
                    <span className="text-muted font-mono text-xs">({new URL(l.url).host})</span>
                    {!l.allowed && (
                      <span className="text-amber text-xs"> · NoAd will ask for access to this host</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
            <Report items={plan.items} />
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => void apply()} data-testid="apply-import">
                Import
              </Button>
              <Button variant="secondary" disabled={busy} onClick={reset}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {result && (
          <div className="flex flex-col gap-3" data-testid="import-result">
            <p className={undone ? 'text-muted text-sm' : 'text-lime text-sm'}>
              {undone
                ? 'Import undone: your previous setup is back.'
                : 'Imported. Your previous setup was saved.'}
            </p>
            <Report items={result.items} />
            {!undone && (
              <Button variant="secondary" className="self-start" disabled={busy} onClick={() => void undo()}>
                Undo import
              </Button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
