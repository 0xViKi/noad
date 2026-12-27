import { describe, expect, it, vi } from 'vitest';
import {
  classifySender,
  createRpcClient,
  dispatchRpc,
  listenForRpc,
  RpcError,
  type RpcHandlers,
} from './messaging.ts';
import { createFakeApi } from './testing.ts';
import { defaultConfig } from '@noad/shared-types';

const api = createFakeApi({ id: 'abc' });
const EXT_PAGE = { id: 'abc', url: 'chrome-extension://abc/popup.html' };
const CONTENT = { id: 'abc', url: 'https://example.com/', tab: { id: 7 }, frameId: 0 };

const state = () => ({
  settings: defaultConfig().protection,
  backend: { kind: 'dnr' as const, ready: true, active: [], rules: null, error: null },
  siteScope: 'top' as const,
});

const notInTest = (): never => {
  throw new Error('not in test');
};

function handlers(overrides: Partial<RpcHandlers> = {}): RpcHandlers {
  return {
    'system.ping': () => ({ pong: true, time: 1 }),
    'picker.start': notInTest,
    'picker.save': notInTest,
    'picker.undo': notInTest,
    'popups.recent': notInTest,
    'popups.setPolicy': notInTest,
    'popups.open': notInTest,
    'popups.notice': notInTest,
    'messages.list': notInTest,
    'messages.clear': notInTest,
    'messages.read': notInTest,
    'messages.focus': notInTest,
    'messages.act': notInTest,
    'messages.notice': notInTest,
    'myFilters.get': notInTest,
    'myFilters.remove': notInTest,
    'myFilters.add': notInTest,
    'myDomains.get': notInTest,
    'urlskip.resolve': notInTest,
    'ui.systemDark': notInTest,
    'forget.site': notInTest,
    'page.recorders': notInTest,
    'password.check': notInTest,
    'password.used': notInTest,
    'password.notice': notInTest,
    'password.clear': notInTest,
    'https.get': notInTest,
    'zapper.start': notInTest,
    'zapper.zap': notInTest,
    'zapper.undo': notInTest,
    'hiding.temp': notInTest,
    'hiding.tempAll': notInTest,
    'hiding.tempRemove': notInTest,
    'hiding.tempClear': notInTest,
    'hiding.tempKeep': notInTest,
    'hiding.unlock': notInTest,
    'page.loaded': notInTest,
    'hiding.setAnnoyances': notInTest,
    'https.clear': notInTest,
    'myDomains.add': notInTest,
    'myDomains.import': notInTest,
    'myDomains.remove': notInTest,
    'logger.read': notInTest,
    'logger.clear': notInTest,
    'cosmetic.page': () => null,
    'page.report': () => null,
    'page.info': () => ({
      paywall: false,
      contentCost: [],
      firstPartyBlocks: 0,
      breakage: [],
      recorders: [],
    }),
    'cosmetic.generic': () => ({ injected: 0 }),
    'capabilities.get': () => {
      throw new Error('not in test');
    },
    'config.get': () => ({ config: defaultConfig(), diagnostics: [] }),
    'config.update': () => defaultConfig(),
    'onboarding.complete': () => defaultConfig(),
    'protection.get': () => state(),
    'protection.update': () => state(),
    'protection.pauseSite': () => state(),
    'sites.set': () => state(),
    'sites.reset': () => state(),
    'protection.allowlistOnly': () => state(),
    'blocked.info': () => null,
    'blocked.proceed': notInTest,
    'dns.check': notInTest,
    'rules.simulate': notInTest,
    'myFilters.view': notInTest,
    'myFilters.save': notInTest,
    'myFilters.version': notInTest,
    'sessionRules.get': notInTest,
    'backup.importPreview': notInTest,
    'diagnostics.get': notInTest,
    'diagnostics.clearLog': notInTest,
    'sessionRules.add': notInTest,
    'sessionRules.remove': notInTest,
    'sessionRules.clear': notInTest,
    'security.site': notInTest,
    'security.check': notInTest,
    'security.downloads': notInTest,
    'privacy.get': notInTest,
    'stats.details': notInTest,
    'stats.graph': notInTest,
    'perf.get': notInTest,
    'activity.read': notInTest,
    'activity.clear': notInTest,
    'notifications.state': notInTest,
    'recommendations.get': notInTest,
    'recommendations.clear': notInTest,
    'myFilters.addRule': notInTest,
    'backup.export': notInTest,
    'backup.import': notInTest,
    'reader.toggle': notInTest,
    'reader.state': notInTest,
    'reader.savePrefs': notInTest,
    'reader.fonts': notInTest,
    'reader.get': notInTest,
    'reader.setDefaults': notInTest,
    'reader.setSite': notInTest,
    'privacy.update': notInTest,
    'privacy.setBrowser': notInTest,
    'profiles.get': notInTest,
    'profiles.saveProtection': notInTest,
    'profiles.applyProtection': notInTest,
    'profiles.saveSite': notInTest,
    'profiles.rename': notInTest,
    'profiles.duplicate': notInTest,
    'profiles.delete': notInTest,
    'profiles.assign': notInTest,
    'profiles.export': notInTest,
    'profiles.import': notInTest,
    'stats.summary': () => {
      throw new Error('not in test');
    },
    'stats.overview': () => {
      throw new Error('not in test');
    },
    'stats.clear': () => {
      throw new Error('not in test');
    },
    'lists.get': notInTest,
    'lists.update': notInTest,
    'lists.rollback': notInTest,
    'lists.acceptHeld': notInTest,
    'lists.discardHeld': notInTest,
    'lists.setEnabled': notInTest,
    'lists.setAutoUpdate': notInTest,
    'lists.addCustom': notInTest,
    'lists.importCustom': notInTest,
    'lists.removeCustom': notInTest,
    'lists.budget': notInTest,
    'lists.intelligence': notInTest,
    'lists.noad': notInTest,
    'backup.preview': notInTest,
    'backup.apply': notInTest,
    'config.backups': notInTest,
    'config.restore': notInTest,
    ...overrides,
  };
}

