/**
 * Dashboard Import/Export: a full NoAd backup file (settings plus lists that
 * cannot be downloaded again), restore points NoAd saved before bulk
 * changes, and the uBlock Origin / AdGuard import.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  MAX_NOAD_BACKUP_CHARS,
  type NoadBackup,
  type NoadBackupImportResult,
  parseNoadBackup,
} from '@noad/shared-types';
import { Button, Panel } from '@noad/ui-components';
import { BackupImport } from './backup-import.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Saves text as a file through a temporary object URL. */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const stamp = (t: number) => new Date(t).toISOString().slice(0, 10);

function NoadBackupPanel({ onChanged }: { onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ text: string; file: NoadBackup } | null>(null);
  const [result, setResult] = useState<NoadBackupImportResult | null>(null);
  const [undone, setUndone] = useState(false);

  const exportFile = () => {
    setBusy(true);
    setError(null);
    rpc
      .call('backup.export')
      .then((file) => download(`noad-backup-${stamp(file.exportedAt)}.json`, JSON.stringify(file, null, 2)))
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const pick = (f: File) => {
    setError(null);
    setResult(null);
    setPending(null);
    setUndone(false);
    if (f.size > MAX_NOAD_BACKUP_CHARS) {
      setError('The file is larger than 20 MiB.');
      return;
    }
    f.text()
      .then((text) => {
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          throw new Error('This file is not a NoAd backup (not JSON).');
        }
        const file = parseNoadBackup(raw);
        if (!file) throw new Error('This file is not a NoAd backup, or it is damaged.');
        setPending({ text, file });
      })
      .catch((e: unknown) => setError(errorText(e)));
  };

  const apply = () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    rpc
      .call('backup.import', { text: pending.text })
      .then((r) => {
        setResult(r);
        setPending(null);
        onChanged();
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const undo = () => {
    if (!result) return;
    setBusy(true);
    rpc
      .call('config.restore', { key: result.backupKey })
      .then(() => {
        setUndone(true);
        onChanged();
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Panel title="NoAd backup">
      <div className="flex flex-col gap-4">
        <p className="text-muted text-sm">
          One file with all your settings: mode, lists, site settings, profiles, privacy and reader
          preferences, your rules, and lists you imported from files. Statistics and the logger are not
          included.
        </p>
        <div>
          <Button onClick={exportFile} disabled={busy}>
            Export to a file
          </Button>
        </div>
        <div className="border-line flex flex-col gap-2 border-t pt-4">
          <label className="text-text text-sm" htmlFor="noad-backup-file">
            Import a NoAd backup
          </label>
          <input
            id="noad-backup-file"
            type="file"
            accept=".json,application/json"
            disabled={busy}
            data-testid="noad-backup-file"
            className="text-muted text-xs"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) pick(f);
            }}
          />
        </div>
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {pending && (
          <div className="bg-surface2 flex flex-col gap-3 p-3" data-testid="noad-backup-preview">
            <p className="text-text text-sm">
              Backup from {new Date(pending.file.exportedAt).toLocaleString()}
              {pending.file.app ? ` (NoAd ${pending.file.app})` : ''}, with {pending.file.localLists.length}{' '}
              list{pending.file.localLists.length === 1 ? '' : 's'} from files.
            </p>
            <p className="text-muted text-xs">
              It replaces all your current settings. NoAd saves the current ones first, so you can undo this.
            </p>
            <div className="flex gap-2">
              <Button onClick={apply} disabled={busy} data-testid="noad-backup-apply">
                Replace my settings
              </Button>
              <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {result && (
          <div className="flex flex-col gap-2" data-testid="noad-backup-result" role="status">
            <p className="text-text text-sm">
              {undone
                ? 'Import undone. Your previous settings are back.'
                : 'Imported. Your previous settings were saved.'}
            </p>
            {!undone && result.problems.length > 0 && (
              <ul className="text-amber list-disc pl-5 text-xs">
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            {!undone && (
              <div>
                <Button variant="secondary" onClick={undo} disabled={busy}>
                  Undo import
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function RestorePoints({ rev, onChanged }: { rev: number; onChanged: () => void }) {
  const [points, setPoints] = useState<{ key: string; savedAt: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    rpc.call('config.backups').then(setPoints, () => setPoints([]));
  }, [rev]);
  const restore = (key: string) => {
    setBusy(true);
    rpc
      .call('config.restore', { key })
      .then(() => {
        setMessage('Restored. The settings it replaced were saved as a new restore point.');
        onChanged();
      })
      .catch((e: unknown) => setMessage(errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Panel title={`Restore points${points ? ` · ${points.length}` : ''}`}>
      <div className="flex flex-col gap-3">
        <p className="text-muted text-sm">
          NoAd saves your settings before an import, a restore, or a repair of damaged settings.
        </p>
        {points?.length === 0 && <p className="text-muted text-sm">None yet.</p>}
        {points && points.length > 0 && (
          <ul className="flex flex-col" data-testid="restore-points">
            {points.map((p) => (
              <li key={p.key} className="border-line flex items-center justify-between gap-3 border-b py-1.5">
                <span className="text-text text-sm">
                  {p.savedAt ? new Date(p.savedAt).toLocaleString() : 'Unknown date'}
                </span>
                <Button variant="secondary" disabled={busy} onClick={() => restore(p.key)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
        {message && (
          <p className="text-text text-sm" role="status">
            {message}
          </p>
        )}
      </div>
    </Panel>
  );
}

export function ImportExportPage() {
  const [rev, setRev] = useState(0);
  const changed = useCallback(() => setRev((r) => r + 1), []);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Import/Export</h1>
        <p className="text-muted text-sm">
          Files stay on your device. NoAd sends nothing anywhere. Profiles also have their own export in
          Profiles.
        </p>
      </header>
      <NoadBackupPanel onChanged={changed} />
      <RestorePoints rev={rev} onChanged={changed} />
      <BackupImport onApplied={changed} />
    </div>
  );
}
