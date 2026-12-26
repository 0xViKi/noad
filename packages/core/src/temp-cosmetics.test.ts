import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { describe, expect, it } from 'vitest';
import { defaultConfig, toolLook } from '@noad/shared-types';
import { TempCosmetics, permanentFilter } from './temp-cosmetics.ts';

type Commit = (d: { tabId: number; frameId: number; url: string }) => void;

function setup(url = 'https://www.example.com/a') {
  const session = new Map<string, unknown>();
  const css: { op: 'insert' | 'remove'; tabId: number; css: string }[] = [];
  const scripts: unknown[] = [];
  const commits: Commit[] = [];
  const removed: ((tabId: number) => void)[] = [];
  const kept: string[] = [];
  const tabUrl = { value: url };
  const area = {
    get: (k: string) => Promise.resolve(session.has(k) ? { [k]: session.get(k) } : {}),
    set: (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) session.set(k, structuredClone(v));
      return Promise.resolve();
    },
    remove: () => Promise.resolve(),
  };
  const api = {
    storage: { local: area, session: area },
    tabs: {
      get: () => Promise.resolve({ id: 7, url: tabUrl.value }),
      onRemoved: { addListener: (f: (id: number) => void) => removed.push(f) },
    },
    webNavigation: { onCommitted: { addListener: (f: Commit) => commits.push(f) } },
    scripting: {
      executeScript: (d: unknown) => {
        scripts.push(d);
        return Promise.resolve([{ result: { unlocked: true, backdrops: 1 } }]);
      },
      insertCSS: (d: { target: { tabId: number }; css: string }) => {
        css.push({ op: 'insert', tabId: d.target.tabId, css: d.css });
        return Promise.resolve();
      },
      removeCSS: (d: { target: { tabId: number }; css: string }) => {
        css.push({ op: 'remove', tabId: d.target.tabId, css: d.css });
        return Promise.resolve();
      },
    },
  } as unknown as ExtensionApi;
  const svc = new TempCosmetics({
    api,
    look: () => Promise.resolve(toolLook(defaultConfig().ui)),
    myFilters: {
      addMyFilter: (f) => {
        kept.push(f);
        return Promise.resolve(kept);
      },
    },
  });
  svc.start();
  const token = async () => {
    await svc.startZapper(7);
    const call = scripts.find((s) => (s as { args?: unknown[] }).args !== undefined) as { args: string[] };
    return call.args[0]!;
  };
  const ctx = (u = tabUrl.value): RpcCallContext =>
    ({ sender: 'content-script', tabId: 7, frameId: 0, url: u, tabUrl: u }) as unknown as RpcCallContext;
  return { svc, css, scripts, commits, removed, kept, tabUrl, token, ctx, session };
}

