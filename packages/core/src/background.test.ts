import { describe, expect, it, vi } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { ConfigRepository } from '@noad/storage';
import { createRpcHandlers, ONBOARDING_PAGE, startBackground } from './background.ts';

const ctx = { sender: 'extension-page' as const, tabId: undefined, frameId: undefined, url: undefined };

describe('background', () => {
  it('opens onboarding on first install only', async () => {
    const api = createFakeApi({ id: 'x' });
    const create = vi.spyOn(api.tabs, 'create');
    const config = new ConfigRepository(memoryStorageArea());
    startBackground({ api, target: 'chromium', config, env: {} });
    const fire = (reason: string) =>
      (api.runtime.onInstalled as unknown as { listeners: Array<(d: { reason: string }) => void> })
        .listeners[0]!({
        reason,
      });
    fire('update');
    fire('install');
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({ url: `chrome-extension://x/${ONBOARDING_PAGE}` });

    await config.markOnboardingComplete();
    fire('install');
    await new Promise((r) => setTimeout(r, 10));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('handlers read and update config', async () => {
    const api = createFakeApi();
    const h = createRpcHandlers({
      api,
      target: 'firefox',
      config: new ConfigRepository(memoryStorageArea()),
      env: {},
    });
    expect((await h['config.get'](undefined, ctx)).diagnostics).toEqual([]);
    expect((await h['config.update']({ ui: { mode: 'advanced' } }, ctx)).ui.mode).toBe('advanced');
    const report = await h['capabilities.get'](undefined, ctx);
    expect(report.target).toBe('firefox');
  });
});
