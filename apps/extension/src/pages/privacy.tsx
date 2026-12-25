/**
 * Dashboard Privacy section: URL cleaning, the page guards (notification
 * prompts, fingerprinting) and the browser's own privacy settings.
 *
 * Browser settings belong to the browser: NoAd shows their live values, and
 * changes one only when the user asks. "Browser default" gives the setting
 * back to the browser.
 */
import { useEffect, useState } from 'react';
import type { BrowserPrivacySetting, HttpsView, PrivacyView } from '@noad/shared-types';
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
        <Row
          title="Session recorders"
          testId="privacy-recorders"
          control={
            <select
              className="bg-surface2 border-line text-text border px-2 py-1 text-sm"
              aria-label="Session recorders"
              value={view.guards.sessionRecorders}
              disabled={busy}
              onChange={(e) =>
                update({ sessionRecorders: e.target.value as PrivacyView['guards']['sessionRecorders'] })
              }
            >
              <option value="off">Ignore</option>
              <option value="warn">Warn</option>
              <option value="block">Block</option>
            </select>
          }
        >
          Services such as Hotjar, FullStory, Microsoft Clarity and LogRocket record your clicks, scrolling
          and sometimes typing, for the site owner to replay. Warn: the NoAd popup says when a page loads one.
          Block: NoAd&apos;s session-recorder list stops them (in every mode). EasyPrivacy, on from Medium,
          already blocks most of them.
        </Row>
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
          k="passwordWarning"
          title="Password warning"
          testId="privacy-password"
          busy={busy}
          update={update}
        >
          When you click into a password field, NoAd checks the site first. It warns when the site looks like
          a well-known one or like a site where you used a password before, when the page is not encrypted,
          and (gently) when you have not used a password on the site before. NoAd keeps only the names of
          sites where you typed a password ({view.passwordSites} now), in this browser, never the passwords.{' '}
          {view.passwordSites > 0 && (
            <button
              type="button"
              className="text-accent underline"
              data-testid="password-sites-clear"
              onClick={() =>
                void rpc
                  .call('password.clear')
                  .then(() => rpc.call('privacy.get'))
                  .then(onChange, (e: unknown) => setError(errorText(e)))
              }
            >
              Clear the list
            </button>
          )}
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

/**
 * An on/off browser setting as its two real choices: Block | Allow (or On | Off
 * where "on" is the private value). The private choice is lime when chosen, the
 * other magenta.
 */
