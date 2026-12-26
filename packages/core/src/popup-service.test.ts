import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { CosmeticIndex, compileListCosmetics } from '@noad/cosmetic-engine';
import { memoryStorageArea } from '@noad/browser-adapters';
import { ConfigRepository } from '@noad/storage';
import { describe, expect, it, vi } from 'vitest';
import { PopupService } from './popup-service.ts';

const OPENER = 'https://video.example/watch';

function setup(click: { href: string | null; age: number } | null = { href: null, age: 50 }) {
  const index = new CosmeticIndex([compileListCosmetics('easylist', '||popads.example^$popup', 'chromium')]);
  const config = new ConfigRepository(memoryStorageArea());
  const sent: { tabId: number; message: Record<string, unknown>; frameId?: number }[] = [];
  const created: string[] = [];
  const api = {
    tabs: {
      create: vi.fn((p: { url: string }) => {
        created.push(p.url);
        return Promise.resolve();
      }),
      remove: vi.fn(() => Promise.resolve()),
      sendMessage: vi.fn((tabId: number, message: Record<string, unknown>, o?: { frameId?: number }) => {
        sent.push({ tabId, message, ...(o?.frameId === undefined ? {} : { frameId: o.frameId }) });
        return Promise.resolve(message['noad'] === 'last-click' ? click : undefined);
      }),
    },
  } as unknown as ExtensionApi;
  const service = new PopupService({
    api,
    config,
    popupRule: (url, opener) => Promise.resolve(index.popup(url, opener)),
    tabUrl: (id) => Promise.resolve(id === 1 ? OPENER : null),
    state: () => Promise.resolve({ on: true, guard: true }),
    now: () => 5000,
  });
  const ctx = (over: Partial<RpcCallContext> = {}): RpcCallContext => ({
    sender: 'content-script',
    tabId: 1,
    frameId: 0,
    url: OPENER,
    tabUrl: OPENER,
    ...over,
  });
  return { service, api, config, sent, created, ctx };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('PopupService', () => {
  it('lists blocked pop-ups with the reason in words, and opens one once', async () => {
    const { service, created } = setup();
    expect(await service.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://popads.example/a' })).toBe(
      true,
    );
    expect(await service.guard.opened({ sourceTabId: 1, tabId: 10, url: 'https://ads.example/b' })).toBe(
      true,
    );
    const view = await service.recent(1);
    expect(view).toMatchObject({ host: 'video.example', policy: null, guard: true, notice: true });
    expect(view.items.map((i) => [i.kind, i.why])).toEqual([
      [
        'guard',
        'Pop-up guard: you clicked a part of the page that is not a link, and the page opened ads.example.',
      ],
      ['filter', 'Filter ||popads.example^$popup in EasyList.'],
    ]);
    expect(await service.open(1, view.items[0]!.id)).toEqual({ opened: true });
    expect(created).toEqual(['https://ads.example/b']);
    expect(await service.open(2, view.items[0]!.id)).toEqual({ opened: false }); // another tab's
  });

  it('shows one notice per group, and its buttons need the token, the tab, the top frame and the site', async () => {
    const { service, config, sent, created, ctx } = setup();
    await service.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://popads.example/a' });
    await service.guard.opened({ sourceTabId: 1, tabId: 10, url: 'https://popads.example/b' });
    await flush();
    const notices = sent.filter((s) => s.message['noad'] === 'popup-notice');
    expect(notices.map((n) => [n.tabId, n.frameId, n.message['count']])).toEqual([
      [1, 0, 1],
      [1, 0, 2],
    ]);
    const token = notices[1]!.message['token'] as string;
    await expect(service.notice(ctx({ tabId: 2 }), token, 'open')).rejects.toThrow(/expired/);
    await expect(service.notice(ctx({ frameId: 4 }), token, 'open')).rejects.toThrow(/expired/);
    await expect(service.notice(ctx({ tabUrl: 'https://evil.example/' }), token, 'open')).rejects.toThrow(
      /expired/,
    );
    await expect(service.notice(ctx(), 'z'.repeat(32), 'open')).rejects.toThrow(/expired/);
    expect(await service.notice(ctx(), token, 'open')).toEqual({ done: true });
    expect(created).toEqual(['https://popads.example/b']);
    expect(await service.notice(ctx(), token, 'allow')).toEqual({ done: true });
    expect((await config.load()).config.hiding.popups).toEqual([{ host: 'video.example', policy: 'allow' }]);
    // Used up.
    await expect(service.notice(ctx(), token, 'mute')).rejects.toThrow(/expired/);
  });

  it('sends no notice when it is off, and "Don\'t show again" turns it off', async () => {
    const { service, config, sent, ctx } = setup();
    await service.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://popads.example/a' });
    await flush();
    const token = sent.find((s) => s.message['noad'] === 'popup-notice')!.message['token'] as string;
    expect(await service.notice(ctx(), token, 'mute')).toEqual({ done: true });
    expect((await config.load()).config.notifications.popups).toBe(false);
    await service.guard.opened({ sourceTabId: 1, tabId: 10, url: 'https://popads.example/b' });
    await flush();
    expect(sent.filter((s) => s.message['noad'] === 'popup-notice')).toHaveLength(1);
  });

  it('the notice carries the style and the look of the dashboard', async () => {
    const { service, config, sent } = setup();
    await config.update({ ui: { accent: 'plasma', shape: 'frame', theme: 'light', notice: 'slim' } });
    await service.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://popads.example/a' });
    await flush();
    expect(sent.find((s) => s.message['noad'] === 'popup-notice')!.message).toMatchObject({
      style: 'slim',
      look: { theme: 'light', fill: '#ff4fd8', onFill: '#07080d', inkLight: '#c20097', shape: 'frame' },
    });
  });

  it('asks the other frames when the opening frame saw no click, and takes the newest', async () => {
    const { service, api } = setup(null);
    const ages: Record<number, number> = { 3: 900, 4: 40 };
    api.webNavigation = {
      getAllFrames: () => Promise.resolve([{ frameId: 0 }, { frameId: 3 }, { frameId: 4 }, { frameId: 5 }]),
    } as unknown as NonNullable<ExtensionApi['webNavigation']>;
    api.tabs.sendMessage = (_tab, _m, o) => {
      const age = ages[o?.frameId ?? 0];
      return o?.frameId === 5
        ? Promise.reject(new Error('no receiver'))
        : Promise.resolve(age === undefined ? null : { href: o?.frameId === 4 ? null : OPENER, age });
    };
    expect(await service.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://ads.example/a' })).toBe(true);
    expect((await service.recent(1)).items[0]!.why).toContain('not a link');
  });

  it('sets and clears a site policy', async () => {
    const { service } = setup();
    expect(await service.setPolicy('video.example', 'block')).toEqual({
      sites: [{ host: 'video.example', policy: 'block' }],
    });
    expect((await service.recent(1)).policy).toBe('block');
    expect(await service.setPolicy('video.example', null)).toEqual({ sites: [] });
  });
});
