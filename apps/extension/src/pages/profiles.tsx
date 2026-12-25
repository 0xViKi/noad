/**
 * Dashboard Profiles section (P5.5b): protection profiles (the global setup,
 * applied by hand), Allowlist-only, and site profiles (named site settings).
 */
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import {
  MODES,
  type ProfilesView,
  type ProtectionState,
  type SitePolicyPatch,
  type SiteSettings,
  hostnameFromInput,
} from '@noad/shared-types';
import { Button, MODE_INFO, Panel, PowerSwitch } from '@noad/ui-components';
import { SiteSwitches } from './shared/site-settings.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The profile's settings with one switch changed. */
function withPatch(settings: SiteSettings, patch: SitePolicyPatch): SiteSettings {
  const next = { ...settings };
  for (const k of Object.keys(next) as (keyof SiteSettings)[]) {
    const val = patch[k];
    if (val !== undefined) next[k] = val;
  }
  return next;
}

const STARTER: SiteSettings = {
  scripts: false,
  images: false,
  frames: false,
  thirdParty: true,
  cosmetic: true,
};

function NameInput({
  label,
  testId,
  busy,
  action,
  onSubmit,
}: {
  label: string;
  testId: string;
  busy: boolean;
  action: string;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() !== '') {
          onSubmit(name.trim());
          setName('');
        }
      }}
    >
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
        <span className="text-muted">{label}</span>
        <input
          className="bg-surface2 border-line text-text border px-2 py-1.5"
          value={name}
          maxLength={60}
          data-testid={testId}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={busy || name.trim() === ''} data-testid={`${testId}-save`}>
        {action}
      </Button>
    </form>
  );
}

function RowActions({
  id,
  name,
  busy,
  run,
  extra,
}: {
  id: string;
  name: string;
  busy: boolean;
  run: (f: () => Promise<ProfilesView>) => void;
  extra?: ReactNode;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const link = 'text-accent text-xs underline-offset-2 hover:underline disabled:opacity-50';
  if (renaming !== null) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (renaming.trim() !== '') run(() => rpc.call('profiles.rename', { id, name: renaming.trim() }));
          setRenaming(null);
        }}
      >
        <input
          className="bg-surface2 border-line text-text w-40 border px-2 py-1 text-sm"
          value={renaming}
          maxLength={60}
          aria-label={`New name for ${name}`}
          autoFocus
          onChange={(e) => setRenaming(e.target.value)}
        />
        <button type="submit" className={link}>
          Save
        </button>
      </form>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-3">
      {extra}
      <button type="button" className={link} disabled={busy} onClick={() => setRenaming(name)}>
        Rename
      </button>
      <button
        type="button"
        className={link}
        disabled={busy}
        onClick={() => run(() => rpc.call('profiles.duplicate', { id }))}
      >
        Duplicate
      </button>
      <button
        type="button"
        className="text-crimson text-xs underline-offset-2 hover:underline disabled:opacity-50"
        disabled={busy}
        onClick={() => {
          if (window.confirm(`Delete the profile "${name}"?`)) run(() => rpc.call('profiles.delete', { id }));
        }}
      >
        Delete
      </button>
    </span>
  );
}

function setupText(view: ProfilesView, id: string): string {
  const p = view.protection.find((x) => x.id === id);
  if (!p) return '';
  const s = p.setup;
  const parts = [MODE_INFO[s.mode].label];
  if (s.disabledLists.length > 0) parts.push(`${s.disabledLists.length} list(s) off`);
  if (s.customLists.length > 0) parts.push(`${s.customLists.length} custom list(s)`);
  if (s.allowlistOnly.enabled) parts.push(`Allowlist-only (${s.allowlistOnly.hosts.length} trusted)`);
  return parts.join(' · ');
}