function BlockAllow({
  s,
  disabled,
  onSet,
}: {
  s: BrowserPrivacySetting;
  disabled: boolean;
  onSet: (value: boolean) => void;
}) {
  const options =
    s.privateValue === true
      ? [
          { label: 'On', value: true },
          { label: 'Off', value: false },
        ]
      : [
          { label: 'Block', value: false },
          { label: 'Allow', value: true },
        ];
  return (
    <div className="flex" role="group" aria-label={s.label} data-testid={`browser-privacy-${s.id}-choice`}>
      {options.map((o) => {
        const chosen = s.value === o.value;
        const isPrivate = o.value === s.privateValue;
        return (
          <button
            key={o.label}
            type="button"
            aria-pressed={chosen}
            disabled={disabled}
            onClick={() => !chosen && onSet(o.value)}
            className={`font-display -ml-px min-w-16 border px-2.5 py-1 text-[10px] font-bold tracking-[0.12em] uppercase first:ml-0 disabled:cursor-not-allowed disabled:opacity-50 ${
              chosen
                ? isPrivate
                  ? 'bg-lime border-lime text-bg'
                  : 'bg-magenta border-magenta text-bg'
                : 'bg-surface2 border-line text-muted hover:text-text'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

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
      <BlockAllow s={s} disabled={busy || locked} onSet={onSet} />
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
        {s.choices !== null && (
          <span className={isPrivate ? 'text-lime' : 'text-amber'}>
            {isPrivate ? 'Private setting' : 'Not the private setting'}
          </span>
        )}
        {note && <span>{note}</span>}
        {!locked && !isPrivate && s.choices !== null && (
          <button
            type="button"
            className="text-accent underline"
            disabled={busy}
            onClick={() => onSet(s.privateValue)}
          >
            Use the private setting
          </button>
        )}
        {s.levelOfControl === 'controlled_by_this_extension' && (
          <button type="button" className="text-accent underline" disabled={busy} onClick={() => onSet(null)}>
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

/** Site names from free text: one per line or separated by commas or spaces. */
function parseSites(text: string): { sites: string[]; bad: string[] } {
  const sites: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const t = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[/:].*$/, '')
      .replace(/\.$/, '');
    if (t === '') continue;
    if (/^[a-z0-9.-]{1,253}$/.test(t) && t.includes('.')) {
      if (!sites.includes(t)) sites.push(t);
    } else bad.push(raw);
  }
  return { sites, bad };
}

/** HTTPS upgrade (S4), with the sites that fell back to http and the browser's own setting. */
function HttpsUpgradePanel({ view, onChange }: { view: PrivacyView; onChange: (v: PrivacyView) => void }) {
  const on = view.guards.httpsUpgrade;
  const [https, setHttps] = useState<HttpsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firefox = view.browser.some((b) => b.id === 'httpsOnly');
  useEffect(() => {
    rpc.call('https.get').then(setHttps, (e: unknown) => setError(errorText(e)));
  }, [on]);
  const run = (p: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    void p.catch((e: unknown) => setError(errorText(e))).finally(() => setBusy(false));
  };
  return (
    <Panel title="HTTPS upgrade">
      <div className="flex flex-col gap-2 text-sm" data-testid="https-panel">
        <Row
          title="Load pages over https"
          testId="privacy-https"
          control={
            <PowerSwitch
              on={on}
              size="sm"
              disabled={busy}
              label={`Load pages over https: turn ${on ? 'off' : 'on'}`}
              onChange={(next) =>
                run(
                  rpc.call('privacy.update', { httpsUpgrade: next }).then((v) => {
                    onChange(v);
                    return rpc.call('https.get').then(setHttps);
                  }),
                )
              }
            />
          }
        >
          When a page is asked for over http (a typed address, an old link), NoAd loads it over https. If the
          https page does not load, NoAd loads it over http again and stops upgrading that site. Only
          top-level pages of public site names; not IP addresses, localhost or local network names. Off by
          default: most browsers already try https first.
        </Row>
        {on && https?.needsAllSites === true && (
          <p className="text-amber" data-testid="https-needs-access">
            The browser applies the upgrade only on sites NoAd can access.{' '}
            <button
              type="button"
              className="text-accent underline"
              onClick={() => run(requestAllSitesAccess(api))}
            >
              Allow all sites
            </button>
          </p>
        )}
        {https?.error != null && <p className="text-crimson">{https.error}</p>}
        {https !== null && https.fallbacks.length > 0 && (
          <div data-testid="https-fallbacks">
            <p className="text-muted">Loaded over http (https did not work): {https.fallbacks.join(', ')}</p>
            <Button onClick={() => run(rpc.call('https.clear').then(setHttps))}>
              Try https again on these sites
            </Button>
          </div>
        )}
        <p className="text-muted text-xs" data-testid="https-browser">
          {firefox
            ? 'Firefox’s own HTTPS-Only Mode is under Browser settings below. It asks before loading a site over http; NoAd’s upgrade falls back without asking.'
            : 'The browser’s own setting ("Always use secure connections", in its security settings) cannot be read by extensions in Chromium browsers. With it on, the browser warns before an http page; NoAd’s upgrade does not warn.'}
        </p>
        {error !== null && <p className="text-crimson">{error}</p>}
      </div>
    </Panel>
  );
}

function ForgetSites({ view, onChange }: { view: PrivacyView; onChange: (v: PrivacyView) => void }) {
  const forget = view.guards.forget;
  const granted = view.forgetPermission === 'granted';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [site, setSite] = useState('');
  const [keepText, setKeepText] = useState(forget.keep.join('\n'));
  const run = (p: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    return p.catch((e: unknown) => setError(errorText(e))).finally(() => setBusy(false));
  };
  const refresh = () => rpc.call('privacy.get').then(onChange);
  const allow = () =>
    run(
      api.permissions.request({ permissions: ['browsingData'] }).then((ok) => (ok ? refresh() : undefined)),
    );
  const saveKeep = () => {
    const { sites, bad } = parseSites(keepText);
    if (bad.length > 0) return setError(`Not a site name: ${bad.join(', ')}`);
    void run(
      rpc.call('privacy.update', { forget: { ...forget, keep: sites } }).then((v) => {
        onChange(v);
        setKeepText(sites.join('\n'));
        setDone('Keep-list saved.');
      }),
    );
  };
  return (
    <Panel title="Forget sites">
      <div className="flex flex-col gap-3" data-testid="forget-sites">
        <p className="text-muted text-xs">
          Deletes one site&apos;s cookies and stored data (local storage, databases, caches, service workers),
          so it no longer recognises you. You are signed out of that site. Other sites and your history are
          not touched.
        </p>
        {!granted && (
          <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="forget-needs-permission">
            <p className="text-amber">NoAd needs your permission to delete site data.</p>
            <Button variant="secondary" disabled={busy} onClick={() => void allow()}>
              Allow
            </Button>
          </div>
        )}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const { sites, bad } = parseSites(site);
            if (sites.length !== 1 || bad.length > 0)
              return setError('Type one site name, for example news.example.com.');
            void run(
              rpc.call('forget.site', { host: sites[0]! }).then((r) => {
                setDone(`Forgot ${r.domain}: ${r.types.join(', ')}.`);
                setSite('');
              }),
            );
          }}
        >
          <input
            className="bg-surface2 border-line text-text border px-2 py-1.5 font-mono text-sm"
            value={site}
            placeholder="news.example.com"
            aria-label="Site to forget"
            data-testid="forget-input"
            onChange={(e) => setSite(e.target.value)}
          />
          <Button type="submit" disabled={busy || !granted} data-testid="forget-now">
            Forget now
          </Button>
        </form>
        <Row
          title="Forget a site when its last tab closes"
          testId="forget-on-close"
          control={
            <PowerSwitch
              on={forget.onClose}
              size="sm"
              disabled={busy || !granted}
              label={`Forget a site when its last tab closes: turn ${forget.onClose ? 'off' : 'on'}`}
              onChange={(onClose) =>
                void run(rpc.call('privacy.update', { forget: { ...forget, onClose } }).then(onChange))
              }
            />
          }
        >
          15 seconds after you close a site&apos;s last tab (or leave it for another site), NoAd deletes its
          data, unless the site is on the keep-list below. Signed-in sites you use often belong on the
          keep-list.
        </Row>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-text font-semibold">Keep-list</span>
          <span className="text-muted text-xs">One site per line. Covers its subdomains too.</span>
          <textarea
            className="bg-surface2 border-line text-text h-24 border px-2 py-1.5 font-mono text-xs"
            value={keepText}
            data-testid="forget-keep"
            onChange={(e) => setKeepText(e.target.value)}
          />
        </label>
        <div>
          <Button variant="secondary" disabled={busy} onClick={saveKeep} data-testid="forget-keep-save">
            Save keep-list
          </Button>
        </div>
        {done && (
          <p className="text-lime text-sm" role="status" data-testid="forget-done">
            {done}
          </p>
        )}
        {error && (
          <p className="text-crimson text-sm" role="alert">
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
  if (!view) return <p className="noad-loading text-muted text-sm">Loading…</p>;
  return (
    <div className="flex flex-col gap-4" data-testid="privacy-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Privacy</h1>
        <p className="text-muted text-sm">Browser privacy settings and the page guards NoAd adds.</p>
      </header>
      <Guards view={view} onChange={setView} />
      <HttpsUpgradePanel view={view} onChange={setView} />
      <ForgetSites view={view} onChange={setView} />
      <BrowserSettings view={view} onChange={setView} />
    </div>
  );
}
