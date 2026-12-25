/**
 * Dashboard Sites section: the allowlist (paused sites), the denylist and
 * each site's own settings (tier 2 of ARCHITECTURE §5.4).
 */
import { useCallback, useEffect, useState } from 'react';
import {
  MODES,
  type ProtectionMode,
  type ProtectionState,
  type SitePolicy,
  type SiteProfile,
  type SitePolicyPatch,
  defaultSitePolicy,
  hostnameFromInput,
} from '@noad/shared-types';
import { Button, MODE_INFO, Panel, PowerSwitch } from '@noad/ui-components';
import { ProfilePicker, SITE_SETTINGS, SiteSwitches, scopeNote, untilText } from './shared/site-settings.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function profileName(profiles: SiteProfile[], p: SitePolicy): string | null {
  const prof = profiles.find((x) => x.id === p.profile);
  return prof ? `Site profile: ${prof.name}${p.deny ? ' · denylisted' : ''}` : null;
}

function summary(p: SitePolicy): string {
  const parts = SITE_SETTINGS.filter((s) => (s.blocks ? p[s.key] : !p[s.key])).map((s) =>
    s.blocks ? s.label.replace(/^Block /, '') : 'no cosmetic filtering',
  );
  const blocks =
    parts.length > 0 ? `Blocks ${parts.join(', ')}`.replace('Blocks no cosmetic', 'No cosmetic') : '';
  const mode = p.mode === undefined ? '' : `Mode: ${MODE_INFO[p.mode].label}`;
  return [mode, blocks].filter(Boolean).join(' · ');
}

/** A site's own protection mode, or the global one. */
function SiteModePicker({
  policy,
  busy,
  onChange,
}: {
  policy: SitePolicy;
  busy: boolean;
  onChange: (patch: SitePolicyPatch) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3" data-testid="dash-site-mode">
      <span>
        <span className="text-text block text-sm">Protection mode</span>
        <span className="text-muted block text-xs">
          This site and its subdomains. On Chromium Standard it changes element hiding, scriptlets and the
          Aggressive third-party block; network lists follow the global mode.
        </span>
      </span>
      <select
        className="border-line bg-surface2 text-text border px-2 py-1 text-sm"
        disabled={busy}
        value={policy.mode ?? ''}
        onChange={(e) =>
          onChange({ mode: e.target.value === '' ? null : (e.target.value as ProtectionMode) })
        }
      >
        <option value="">Global mode</option>
        {MODES.map((m) => (
          <option key={m} value={m}>
            {MODE_INFO[m].label}
          </option>
        ))}
      </select>
    </label>
  );
}

