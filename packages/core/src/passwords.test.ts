import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { defaultConfig, type PasswordNoticeMessage } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { PasswordSites } from './passwords.ts';

function area() {
  const data = new Map<string, unknown>();
  return {
    get: (k: string) => Promise.resolve(data.has(k) ? { [k]: structuredClone(data.get(k)) } : {}),
    set: (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) data.set(k, structuredClone(v));
      return Promise.resolve();
    },
    remove: (k: string) => {
      data.delete(k);
      return Promise.resolve();
    },
  };
}

function setup() {
  const local = area();
  const session = area();
  const config = defaultConfig();
  const sent: { tabId: number; message: PasswordNoticeMessage; frameId: number | undefined }[] = [];
  const calls: string[] = [];
  const state = { top: true, back: true, tabs: 2 };
  const make = () =>
    new PasswordSites({
      api: {
        storage: { local, session },
        tabs: {
          sendMessage: (tabId: number, message: PasswordNoticeMessage, o?: { frameId?: number }) => {
            if (!state.top) return Promise.reject(new Error('no receiver'));
            sent.push({ tabId, message, frameId: o?.frameId });
            return Promise.resolve();
          },
          goBack: () => (
            calls.push('back'),
            state.back ? Promise.resolve() : Promise.reject(new Error('no'))
          ),
          remove: () => (calls.push('remove'), Promise.resolve()),
          create: () => (calls.push('create'), Promise.resolve()),
          query: () => Promise.resolve(Array.from({ length: state.tabs }, () => ({}))),
        },
      } as unknown as ExtensionApi,
      config: () => Promise.resolve(config),
    });
  return { s: make(), make, config, local, sent, calls, state };
}

const ctx = (url: string, o: Partial<RpcCallContext> = {}) =>
  ({ sender: 'content-script', tabId: 1, frameId: 0, url, tabUrl: url, ...o }) as RpcCallContext;

describe('PasswordSites (password-field warning)', () => {
  it('warns on a new site, then not after a password was used there', async () => {
    const { s } = setup();
    expect(await s.check('https://login.mybank.example/signin')).toMatchObject({
      kind: 'new',
      site: 'mybank.example',
    });
    await s.used('https://login.mybank.example/signin');
    expect(await s.check('https://www.mybank.example/')).toBeNull();
    expect(await s.count()).toBe(1);
  });

  it('warns about look-alikes of a known brand and of your own sites, and never remembers them', async () => {
    const { s } = setup();
    expect(await s.check('https://paypa1.com/login')).toMatchObject({
      kind: 'lookalike',
      imitates: 'PayPal',
    });
    await s.used('https://paypa1.com/login');
    expect(await s.count()).toBe(0);
    await s.used('https://mybankonline.example/');
    expect(await s.check('https://mybankonIine.example/')).toMatchObject({
      kind: 'lookalike',
      imitates: 'mybankonline.example',
    });
    expect(await s.check('https://mybamkonline.example/')).toMatchObject({ kind: 'lookalike' });
    expect((await s.check('https://unrelated.example/'))?.kind).toBe('new');
  });

  it('warns about unencrypted pages, and is quiet when off, paused or local', async () => {
    const { s, config } = setup();
    await s.used('http://old.example/');
    expect(await s.check('http://old.example/')).toMatchObject({ kind: 'insecure', insecure: true });
    expect(await s.check('http://localhost:8080/')).toBeNull();
    expect(await s.check('chrome://settings/')).toBeNull();
    config.protection.pausedSites = ['new.example'];
    expect(await s.check('https://new.example/')).toBeNull();
    config.privacy.passwordWarning = false;
    expect(await s.check('https://other.example/')).toBeNull();
  });

  it('clears the list', async () => {
    const { s, local } = setup();
    await s.used('https://a.example/');
    expect(await local.get('noad.passwordSites')).toEqual({ 'noad.passwordSites': ['a.example'] });
    await s.clear();
    expect(await s.count()).toBe(0);
    expect(await local.get('noad.passwordSites')).toEqual({});
  });

  it("a frame's warning goes to the main page, or back to the frame when nobody listens there", async () => {
    const { s, sent, state } = setup();
    const frame = ctx('https://login.new.example/', { frameId: 7, tabUrl: 'https://shop.example/' });
    expect(await s.warn(frame)).toBeNull();
    expect(sent).toMatchObject([
      {
        tabId: 1,
        frameId: 0,
        message: { noad: 'password-notice', kind: 'new', site: 'new.example', style: 'card' },
      },
    ]);
    const { token } = sent[0]!.message;
    // The buttons work from the main page only.
    await expect(s.notice(frame, token, 'known')).rejects.toThrow(/expired/);
    expect(await s.notice(ctx('https://shop.example/'), token, 'known')).toEqual({ done: true });
    expect(await s.check('https://new.example/')).toBeNull();

    state.top = false;
    const own = await s.warn({ ...frame, url: 'https://other.example/' });
    expect(own).toMatchObject({ kind: 'new', site: 'other.example' });
    await expect(s.notice(ctx('https://shop.example/'), own!.token, 'known')).rejects.toThrow(/expired/);
    expect(await s.notice({ ...frame, url: 'https://other.example/' }, own!.token, 'known')).toEqual({
      done: true,
    });
  });

  it('"I know this site" ends a look-alike warning, also after the background restarted', async () => {
    const { s, make } = setup();
    const page = ctx('https://paypa1.com/login');
    const m = await s.warn(page);
    expect(m).toMatchObject({ kind: 'lookalike', imitates: 'PayPal' });
    const later = make();
    await expect(later.notice({ ...page, tabId: 2 }, m!.token, 'known')).rejects.toThrow(/expired/);
    await expect(later.notice(ctx('https://evil.example/'), m!.token, 'known')).rejects.toThrow(/expired/);
    await expect(later.notice(page, 'constructor', 'known')).rejects.toThrow(/expired/);
    expect(await later.notice(page, m!.token, 'known')).toEqual({ done: true });
    expect(await later.warn(page)).toBeNull();
  });

  it('"Leave this page" goes back, or closes the tab; the last tab leaves an empty one', async () => {
    const { s, calls, state } = setup();
    const page = ctx('http://old.example/');
    const { token } = (await s.warn(page))!;
    await s.notice(page, token, 'leave');
    expect(calls.splice(0)).toEqual(['back']);
    state.back = false;
    await s.notice(page, token, 'leave');
    expect(calls.splice(0)).toEqual(['back', 'remove']);
    state.tabs = 1;
    await s.notice(page, token, 'close');
    expect(calls).toEqual(['create', 'remove']);
    expect(await s.count()).toBe(0);
  });
});
