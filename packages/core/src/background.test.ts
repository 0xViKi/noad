import { describe, expect, it, vi } from 'vitest';
import { type EnforcementBackend, memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi, fakeEvent } from '@noad/browser-adapters/testing';
import type { BackendStatus, ProtectionSettings } from '@noad/shared-types';
import { ConfigRepository } from '@noad/storage';
import { ONBOARDING_PAGE, ProtectionController, createRpcHandlers, startBackground } from './background.ts';
import { StatsRecorder } from './stats.ts';

const newStats = () => new StatsRecorder({ local: memoryStorageArea(), flushDelayMs: 60_000 });

const ctx = { sender: 'extension-page' as const, tabId: undefined, frameId: undefined, url: undefined };

function fakeBackend(
  fail = false,
): EnforcementBackend & { applied: ProtectionSettings[]; refreshed: string[][] } {
  const applied: ProtectionSettings[] = [];
  const refreshed: string[][] = [];
  let status: BackendStatus = { kind: 'dnr', ready: false, active: [], rules: null, error: null };
  return {
    kind: 'dnr',
    applied,
    refreshed,
    refresh(ids) {
      refreshed.push([...ids]);
      return Promise.resolve();
    },
    apply(settings) {
      applied.push(settings);
      if (fail) {
        status = { ...status, ready: false, error: 'boom' };
        return Promise.reject(new Error('boom'));
      }
      status = { ...status, ready: true, active: settings.enabled ? [settings.mode] : [] };
      return Promise.resolve();
    },
    status: () => status,
  };
}

describe('background', () => {
  it('opens onboarding on first install only, and applies stored protection', async () => {
    const api = createFakeApi({ id: 'x' });
    const create = vi.spyOn(api.tabs, 'create');
    const config = new ConfigRepository(memoryStorageArea());
    const backend = fakeBackend();
    startBackground({ api, target: 'chromium', config, env: {}, backend, stats: newStats() });
    const fire = (reason: string) =>
      (api.runtime.onInstalled as unknown as { listeners: Array<(d: { reason: string }) => void> })
        .listeners[0]!({
        reason,
      });
    fire('update');
    fire('install');
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({ url: `chrome-extension://x/${ONBOARDING_PAGE}` });
    expect(backend.applied[0]).toEqual({
      enabled: true,
      mode: 'medium',
      pausedSites: [],
      pauseUntil: {},
      sites: [],
      allowlistOnly: { enabled: false, hosts: [] },
    });

    await config.markOnboardingComplete();
    fire('install');
    await new Promise((r) => setTimeout(r, 10));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('handlers read and update config', async () => {
    const api = createFakeApi();
    const config = new ConfigRepository(memoryStorageArea());
    const backend = fakeBackend();
    const deps = { api, target: 'firefox' as const, config, env: {}, backend, stats: newStats() };
    const h = createRpcHandlers(deps, new ProtectionController(deps));
    expect((await h['config.get'](undefined, ctx)).diagnostics).toEqual([]);
    expect((await h['config.update']({ ui: { mode: 'advanced' } }, ctx)).ui.mode).toBe('advanced');
    const report = await h['capabilities.get'](undefined, ctx);
    expect(report.target).toBe('firefox');
  });

  it('persists and enforces protection changes', async () => {
    const api = createFakeApi();
    const config = new ConfigRepository(memoryStorageArea());
    const backend = fakeBackend();
    const deps = { api, target: 'chromium' as const, config, env: {}, backend, stats: newStats() };
    const h = createRpcHandlers(deps, new ProtectionController(deps));

    const strong = await h['protection.update']({ mode: 'strong' }, ctx);
    expect(strong.settings.mode).toBe('strong');
    expect(strong.backend.active).toEqual(['strong']);

    const off = await h['protection.update']({ enabled: false }, ctx);
    expect(off.backend.active).toEqual([]);

    const paused = await h['protection.pauseSite']({ hostname: 'news.example', paused: true }, ctx);
    expect(paused.settings.pausedSites).toEqual(['news.example']);
    expect(backend.applied.at(-1)?.pausedSites).toEqual(['news.example']);
    expect((await config.load()).config.protection).toEqual({
      enabled: false,
      mode: 'strong',
      pausedSites: ['news.example'],
      pauseUntil: {},
      sites: [],
      allowlistOnly: { enabled: false, hosts: [] },
    });
    const site = await h['sites.set']({ host: 'news.example', patch: { images: true } }, ctx);
    expect(site.siteScope).toBe('engine');
    expect(backend.applied.at(-1)?.sites).toEqual([
      {
        host: 'news.example',
        scripts: false,
        images: true,
        frames: false,
        thirdParty: false,
        cosmetic: true,
        deny: false,
      },
    ]);
    const reset = await h['sites.reset']({ host: 'news.example' }, ctx);
    expect(reset.settings.sites).toEqual([]);
    expect(reset.settings.pausedSites).toEqual([]);
  });

  it('keeps the setting and reports the error when enforcement fails', async () => {
    const api = createFakeApi();
    const config = new ConfigRepository(memoryStorageArea());
    const deps = {
      api,
      target: 'chromium' as const,
      config,
      env: {},
      backend: fakeBackend(true),
      stats: newStats(),
    };
    const h = createRpcHandlers(deps, new ProtectionController(deps));
    const s = await h['protection.update']({ mode: 'light' }, ctx);
    expect(s.settings.mode).toBe('light');
    expect(s.backend).toMatchObject({ ready: false, error: 'boom' });
  });
});

describe('stats wiring', () => {
  it('serves summaries and resets page counters on page load', async () => {
    const api = createFakeApi({
      extra: { tabs: { create: () => Promise.resolve({}), onUpdated: fakeEvent(), onRemoved: fakeEvent() } },
    });
    const stats = newStats();
    const deps = {
      api,
      target: 'chromium' as const,
      config: new ConfigRepository(memoryStorageArea()),
      env: {},
      backend: fakeBackend(),
      stats,
    };
    startBackground(deps);
    const h = createRpcHandlers(deps, new ProtectionController(deps));
    stats.record({ tabId: 9, category: 'ads', domain: 'ads.example' });
    expect((await h['stats.summary']({ tabId: 9 }, ctx)).page?.ads).toBe(1);
    const onUpdated = api.tabs.onUpdated as unknown as {
      listeners: ((id: number, c: { status?: string }) => void)[];
    };
    onUpdated.listeners[0]!(9, { status: 'complete' });
    expect(stats.page(9).ads).toBe(1);
    onUpdated.listeners[0]!(9, { status: 'loading' });
    expect(stats.page(9).ads).toBe(0);
    expect((await h['stats.overview'](undefined, ctx)).total.ads).toBe(1);
    expect((await h['stats.clear'](undefined, ctx)).total.ads).toBe(0);
  });
});