describe('TempCosmetics (zapper)', () => {
  it('starts the zapper in the top frame with a fresh token', async () => {
    const t = setup();
    const token = await t.token();
    expect(token).toMatch(/^[a-z0-9]{32}$/);
    expect(t.scripts[0]).toMatchObject({ target: { tabId: 7, frameIds: [0] }, files: ['zapper.js'] });
  });

  it('refuses zapper start on pages that are not web pages', async () => {
    const t = setup('chrome://settings/');
    await expect(t.svc.startZapper(7)).rejects.toThrow(/web pages/);
  });

  it('keeps a zapped selector for the site in that tab and hides it at once', async () => {
    const t = setup();
    const token = await t.token();
    expect(await t.svc.zap(t.ctx(), token, '.ad-box')).toEqual({ count: 1 });
    expect(t.css.at(-1)).toEqual({ op: 'insert', tabId: 7, css: '.ad-box{display:none!important}' });
    expect(await t.svc.view(7)).toEqual({ host: 'www.example.com', selectors: ['.ad-box'] });
  });

  it('refuses a wrong token, another site, and unsafe selectors', async () => {
    const t = setup();
    const token = await t.token();
    await expect(t.svc.zap(t.ctx(), 'x'.repeat(32), '.a')).rejects.toThrow(/session has ended/);
    await expect(t.svc.zap(t.ctx('https://other.test/'), token, '.a')).rejects.toThrow(/page changed/);
    await expect(t.svc.zap(t.ctx(), token, 'div{}body')).rejects.toThrow();
    await expect(t.svc.zap(t.ctx(), token, 'div:has-text(x)')).rejects.toThrow(/plain CSS/);
    expect(t.css).toEqual([]);
  });

  it('forgets the filters and the session at each new page load, not when a frame loads', async () => {
    const t = setup();
    const token = await t.token();
    await t.svc.zap(t.ctx(), token, '#banner');
    t.css.length = 0;
    const settle = () => new Promise((r) => setTimeout(r, 0));
    t.commits[0]!({ tabId: 7, frameId: 3, url: 'https://www.example.com/frame' });
    t.commits[0]!({ tabId: 8, frameId: 0, url: 'https://www.example.com/a' });
    await settle();
    expect((await t.svc.view(7)).selectors).toEqual(['#banner']);
    t.commits[0]!({ tabId: 7, frameId: 0, url: 'https://www.example.com/a' }); // a reload
    await settle();
    expect(t.css).toEqual([]);
    expect((await t.svc.view(7)).selectors).toEqual([]);
    expect(t.session.get('noad.tempCosmetic')).toEqual({});
    await expect(t.svc.zap(t.ctx(), token, '#banner')).rejects.toThrow(/session has ended/);
  });

  it('undoes, removes, clears, and forgets a closed tab', async () => {
    const t = setup();
    const token = await t.token();
    await t.svc.zap(t.ctx(), token, '.a');
    await t.svc.zap(t.ctx(), token, '.b');
    await t.svc.zap(t.ctx(), token, '.c');
    expect(await t.svc.undoZap(t.ctx(), token, '.c')).toEqual({ removed: true });
    expect(t.css.at(-1)).toMatchObject({ op: 'remove', css: '.c{display:none!important}' });
    expect((await t.svc.removeTemp(7, undefined, '.a')).selectors).toEqual(['.b']);
    await t.svc.zap(t.ctx(), token, '.d');
    expect((await t.svc.clear(7)).selectors).toEqual([]);
    await t.svc.zap(t.ctx(), token, '.e');
    t.removed[0]!(7);
    await new Promise((r) => setTimeout(r, 0));
    expect(await t.svc.all()).toEqual([]);
  });

  it('keeps a temporary filter for good at the chosen scope', async () => {
    const t = setup('https://news.example.co.uk/x');
    const token = await t.token();
    await t.svc.zap(t.ctx(), token, '.promo');
    await t.svc.zap(t.ctx(), token, '.sticky');
    await t.svc.zap(t.ctx(), token, '.chat');
    expect(await t.svc.keep(7, undefined, '.promo', 'site')).toEqual({
      filter: 'news.example.co.uk##.promo',
    });
    expect(await t.svc.keep(7, undefined, '.sticky', 'domain')).toEqual({ filter: 'example.co.uk##.sticky' });
    expect(await t.svc.keep(7, undefined, '.chat', 'all')).toEqual({ filter: '##.chat' });
    expect(t.kept).toEqual(['news.example.co.uk##.promo', 'example.co.uk##.sticky', '##.chat']);
    expect((await t.svc.view(7)).selectors).toEqual([]);
    await expect(t.svc.keep(7, undefined, '.gone', 'site')).rejects.toThrow(/no longer exists/);
  });

  it('runs Unlock page in the top frame', async () => {
    const t = setup();
    expect(await t.svc.unlock(7)).toEqual({ unlocked: true, backdrops: 1 });
    expect(t.scripts.at(-1)).toMatchObject({ target: { tabId: 7, frameIds: [0] } });
  });
});

describe('permanentFilter', () => {
  it('names the host, the registrable domain, or no site', () => {
    expect(permanentFilter('a.b.example.com', '.x', 'site')).toBe('a.b.example.com##.x');
    expect(permanentFilter('a.b.example.com', '.x', 'domain')).toBe('example.com##.x');
    expect(permanentFilter('a.b.example.com', '.x', 'all')).toBe('##.x');
  });
});
