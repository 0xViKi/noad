import { useState } from 'react';
import type { ConfigPatch, ThemePreference } from '@noad/shared-types';
import { requestAllSitesAccess } from '@noad/browser-adapters';
import { BRAND } from '@noad/shared-types';
import { BrandFooter, Button, FullName, Panel, Pillars, StatusDot, Wordmark } from '@noad/ui-components';
import { mount, setAppearance } from './shared/bootstrap.tsx';
import { AccentPicker, FontChoices, LookChoices, THEME_TEXT } from './shared/look.tsx';
import { CapabilityList, DnrLimitsTable } from './shared/CapabilityList.tsx';
import { api, rpc, useRpcQuery } from './shared/rpc.ts';

const PRINCIPLES = [
  ['Local-first', 'All filtering and configuration happen on this device.'],
  ['No telemetry', 'NoAd sends nothing about you or your browsing anywhere.'],
  ['Honest', 'Every feature states what your browser allows it to do.'],
] as const;

function SiteAccessStep({ onChange }: { onChange: () => void }) {
  const [caps] = useRpcQuery('capabilities.get');
  const [message, setMessage] = useState<string | null>(null);
  const firefox = caps.status === 'ready' && caps.data.target === 'firefox';

  async function grantAll() {
    try {
      const granted = await requestAllSitesAccess(api);
      setMessage(
        granted
          ? 'Access granted for all sites.'
          : 'Access was not granted. You can change this at any time.',
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
    onChange();
  }

  const allSites = caps.status === 'ready' && caps.data.hostAccess.allSites;
  return (
    <Panel title="1 · Site access" accent={allSites ? 'lime' : 'cyan'}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Network blocking rules {firefox ? 'on Firefox need' : 'work without'} access to the sites you visit.
          Cosmetic filtering, the request logger and per-site statistics need it everywhere. You can grant it
          for all sites now, or later per site from the popup.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void grantAll()} disabled={allSites} data-testid="grant-all">
            {allSites ? 'All sites granted' : 'Grant access to all sites'}
          </Button>
          <span className="text-text flex items-center gap-2" data-testid="access-state">
            <StatusDot tone={allSites ? 'lime' : 'cyan'} />
            {caps.status !== 'ready'
              ? '…'
              : allSites
                ? 'All sites'
                : caps.data.hostAccess.origins.length > 0
                  ? `${caps.data.hostAccess.origins.length} site pattern(s)`
                  : 'Not granted'}
          </span>
        </div>
        {message !== null && <p className="text-muted text-xs">{message}</p>}
      </div>
    </Panel>
  );
}

/**
 * Scriptlets run before a page's own scripts only as user scripts, which the
 * browser keeps off until the user allows them (ADR-0013).
 */
function UserScriptsStep({ onChange }: { onChange: () => void }) {
  const [caps, refresh] = useRpcQuery('capabilities.get');
  const [message, setMessage] = useState<string | null>(null);
  // The browser told this page that user scripts work, while the background
  // still reports them off (some Chromium browsers apply the switch only
  // after the extension restarts).
  const [stale, setStale] = useState(false);
  if (caps.status !== 'ready') return null;
  const entry = caps.data.entries.find((e) => e.id === 'userScripts');
  if (entry === undefined || entry.level === 'not-requested') return null;
  const on = entry.level === 'full';
  const firefox = caps.data.target === 'firefox';

  async function checkAgain() {
    refresh();
    onChange();
    let here = false;
    try {
      const us = (api as unknown as { userScripts?: { getScripts?: () => Promise<unknown> } }).userScripts;
      if (typeof us?.getScripts === 'function') {
        await us.getScripts();
        here = true;
      }
    } catch {
      here = false;
    }
    setStale(here && !on);
    setMessage(
      here
        ? null
        : 'The browser still reports user scripts as not allowed. Check that "Allow User Scripts" is on for NoAd (in some browsers it also needs Developer mode on), then check again.',
    );
  }

  async function allow() {
    try {
      if (firefox) {
        const granted = await api.permissions.request({ permissions: ['userScripts'] });
        setMessage(granted ? null : 'The permission was not granted. You can change this at any time.');
      } else {
        // The toggle lives on the browser's own page for NoAd.
        await api.tabs.create({ url: `chrome://extensions/?id=${api.runtime.id}` });
        setMessage('Turn on "Allow User Scripts", then come back and check again.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
    refresh();
    onChange();
  }

  return (
    <Panel title="2 · Scriptlets at page start" accent={on ? 'lime' : 'amber'}>
      <div className="flex flex-col gap-3 text-sm" data-testid="user-scripts-step">
        <p className="text-muted">
          Some filters run small scripts in the page (scriptlets), for example to defuse anti-adblock checks.
          To run them before the page&apos;s own scripts, NoAd needs the browser&apos;s permission for user
          scripts.{' '}
          {firefox
            ? 'Firefox asks you to grant it.'
            : 'Chromium browsers keep it behind an "Allow User Scripts" switch on NoAd\'s details page.'}{' '}
          Without it, scriptlets are injected as each page starts loading and can be too late on some sites.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {!on && entry.level !== 'unsupported' && (
            <Button onClick={() => void allow()} data-testid="allow-user-scripts">
              {firefox ? 'Allow user scripts' : 'Open NoAd’s details page'}
            </Button>
          )}
          {!on && !firefox && (
            <Button variant="secondary" onClick={() => void checkAgain()} data-testid="user-scripts-check">
              Check again
            </Button>
          )}
          {!on && stale && (
            <Button onClick={() => api.runtime.reload?.()} data-testid="user-scripts-reload">
              Reload NoAd
            </Button>
          )}
          <span className="text-text flex items-center gap-2" data-testid="user-scripts-state">
            <StatusDot tone={on ? 'lime' : 'amber'} />
            {on
              ? 'Allowed'
              : entry.level === 'unsupported'
                ? 'Not supported by this browser version'
                : 'Not allowed'}
          </span>
        </div>
        {!on && stale && (
          <p className="text-muted text-xs" data-testid="user-scripts-stale">
            The browser allows user scripts, but NoAd&apos;s background has not seen the change yet. Reload
            NoAd to apply it. This page closes; open it again from the dashboard.
          </p>
        )}
        {message !== null && <p className="text-muted text-xs">{message}</p>}
      </div>
    </Panel>
  );
}

function AppearanceStep() {
  const [config, refresh] = useRpcQuery('config.get');
  const current = config.status === 'ready' ? config.data.config.ui.theme : undefined;
  async function choose(theme: ThemePreference) {
    const next = await rpc.call('config.update', { ui: { theme } });
    setAppearance(next.ui);
    refresh();
  }
  return (
    <Panel title="3 · Appearance">
      <div role="radiogroup" aria-label="Theme" className="flex gap-2">
        {(['dark', 'light', 'system', 'contrast'] as const).map((t) => (
          <Button
            key={t}
            role="radio"
            aria-checked={current === t}
            variant={current === t ? 'primary' : 'secondary'}
            onClick={() => void choose(t)}
          >
            {THEME_TEXT[t]}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

/** How the popup looks: mode picker style and site controls layout (display only). */
function LookStep() {
  const [config, refresh] = useRpcQuery('config.get');
  if (config.status !== 'ready') return null;
  const { ui } = config.data.config;
  const save = (patch: NonNullable<ConfigPatch['ui']>) =>
    void rpc
      .call('config.update', { ui: patch })
      .then((next) => {
        setAppearance(next.ui);
        refresh();
      })
      .catch(() => undefined);
  return (
    <Panel title="4 · Look">
      <div className="flex flex-col gap-3" data-testid="look-step">
        <p className="text-muted text-sm">
          Choose how NoAd looks. Only the look changes; protection stays the same. More choices, and these
          again, in Dashboard → Appearance.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-text text-sm">Accent colour</span>
          <AccentPicker value={ui.accent} disabled={false} onChange={(accent) => save({ accent })} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-text text-sm">Heading font</span>
          <FontChoices value={ui.font} onChange={(font) => save({ font })} />
        </div>
        <LookChoices
          modePicker={ui.modePicker}
          siteLayout={ui.siteLayout}
          onChange={(patch) => save(patch)}
        />
      </div>
    </Panel>
  );
}

function Onboarding() {
  const [caps, refreshCaps] = useRpcQuery('capabilities.get');
  const [config, refreshConfig] = useRpcQuery('config.get');
  const done = config.status === 'ready' && config.data.config.onboarding.completedAt !== null;

  async function finish() {
    await rpc.call('onboarding.complete');
    refreshConfig();
  }

  return (
    <div className="bg-bg grid-backdrop min-h-screen">
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-10">
        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Wordmark
              size="xl"
              subtitle={
                caps.status === 'ready' ? `v${caps.data.extensionVersion} · ${caps.data.target}` : undefined
              }
            />
            <FullName className="text-xs" />
          </div>
          <p className="font-display text-text text-2xl font-semibold" data-testid="tagline">
            {BRAND.tagline}
          </p>
          <Pillars className="text-muted" />
          <h1 className="font-display mt-4 text-3xl font-bold tracking-wide">Setup &amp; capabilities</h1>
          <ul className="grid gap-3 sm:grid-cols-3">
            {PRINCIPLES.map(([title, text]) => (
              <li key={title} className="border-volt border-l-2 pl-3">
                <div className="font-display text-sm font-semibold tracking-wider uppercase">{title}</div>
                <div className="text-muted text-xs">{text}</div>
              </li>
            ))}
          </ul>
        </header>

        {config.status === 'ready' && config.data.diagnostics.length > 0 && (
          <Panel title="Configuration notice" accent="amber">
            <ul className="text-sm" data-testid="config-diagnostics">
              {config.data.diagnostics.map((d) => (
                <li key={d.code}>
                  <span className="text-amber font-mono">{d.code}</span> {d.message}
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <SiteAccessStep onChange={refreshCaps} />
        <UserScriptsStep onChange={refreshCaps} />
        <AppearanceStep />
        <LookStep />

        <Panel title="5 · Finish" accent={done ? 'lime' : 'volt'}>
          <div className="flex items-center gap-3">
            <Button onClick={() => void finish()} disabled={done} data-testid="finish">
              {done ? 'Setup complete' : 'Finish setup'}
            </Button>
            <span className="text-muted text-sm">
              You can change all of this later in Dashboard → Settings.
            </span>
          </div>
        </Panel>

        <section id="capabilities" className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-bold tracking-wide">Browser capability report</h2>
          {caps.status === 'loading' && <p className="text-muted">Probing…</p>}
          {caps.status === 'error' && <p className="text-crimson">{caps.message}</p>}
          {caps.status === 'ready' && (
            <>
              <p className="text-muted text-sm">
                Measured live in {caps.data.browser.name} {caps.data.browser.majorVersion ?? ''}
                {caps.data.browser.engineVersion !== null &&
                caps.data.browser.engineVersion !== caps.data.browser.majorVersion
                  ? ` (Chromium ${caps.data.browser.engineVersion})`
                  : ''}{' '}
                at {new Date(caps.data.generatedAt).toLocaleString()}. “Not used” means this build does not
                ask for that permission: NoAd does the job another way, or does not need it.
              </p>
              <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
                <Panel title="Capabilities">
                  <CapabilityList report={caps.data} />
                </Panel>
                <Panel title="Rule budget (declarativeNetRequest)">
                  <DnrLimitsTable report={caps.data} />
                </Panel>
              </div>
            </>
          )}
        </section>
        <BrandFooter version={api.runtime.getManifest().version} className="mt-4" />
      </main>
    </div>
  );
}

void mount(<Onboarding />);