function AllowlistOnlyPanel({
  state,
  busy,
  onChange,
}: {
  state: ProtectionState;
  busy: boolean;
  onChange: (patch: { enabled?: boolean; hosts?: string[] }) => void;
}) {
  const cur = state.settings.allowlistOnly ?? { enabled: false, hosts: [] };
  const [text, setText] = useState(cur.hosts.join('\n'));
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
  const hosts = lines.map(hostnameFromInput);
  const bad = lines.filter((_, i) => hosts[i] === null);
  const valid = [...new Set(hosts.filter((h): h is string => h !== null))].sort();
  const dirty = valid.join('\n') !== [...cur.hosts].sort().join('\n');
  return (
    <Panel title="Allowlist-only" accent={cur.enabled ? 'amber' : 'line'}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted text-sm">
            Block every request to another site (third-party), except to the trusted hosts below. Strict: many
            sites load their images, fonts or videos from other hosts. A paused site is not affected.
          </p>
          <PowerSwitch
            on={cur.enabled}
            disabled={busy || !state.settings.enabled}
            label={cur.enabled ? 'Turn Allowlist-only off' : 'Turn Allowlist-only on'}
            onChange={(enabled) => onChange({ enabled })}
          />
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Trusted hosts, one per line (subdomains included)</span>
          <textarea
            className="bg-surface2 border-line text-text h-28 border px-2 py-1.5 font-mono text-xs"
            value={text}
            data-testid="trusted-hosts"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {bad.length > 0 && (
          <p className="text-crimson text-xs">Not site names: {bad.slice(0, 5).join(', ')}</p>
        )}
        <Button
          className="self-start"
          disabled={busy || !dirty || bad.length > 0}
          data-testid="trusted-hosts-save"
          onClick={() => onChange({ hosts: valid })}
        >
          Save trusted hosts
        </Button>
      </div>
    </Panel>
  );
}