describe('classifySender', () => {
  it('recognises extension pages by browser-provided URL', () => {
    expect(classifySender(api, EXT_PAGE)).toBe('extension-page');
    expect(classifySender(api, { ...EXT_PAGE, tab: { id: 3 } })).toBe('extension-page'); // dashboard in a tab
  });
  it('treats an extension page framed by a web page as embedded', () => {
    const framed = { ...EXT_PAGE, frameId: 2, tab: { id: 3, url: 'https://news.example/' } };
    expect(classifySender(api, framed)).toBe('embedded-page');
    // Framed by one of NoAd's own pages, or the top frame: an extension page.
    expect(classifySender(api, { ...framed, tab: { id: 3, url: EXT_PAGE.url } })).toBe('extension-page');
    expect(classifySender(api, { ...framed, frameId: 0 })).toBe('extension-page');
  });
  it('treats tab-hosted senders on web origins as content scripts', () => {
    expect(classifySender(api, CONTENT)).toBe('content-script');
  });
  it('rejects other extensions and unidentifiable senders', () => {
    expect(classifySender(api, { ...EXT_PAGE, id: 'evil' })).toBeNull();
    expect(classifySender(api, { id: 'abc' })).toBeNull();
  });
  it('is not fooled by look-alike URLs', () => {
    expect(
      classifySender(api, { id: 'abc', url: 'https://chrome-extension.abc.example/', tab: { id: 1 } }),
    ).toBe('content-script');
  });
});

describe('dispatchRpc', () => {
  it('dispatches valid requests', async () => {
    const r = await dispatchRpc(api, handlers(), { noad: 1, method: 'system.ping' }, EXT_PAGE);
    expect(r).toEqual({ ok: true, result: { pong: true, time: 1 } });
  });

  it('rejects unknown and prototype-named methods', async () => {
    for (const method of ['nope', 'toString', '__proto__', 'constructor']) {
      const r = await dispatchRpc(api, handlers(), { noad: 1, method }, EXT_PAGE);
      expect(r).toMatchObject({ ok: false, error: { code: 'NOAD-R001' } });
    }
  });

  it('enforces sender context: content scripts cannot change config', async () => {
    const update = vi.fn(() => defaultConfig());
    const r = await dispatchRpc(
      api,
      handlers({ 'config.update': update }),
      { noad: 1, method: 'config.update', params: { ui: { theme: 'dark' } } },
      CONTENT,
    );
    expect(r).toMatchObject({ ok: false, error: { code: 'NOAD-R003' } });
    expect(update).not.toHaveBeenCalled();
  });

  it('validates params strictly', async () => {
    const update = vi.fn(() => defaultConfig());
    const h = handlers({ 'config.update': update });
    for (const params of [
      { ui: { theme: 'neon' } },
      { schemaVersion: 9 },
      'x',
      { stats: { retentionDays: 1e9 } },
    ]) {
      const r = await dispatchRpc(api, h, { noad: 1, method: 'config.update', params }, EXT_PAGE);
      expect(r).toMatchObject({ ok: false, error: { code: 'NOAD-R002' } });
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects malformed envelopes', async () => {
    const r = await dispatchRpc(api, handlers(), { noad: 1, method: 'system.ping', extra: 1 }, EXT_PAGE);
    expect(r).toMatchObject({ ok: false, error: { code: 'NOAD-R002' } });
  });

  it('reports handler failures without stack traces', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await dispatchRpc(api, handlers(), { noad: 1, method: 'capabilities.get' }, EXT_PAGE);
    expect(r).toEqual({ ok: false, error: { code: 'NOAD-R004', message: 'not in test' } });
  });
});

describe('listenForRpc + client', () => {
  it('ignores messages that are not noad RPC so other listeners can answer', () => {
    const fake = createFakeApi({ id: 'abc' });
    listenForRpc(fake, handlers());
    const listener = (fake.runtime.onMessage as unknown as { listeners: Array<(...a: unknown[]) => unknown> })
      .listeners[0]!;
    expect(listener({ hello: 1 }, EXT_PAGE, () => {})).toBe(false);
    expect(listener({ noad: 1, method: 'system.ping' }, EXT_PAGE, () => {})).toBe(true);
  });

  it('client round-trips through the server', async () => {
    const fake = createFakeApi({ id: 'abc' });
    listenForRpc(fake, handlers());
    const listener = (fake.runtime.onMessage as unknown as { listeners: Array<(...a: unknown[]) => unknown> })
      .listeners[0]!;
    fake.runtime.sendMessage = (msg) =>
      new Promise((resolve) => {
        listener(msg, EXT_PAGE, resolve);
      });
    const client = createRpcClient(fake);
    await expect(client.call('system.ping')).resolves.toEqual({ pong: true, time: 1 });
    await expect(client.call('config.update', { ui: { theme: 'bogus' as 'dark' } })).rejects.toBeInstanceOf(
      RpcError,
    );
  });
});
