/**
 * Dashboard Privacy section: URL cleaning, the page guards (notification
 * prompts, fingerprinting) and the browser's own privacy settings.
 *
 * Browser settings belong to the browser: NoAd shows their live values, and
 * changes one only when the user asks. "Browser default" gives the setting
 * back to the browser.
 */
import { useEffect, useState } from 'react';
import type { BrowserPrivacySetting, PrivacyView } from '@noad/shared-types';
import { Button, Panel, PowerSwitch } from '@noad/ui-components';
import { requestAllSitesAccess } from '@noad/browser-adapters';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Row({
  title,
  children,
  control,
  testId,
}: {
  title: string;
  children: React.ReactNode;
  control: React.ReactNode;
  testId: string;
}) {
  return (
    <div
      className="border-line flex items-start justify-between gap-4 border-t pt-3 first:border-t-0 first:pt-0"
      data-testid={testId}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-text text-sm font-semibold">{title}</p>
        <div className="text-muted text-xs">{children}</div>
      </div>
      {control}
    </div>
  );
}

type BoolKey = {
  [K in keyof PrivacyView['guards']]: PrivacyView['guards'][K] extends boolean ? K : never;
}[keyof PrivacyView['guards']];

/** A row with an on/off switch for one boolean privacy setting. */
function Toggle({
  view,
  k,
  title,
  testId,
  busy,
  disabled = false,
  update,
  children,
}: {
  view: PrivacyView;
  k: BoolKey;
  title: string;
  testId: string;
  busy: boolean;
  disabled?: boolean;
  update: (patch: Partial<Record<BoolKey, boolean>>) => void;
  children: React.ReactNode;
}) {
  const on = view.guards[k];
  return (
    <Row
      title={title}
      testId={testId}
      control={
        <PowerSwitch
          on={on}
          size="sm"
          disabled={busy || disabled}
          label={`${title}: turn ${on ? 'off' : 'on'}`}
          onChange={(next) => update({ [k]: next })}
        />
      }
    >
      {children}
    </Row>
  );
}