function SiteProfiles({
  view,
  busy,
  run,
}: {
  view: ProfilesView;
  busy: boolean;
  run: (f: () => Promise<ProfilesView>) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Panel title={`Site profiles · ${view.site.length}`}>
      <div className="flex flex-col gap-4">
        <p className="text-muted text-sm">
          A site profile is a named set of site settings. Give it to sites in the Sites section or the toolbar
          popup; changing the profile changes every site that uses it.
        </p>
        {view.site.length > 0 && (
          <ul className="flex flex-col" data-testid="site-profiles">
            {view.site.map((p) => (
              <li
                key={p.id}
                className="border-line border-t py-2 first:border-t-0"
                data-testid="site-profile"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-text text-sm font-semibold">{p.name}</p>
                    <p className="text-muted text-xs">
                      {p.hosts.length === 0 ? 'No sites use it' : `Used by ${p.hosts.join(', ')}`}
                    </p>
                  </div>
                  <RowActions
                    id={p.id}
                    name={p.name}
                    busy={busy}
                    run={run}
                    extra={
                      <button
                        type="button"
                        className="text-accent text-xs underline-offset-2 hover:underline"
                        onClick={() => setEditing(editing === p.id ? null : p.id)}
                      >
                        {editing === p.id ? 'Done' : 'Edit'}
                      </button>
                    }
                  />
                </div>
                {editing === p.id && (
                  <div className="border-line mt-2 border-t pt-3">
                    <SiteSwitches
                      policy={{ host: p.name, deny: false, ...p.settings }}
                      disabled={busy}
                      testPrefix="profile"
                      onChange={(patch) =>
                        run(() =>
                          rpc.call('profiles.saveSite', {
                            id: p.id,
                            name: p.name,
                            settings: withPatch(p.settings, patch),
                          }),
                        )
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <NameInput
          label="New site profile (starts with: block third-party requests)"
          testId="new-site-profile"
          action="Create"
          busy={busy}
          onSubmit={(name) => run(() => rpc.call('profiles.saveSite', { name, settings: STARTER }))}
        />
      </div>
    </Panel>
  );
}

export function ProfilesPage() {
  const [view, setView] = useState<ProfilesView | null>(null);
  const [state, setState] = useState<ProtectionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const [v, s] = await Promise.all([rpc.call('profiles.get'), rpc.call('protection.get')]);
    setView(v);
    setState(s);
  }, []);

  useEffect(() => {
    Promise.all([rpc.call('profiles.get'), rpc.call('protection.get')]).then(
      ([v, s]) => {
        setView(v);
        setState(s);
      },
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const run = useCallback(
    <T,>(f: () => Promise<T>, done?: string | ((result: T) => string)) => {
      setBusy(true);
      f()
        .then(async (result) => {
          await reload();
          setError(null);
          setNote(typeof done === 'function' ? done(result) : (done ?? null));
        })
        .catch((e: unknown) => setError(errorText(e)))
        .finally(() => setBusy(false));
    },
    [reload],
  );

  if (!view || !state) {
    return error ? (
      <p className="text-crimson text-sm">{error}</p>
    ) : (
      <p className="noad-loading text-muted text-sm">Loading…</p>
    );
  }
  const active = view.protection.find((p) => p.id === view.active);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Profiles</h1>
        <p className="text-muted text-sm">
          A protection profile saves your mode, filter lists and Allowlist-only, for every site. NoAd never
          switches it by itself.
        </p>
      </header>
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      {note && (
        <Panel accent="lime">
          <p className="text-sm" role="status">
            {note}
          </p>
        </Panel>
      )}
      <Panel title={`Protection profiles · ${view.protection.length}`}>
        <div className="flex flex-col gap-4">
          <p className="text-sm" data-testid="active-profile">
            <span className="text-muted">In use: </span>
            {active ? (
              <span className="text-text font-semibold">
                {active.name}
                {view.modified && <span className="text-amber font-normal"> (changed since applied)</span>}
              </span>
            ) : (
              <span className="text-text">no saved profile</span>
            )}
            <span className="text-muted">
              {' '}
              · {MODE_INFO[view.current.mode].label}
              {view.current.allowlistOnly.enabled ? ' · Allowlist-only' : ''}
            </span>
          </p>
          {view.protection.length > 0 && (
            <ul className="flex flex-col" data-testid="protection-profiles">
              {view.protection.map((p) => (
                <li
                  key={p.id}
                  className="border-line flex flex-wrap items-center justify-between gap-3 border-t py-2 first:border-t-0"
                  data-testid="protection-profile"
                >
                  <div className="min-w-0">
                    <p className="text-text text-sm font-semibold">
                      {p.name}
                      {p.id === view.active && (
                        <span className="text-lime text-xs font-normal"> · active</span>
                      )}
                    </p>
                    <p className="text-muted text-xs">{setupText(view, p.id)}</p>
                  </div>
                  <RowActions
                    id={p.id}
                    name={p.name}
                    busy={busy}
                    run={run}
                    extra={
                      <>
                        <Button
                          variant={p.id === view.active && !view.modified ? 'secondary' : 'primary'}
                          disabled={busy}
                          data-testid="apply-profile"
                          onClick={() =>
                            run(
                              () => rpc.call('profiles.applyProtection', { id: p.id }),
                              `Applied "${p.name}".`,
                            )
                          }
                        >
                          Apply
                        </Button>
                        {p.id === view.active && view.modified && (
                          <button
                            type="button"
                            className="text-accent text-xs underline-offset-2 hover:underline"
                            disabled={busy}
                            onClick={() =>
                              run(() => rpc.call('profiles.saveProtection', { id: p.id, name: p.name }))
                            }
                          >
                            Save changes to it
                          </button>
                        )}
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          <NameInput
            label="Save the current setup as a new profile"
            testId="new-protection-profile"
            action="Save"
            busy={busy}
            onSubmit={(name) => run(() => rpc.call('profiles.saveProtection', { name }))}
          />
          <p className="text-muted text-xs">
            Modes: {MODES.map((m) => MODE_INFO[m].label).join(', ')}. Lists you turn off in Filter lists, and
            custom lists you turn on, are part of the setup.
          </p>
        </div>
      </Panel>
      <AllowlistOnlyPanel
        key={(state.settings.allowlistOnly?.hosts ?? []).join(',')}
        state={state}
        busy={busy}
        onChange={(patch) => run(() => rpc.call('protection.allowlistOnly', patch))}
      />
      <SiteProfiles view={view} busy={busy} run={run} />
      <Panel title="Export and import">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            disabled={busy}
            data-testid="profiles-export"
            onClick={() =>
              void rpc.call('profiles.export').then(
                ({ text }) => {
                  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'noad-profiles.json';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                },
                (e: unknown) => setError(errorText(e)),
              )
            }
          >
            Export profiles (JSON)
          </Button>
          <label className="text-accent cursor-pointer text-sm underline-offset-2 hover:underline">
            Import profiles…
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              data-testid="profiles-import"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                run(
                  async () => rpc.call('profiles.import', { text: await file.text() }),
                  (r) => `Imported ${r.imported} profile(s). Nothing was applied.`,
                );
              }}
            />
          </label>
        </div>
        <p className="text-muted mt-2 text-xs">
          The file holds profile names and settings only: no sites, no browsing data. Imported profiles get
          new names when one is taken.
        </p>
      </Panel>
    </div>
  );
}
