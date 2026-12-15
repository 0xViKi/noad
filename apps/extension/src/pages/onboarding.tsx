import { useState } from 'react';
import type { ThemePreference } from '@noad/shared-types';
import { requestAllSitesAccess } from '@noad/browser-adapters';
import { BRAND } from '@noad/shared-types';
import { Button, FullName, Panel, Pillars, StatusDot, Wordmark } from '@noad/ui-components';
import { mount, setTheme } from './shared/bootstrap.tsx';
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

function AppearanceStep() {
  const [config, refresh] = useRpcQuery('config.get');
  const current = config.status === 'ready' ? config.data.config.ui.theme : undefined;
  async function choose(theme: ThemePreference) {
    const next = await rpc.call('config.update', { ui: { theme } });
    setTheme(next.ui.theme);
    refresh();
  }
  return (
    <Panel title="2 · Appearance">
      <div role="radiogroup" aria-label="Theme" className="flex gap-2">
        {(['system', 'dark', 'light'] as const).map((t) => (
          <Button
            key={t}
            role="radio"
            aria-checked={current === t}
            variant={current === t ? 'primary' : 'secondary'}
            onClick={() => void choose(t)}
          >
            {t}
          </Button>
        ))}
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
        <AppearanceStep />

        <Panel title="3 · Finish" accent={done ? 'lime' : 'volt'}>
          <div className="flex items-center gap-3">
            <Button onClick={() => void finish()} disabled={done} data-testid="finish">
              {done ? 'Setup complete' : 'Finish setup'}
            </Button>
            <span className="text-muted text-sm">
              Filtering itself arrives in the next release (Phase 3).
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
                Measured live in {caps.data.browser.name} {caps.data.browser.majorVersion ?? ''} at{' '}
                {new Date(caps.data.generatedAt).toLocaleString()}. “Not yet requested” means this build
                doesn’t ask for that permission because the feature isn’t implemented yet.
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
      </main>
    </div>
  );
}

void mount(<Onboarding />);