function Guards({ view, onChange }: { view: PrivacyView; onChange: (v: PrivacyView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Parameters<typeof rpc.call<'privacy.update'>>[1]) => {
    setBusy(true);
    setError(null);
    rpc
      .call('privacy.update', patch)
      .then(onChange, (e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  const status = view.guardStatus;
  return (
    <Panel title="NoAd privacy protection">
      <div className="flex flex-col gap-3">
        <Row
          title="Remove tracking parameters from links"
          testId="privacy-url-cleaning"
          control={
            <PowerSwitch
              on={view.urlCleaning}
              size="sm"
              disabled={busy}
              label={view.urlCleaning ? 'Turn URL cleaning off' : 'Turn URL cleaning on'}
              onChange={(urlCleaning) => update({ urlCleaning })}
            />
          }
        >
          Removes campaign tags (<code className="font-mono">utm_source</code> and others) and click
          identifiers (<code className="font-mono">gclid</code>, <code className="font-mono">fbclid</code>…)
          from the address of pages you open. On in every mode. Chromium needs NoAd&apos;s access to all sites
          for this.
        </Row>
        <Row
          title="Block notification prompts"
          testId="privacy-notifications"
          control={
            <PowerSwitch
              on={view.guards.blockNotificationPrompts}
              size="sm"
              disabled={busy}
              label={
                view.guards.blockNotificationPrompts
                  ? 'Stop blocking notification prompts'
                  : 'Block notification prompts'
              }
              onChange={(blockNotificationPrompts) => update({ blockNotificationPrompts })}
            />
          }
        >
          Sites that ask to show notifications get &quot;no&quot;, with no prompt. Sites you already allowed
          keep working. To allow a site later, pause NoAd on it and ask again.
        </Row>
        <Row
          title="Fingerprint guard"
          testId="privacy-fingerprint"
          control={
            <PowerSwitch
              on={view.guards.fingerprintGuard}
              size="sm"
              disabled={busy}
              label={
                view.guards.fingerprintGuard
                  ? 'Turn the fingerprint guard off'
                  : 'Turn the fingerprint guard on'
              }
              onChange={(fingerprintGuard) => update({ fingerprintGuard })}
            />
          }
        >
          Partial protection: canvas images that sites read get faint noise that changes on every page load;
          the graphics card and the numbers of CPU cores and memory read as common values. Fonts, screen size,
          time zone and many other details stay visible. No extension can hide them all. A site that draws and
          checks its own images may show small errors; pause NoAd on it if so.
        </Row>
        <Toggle
          view={view}
          k="fingerprintStrong"
          title="Stronger fingerprint guard"
          testId="privacy-fingerprint-strong"
          busy={busy}
          disabled={!view.guards.fingerprintGuard}
          update={update}
        >
          Needs the fingerprint guard. Also: sound processed by sites gets an inaudible noise, the screen size
          reads as the window size, and sites cannot list your installed fonts. Still partial: fonts measured
          from text width stay visible, and the time zone is not changed (sites would show wrong times).
        </Toggle>
        <Toggle
          view={view}
          k="scamGuard"
          title="Scam-page guard"
          testId="privacy-scam"
          busy={busy}
          update={update}
        >
          Stops the tricks that keep you on a scam page: a Back button that does not work, endless pop-up
          dialogs, full screen that comes back after you leave it, keyboard lock, and windows that keep
          opening. Normal sites do not use these.
        </Toggle>
        <Toggle
          view={view}
          k="clipboardGuard"
          title="Clipboard guard"
          testId="privacy-clipboard"
          busy={busy}
          update={update}
        >
          Sites can change your clipboard only right after you click or press a key. When you copy a
          cryptocurrency address and the page swaps it for another one, you get the address you selected.
        </Toggle>
        {status.state === 'needs-access' && (
          <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="privacy-needs-access">
            <p className="text-amber">The guards run only with NoAd&apos;s access to all sites.</p>
            <Button
              variant="secondary"
              onClick={() => {
                void requestAllSitesAccess(api).then(() =>
                  rpc.call('privacy.get').then(onChange, (e: unknown) => setError(errorText(e))),
                );
              }}
            >
              Allow access to all sites
            </Button>
          </div>
        )}
        {status.state === 'active' && (
          <p className="text-lime text-xs" data-testid="privacy-guard-status">
            Active on every site except paused ones.
          </p>
        )}
        {status.state === 'error' && <p className="text-crimson text-sm">{status.error}</p>}
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}

const CONTROL_NOTE: Record<BrowserPrivacySetting['levelOfControl'], string | null> = {
  not_controllable: 'Your browser or an administrator policy controls this setting.',
  controlled_by_other_extensions: 'Another extension controls this setting.',
  controllable_by_this_extension: null,
  controlled_by_this_extension: 'Set by NoAd.',
};

function BrowserSettingRow({
  s,
  onSet,
  busy,
}: {
  s: BrowserPrivacySetting;
  onSet: (value: boolean | string | null) => void;
  busy: boolean;
}) {
  const locked =
    s.levelOfControl === 'not_controllable' || s.levelOfControl === 'controlled_by_other_extensions';
  const isPrivate = s.value === s.privateValue;
  const control =
    s.choices === null ? (
      <PowerSwitch
        on={s.value === true}
        size="sm"
        disabled={busy || locked}
        label={`${s.label}: ${s.value === true ? 'on' : 'off'}`}
        onChange={(on) => onSet(on)}
      />
    ) : (
      <select
        className="border-line bg-surface2 text-text max-w-56 border px-2 py-1 text-xs"
        value={String(s.value)}
        disabled={busy || locked}
        aria-label={s.label}
        onChange={(e) => onSet(e.target.value)}
      >
        {s.choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  const note = CONTROL_NOTE[s.levelOfControl];
  return (
    <Row title={s.label} testId={`browser-privacy-${s.id}`} control={control}>
      <p>{s.detail}</p>
      <p className="mt-1 flex flex-wrap items-center gap-2">
        <span className={isPrivate ? 'text-lime' : 'text-amber'}>
          {isPrivate ? 'Private setting' : 'Not the private setting'}
        </span>
        {note && <span>{note}</span>}
        {!locked && !isPrivate && (
          <button
            type="button"
            className="text-cyan underline"
            disabled={busy}
            onClick={() => onSet(s.privateValue)}
          >
            Use the private setting
          </button>
        )}
        {s.levelOfControl === 'controlled_by_this_extension' && (
          <button type="button" className="text-cyan underline" disabled={busy} onClick={() => onSet(null)}>
            Browser default
          </button>
        )}
      </p>
    </Row>
  );
}

function BrowserSettings({ view, onChange }: { view: PrivacyView; onChange: (v: PrivacyView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel title="Browser privacy settings">
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-muted text-xs">
          These are your browser&apos;s own settings. NoAd shows them here and changes one only when you do.
          They stay as set if you remove NoAd, unless you choose &quot;Browser default&quot; first.
        </p>
        {view.permission === 'unsupported' && (
          <p className="text-muted">This build cannot change browser privacy settings.</p>
        )}
        {view.permission === 'not-granted' && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-text">NoAd needs your permission to read and change them.</p>
            <Button
              data-testid="privacy-permission"
              onClick={() => {
                setError(null);
                // Must run in the click: the browser shows its permission prompt.
                void api.permissions.request({ permissions: ['privacy'] }).then(
                  () => rpc.call('privacy.get').then(onChange),
                  (e: unknown) => setError(errorText(e)),
                );
              }}
            >
              Allow
            </Button>
          </div>
        )}
        {view.permission === 'granted' && view.browser.length === 0 && (
          <p className="text-muted">This browser offers none of the settings NoAd knows.</p>
        )}
        {view.browser.map((s) => (
          <BrowserSettingRow
            key={s.id}
            s={s}
            busy={busy}
            onSet={(value) => {
              setBusy(true);
              setError(null);
              rpc
                .call('privacy.setBrowser', { id: s.id, value })
                .then(onChange, (e: unknown) => setError(errorText(e)))
                .finally(() => setBusy(false));
            }}
          />
        ))}
        {error && (
          <p className="text-crimson" role="alert">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}

export function PrivacyPage() {
  const [view, setView] = useState<PrivacyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    rpc.call('privacy.get').then(setView, (e: unknown) => setError(errorText(e)));
  }, []);
  if (error) return <p className="text-crimson">{error}</p>;
  if (!view) return <p className="text-muted text-sm">Loading…</p>;
  return (
    <div className="flex flex-col gap-4" data-testid="privacy-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Privacy</h1>
        <p className="text-muted text-sm">Browser privacy settings and the page guards NoAd adds.</p>
      </header>
      <Guards view={view} onChange={setView} />
      <BrowserSettings view={view} onChange={setView} />
    </div>
  );
}
