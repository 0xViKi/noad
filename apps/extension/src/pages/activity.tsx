/**
 * Dashboard Activity: list updates, security warnings and settings changes,
 * newest first. Ordinary blocks are counted in Statistics, not listed here.
 */
import { useEffect, useState } from 'react';
import { ACTIVITY_MAX, type ActivityEntry, type ActivityKind } from '@noad/shared-types';
import { Button, Panel, StatusDot } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const KIND_LABEL: Record<ActivityKind, string> = {
  'list-update': 'List updates',
  'list-failure': 'List problems',
  'threat-blocked': 'Dangerous pages',
  'download-warning': 'Risky downloads',
  settings: 'Settings',
  protection: 'Protection',
};
const LEVEL = {
  info: { tone: 'cyan', label: 'Information' },
  warning: { tone: 'amber', label: 'Warning' },
  critical: { tone: 'crimson', label: 'Danger' },
} as const;

const day = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function ActivityPage() {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [kind, setKind] = useState<ActivityKind | 'all'>('all');
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    rpc.call('activity.read').then(setEntries, (e: unknown) => setError(errorText(e)));
  }, []);

  const shown = (entries ?? []).filter((e) => kind === 'all' || e.kind === kind);
  const groups: { day: string; items: ActivityEntry[] }[] = [];
  for (const e of shown) {
    const d = day(e.at);
    if (groups.at(-1)?.day !== d) groups.push({ day: d, items: [] });
    groups.at(-1)!.items.push(e);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Activity</h1>
        <p className="text-muted text-sm">
          What NoAd did that you may want to know later. Kept on this device, the last {ACTIVITY_MAX} events.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Show"
          className="bg-surface2 border-line text-text border px-2 py-1.5 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as ActivityKind | 'all')}
        >
          <option value="all">All activity</option>
          {(Object.keys(KIND_LABEL) as ActivityKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        {entries && entries.length > 0 && !confirm && (
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            Clear activity
          </Button>
        )}
        {confirm && (
          <span className="flex items-center gap-2 text-sm">
            <span className="text-text">Delete all activity?</span>
            <Button
              onClick={() =>
                void rpc
                  .call('activity.clear')
                  .then(() => setEntries([]))
                  .catch((e: unknown) => setError(errorText(e)))
                  .finally(() => setConfirm(false))
              }
            >
              Delete
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </span>
        )}
      </div>
      {entries === null && !error && <p className="noad-loading text-muted text-sm">Loading…</p>}
      {entries !== null && shown.length === 0 && (
        <Panel>
          <p className="text-muted text-sm" data-testid="activity-empty">
            Nothing yet. List updates, warnings and settings changes appear here.
          </p>
        </Panel>
      )}
      {groups.map((g) => (
        <Panel key={g.day} title={g.day}>
          <ul className="noad-feed flex flex-col" data-testid="activity-list">
            {g.items.map((e) => (
              <li key={e.id} className="border-line flex items-start gap-3 border-t py-2 first:border-t-0">
                <span className="mt-1.5" title={LEVEL[e.level].label}>
                  <StatusDot tone={LEVEL[e.level].tone} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-text text-sm">
                    <span className="sr-only">{LEVEL[e.level].label}: </span>
                    {e.title}
                  </span>
                  {e.detail && <span className="text-muted text-xs break-words">{e.detail}</span>}
                </div>
                <span className="text-muted shrink-0 font-mono text-[11px]">
                  {new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