function AddSite({
  busy,
  onAdd,
}: {
  busy: boolean;
  onAdd: (host: string, kind: 'pause' | 'deny' | 'edit') => void;
}) {
  const [text, setText] = useState('');
  const host = hostnameFromInput(text);
  const invalid = text.trim() !== '' && host === null;
  return (
    <Panel title="Add a site">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (host) onAdd(host, 'edit');
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Site (covers its subdomains)</span>
          <input
            className="bg-surface2 border-line text-text border px-2 py-1.5 font-mono"
            value={text}
            placeholder="example.com"
            data-testid="site-input"
            aria-invalid={invalid}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {invalid && <p className="text-crimson text-xs">Not a site name.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !host} data-testid="site-add-edit">
            Site settings
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !host}
            data-testid="site-add-pause"
            onClick={() => host && onAdd(host, 'pause')}
          >
            Allowlist (pause NoAd)
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !host}
            data-testid="site-add-deny"
            onClick={() => host && onAdd(host, 'deny')}
          >
            Denylist (block the site)
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function SiteEditor({
  policy,
  profiles,
  busy,
  onChange,
  onAssign,
  onReset,
  onClose,
}: {
  policy: SitePolicy;
  profiles: SiteProfile[];
  busy: boolean;
  onChange: (patch: SitePolicyPatch) => void;
  onAssign: (id: string | null) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const profile = profiles.find((p) => p.id === policy.profile);
  return (
    <div className="border-line mt-2 flex flex-col gap-3 border-t pt-3" data-testid="site-editor">
      <ProfilePicker
        policy={policy}
        profiles={profiles}
        busy={busy}
        onAssign={onAssign}
        testId="dash-site-profile"
      />
      <SiteModePicker policy={policy} busy={busy} onChange={onChange} />
      <SiteSwitches
        policy={profile ? { ...policy, ...profile.settings } : policy}
        disabled={busy || profile !== undefined}
        onChange={onChange}
        testPrefix="dash-site"
      />
      <div className="flex items-center justify-between gap-3" data-testid="dash-site-deny">
        <div>
          <p className="text-text text-sm">Denylist</p>
          <p className="text-muted text-xs">
            Block the site itself, as a page and wherever other pages load it.
          </p>
        </div>
        <PowerSwitch
          size="sm"
          on={policy.deny}
          disabled={busy}
          label={`Block ${policy.host}`}
          onChange={(deny) => onChange({ deny })}
        />
      </div>
      <div className="flex gap-3 text-xs">
        <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={onClose}>
          Done
        </button>
        <button
          type="button"
          disabled={busy}
          className="text-crimson underline-offset-2 hover:underline disabled:opacity-50"
          data-testid="dash-site-reset"
          onClick={onReset}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}

export function SitesPage() {
  const [state, setState] = useState<ProtectionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const [profiles, setProfiles] = useState<SiteProfile[]>([]);

  useEffect(() => {
    rpc.call('protection.get').then(setState, (e: unknown) => setError(errorText(e)));
    rpc.call('profiles.get').then(
      (v) => setProfiles(v.site),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const change = useCallback((run: () => Promise<unknown>) => {
    setBusy(true);
    run()
      .then(() => rpc.call('protection.get'))
      .then(
        (s) => {
          setState(s);
          setError(null);
        },
        (e: unknown) => setError(errorText(e)),
      )
      .finally(() => setBusy(false));
  }, []);

  if (!state) {
    return error ? (
      <p className="text-crimson text-sm">{error}</p>
    ) : (
      <p className="noad-loading text-muted text-sm">Loading…</p>
    );
  }
  const sites = state.settings.sites ?? [];
  const paused = state.settings.pausedSites;
  const denied = sites.filter((p) => p.deny);
  const custom = sites.filter((p) => !p.deny || summary(p) !== '');
  // A site being edited that has no settings yet (all defaults) still shows.
  const editingNew = editing !== null && !sites.some((p) => p.host === editing);
  const rows = editingNew ? [...custom, defaultSitePolicy(editing)] : custom;
  const note = scopeNote(state.siteScope);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Sites</h1>
        <p className="text-muted text-sm">
          A site’s own settings come before your filter lists and rules. A paused site gets no filtering at
          all.
        </p>
      </header>
      {error && (
        <Panel accent="crimson">
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        </Panel>
      )}
      {!state.settings.enabled && (
        <Panel accent="amber">
          <p className="text-sm">Protection is off everywhere: site settings wait until you turn it on.</p>
        </Panel>
      )}
      {note && (
        <Panel accent="amber">
          <p className="text-sm">{note}</p>
        </Panel>
      )}
      <AddSite
        busy={busy}
        onAdd={(host, kind) => {
          if (kind === 'edit') setEditing(host);
          else if (kind === 'pause')
            change(() => rpc.call('protection.pauseSite', { hostname: host, paused: true }));
          else change(() => rpc.call('sites.set', { host, patch: { deny: true } }));
        }}
      />
      <Panel title={`Site settings · ${rows.length}`}>
        {rows.length === 0 ? (
          <p className="text-muted text-sm">
            No site has its own settings. Add one above or from the toolbar popup.
          </p>
        ) : (
          <ul className="flex flex-col" data-testid="site-policies">
            {rows.map((p) => (
              <li
                key={p.host}
                className="border-line border-t py-2 first:border-t-0"
                data-testid="site-policy"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-text truncate font-mono text-sm">{p.host}</p>
                    <p className="text-muted text-xs">
                      {profileName(profiles, p) ?? (summary(p) || 'Defaults (nothing changed yet)')}
                    </p>
                  </div>
                  {editing !== p.host && (
                    <button
                      type="button"
                      className="text-accent text-xs underline-offset-2 hover:underline"
                      onClick={() => setEditing(p.host)}
                    >
                      Edit
                    </button>
                  )}
                </div>
                {editing === p.host && (
                  <SiteEditor
                    policy={p}
                    profiles={profiles}
                    busy={busy}
                    onAssign={(id) => change(() => rpc.call('profiles.assign', { host: p.host, id }))}
                    onClose={() => setEditing(null)}
                    onChange={(patch) => change(() => rpc.call('sites.set', { host: p.host, patch }))}
                    onReset={() => {
                      setEditing(null);
                      change(() => rpc.call('sites.reset', { host: p.host }));
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={`Allowlist · paused · ${paused.length}`}>
          {paused.length === 0 ? (
            <p className="text-muted text-sm">No sites paused.</p>
          ) : (
            <ul className="flex max-h-72 flex-col overflow-auto" data-testid="allowlist">
              {paused.map((hostname) => {
                const until = state.settings.pauseUntil?.[hostname];
                return (
                  <li
                    key={hostname}
                    className="border-line flex items-center justify-between gap-3 border-t py-1.5 first:border-t-0"
                  >
                    <span className="min-w-0">
                      <span className="text-text block truncate font-mono text-sm">{hostname}</span>
                      {until !== undefined && (
                        <span className="text-amber text-xs">ends in about {untilText(until, now)}</span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      className="text-accent text-xs underline-offset-2 hover:underline disabled:opacity-50"
                      onClick={() =>
                        change(() => rpc.call('protection.pauseSite', { hostname, paused: false }))
                      }
                    >
                      Resume
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title={`Denylist · ${denied.length}`}>
          {denied.length === 0 ? (
            <p className="text-muted text-sm">No sites blocked.</p>
          ) : (
            <ul className="flex max-h-72 flex-col overflow-auto" data-testid="denylist">
              {denied.map((p) => (
                <li
                  key={p.host}
                  className="border-line flex items-center justify-between gap-3 border-t py-1.5 first:border-t-0"
                >
                  <span className="text-text truncate font-mono text-sm">{p.host}</span>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-accent text-xs underline-offset-2 hover:underline disabled:opacity-50"
                    onClick={() =>
                      change(() => rpc.call('sites.set', { host: p.host, patch: { deny: false } }))
                    }
                  >
                    Unblock
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
