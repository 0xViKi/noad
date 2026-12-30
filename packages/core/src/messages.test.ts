import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import type { BlockedInfo, PageNoticeMessage } from '@noad/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { MESSAGES_KEY, MessageService } from './messages.ts';
import { PrivatePages } from './private-pages.ts';

const BAD: BlockedInfo = {
  url: 'http://bad.test/x',
  host: 'bad.test',
  reason: { kind: 'network', text: '||bad.test^', listId: 'threat', line: 3, inferred: false },
} as unknown as BlockedInfo;

interface Tab {
  id: number;
  url?: string;
  windowId: number;
  active: boolean;
  incognito: boolean;
}
type Nav = { tabId: number; frameId: number; url: string };

/** Tabs 1 (normal), 5 and 6 (private window 2). */
function setup(opts: { back?: boolean; popup?: boolean; messages?: boolean; openPopup?: boolean } = {}) {
  const tabs = new Map<number, Tab>([
    [1, { id: 1, url: 'https://news.test/', windowId: 1, active: true, incognito: false }],
    [5, { id: 5, url: 'https://start.test/', windowId: 2, active: false, incognito: true }],
    [6, { id: 6, windowId: 2, active: true, incognito: true }],
  ]);
  const on = { committed: [] as ((n: Nav) => void)[], removed: [] as ((id: number) => void)[] };
  const target: ((n: { tabId: number; sourceTabId: number }) => void)[] = [];
  const session = createFakeApi().storage.session!;
  const sent: { tabId: number; message: PageNoticeMessage }[] = [];
  const event = <T>(list: T[]) => ({ addListener: (f: T) => void list.push(f) });
  const api = {
    storage: { session },
    tabs: {
      create: vi.fn((p: { url?: string }) => Promise.resolve({ id: 9, ...p })),
      get: (id: number) => (tabs.has(id) ? Promise.resolve(tabs.get(id)) : Promise.reject(new Error('gone'))),
      query: (q: { windowId?: number }) =>
        Promise.resolve(
          [...tabs.values()].filter((t) => q.windowId === undefined || t.windowId === q.windowId),
        ),
      goBack: vi.fn(() => (opts.back === false ? Promise.reject(new Error('no page')) : Promise.resolve())),
      update: vi.fn(() => Promise.resolve()),
      remove: vi.fn((id: number) => {
        tabs.delete(id);
        on.removed.forEach((f) => f(id));
        return Promise.resolve();
      }),
      onRemoved: event(on.removed),
      sendMessage: vi.fn((tabId: number, message: PageNoticeMessage) => {
        sent.push({ tabId, message });
        return Promise.resolve(true);
      }),
    },
    webNavigation: {
      onCommitted: event(on.committed),
      onCreatedNavigationTarget: event(target),
      getFrame: ({ tabId }: { tabId: number }) => Promise.resolve({ url: tabs.get(tabId)?.url ?? '' }),
    },
    action: {
      openPopup: vi.fn(() => (opts.popup === false ? Promise.reject(new Error('no')) : Promise.resolve())),
    },
  };
  const allowPage = vi.fn(() => Promise.resolve());
  const allowPopups = vi.fn(() => Promise.resolve());
  const knowSite = vi.fn(() => Promise.resolve());
  const alert = vi.fn();
  let time = 1000;
  const deps = {
    api: api as unknown as ExtensionApi,
    now: () => time,
    prefs: () => Promise.resolve({ messages: opts.messages ?? true, openPopup: opts.openPopup ?? true }),
    isThreat: (id: string) => id === 'threat',
    allowPage,
    allowPopups,
    knowSite,
    alert,
  };
  const messages = new MessageService(deps);
  const pages = new PrivatePages({
    api: api as unknown as ExtensionApi,
    messages,
    alert,
    look: () => Promise.resolve({ style: 'card', look: {} as never }),
    wait: () => Promise.resolve(),
  });
  pages.start();
  return {
    api,
    tabs,
    sent,
    session,
    messages,
    pages,
    allowPage,
    allowPopups,
    knowSite,
    alert,
    deps,
    commit: (tabId: number, url: string) => on.committed.forEach((f) => f({ tabId, frameId: 0, url })),
    opened: (tabId: number, sourceTabId: number) => target.forEach((f) => f({ tabId, sourceTabId })),
    pass: (ms: number) => (time += ms),
  };
}
const popupMsg = (url: string) => ({ kind: 'popup' as const, url, why: 'A rule.', opener: 'news.test' });

describe('MessageService', () => {
  it('counts the same pop-up in one message, newest first, and keeps the list for the session only', async () => {
    const s = setup();
    await s.messages.add(1, 'a.test', popupMsg('https://a.test/1'));
    await s.messages.add(1, 'b.test', popupMsg('https://b.test/1'));
    await s.messages.read(1);
    await s.messages.add(1, 'a.test', popupMsg('https://a.test/1'));
    const list = await s.messages.list(false);
    expect(list.map((m) => [m.host, m.count, m.fresh])).toEqual([
      ['a.test', 2, true],
      ['b.test', 1, true],
    ]);
    // The background restarted: the same list.
    expect(await new MessageService(s.deps).list(false)).toEqual(list);
  });

  it('shows private messages in private windows only, and deletes them with their tab', async () => {
    const s = setup();
    await s.messages.add(1, 'a.test', popupMsg('https://a.test/1'));
    await s.messages.page(5, BAD);
    expect((await s.messages.list(false)).map((m) => m.host)).toEqual(['a.test']);
    expect((await s.messages.list(true)).map((m) => m.host)).toEqual(['bad.test', 'a.test']);
    // Clear all in a normal window keeps what it does not show.
    await s.messages.clear(false);
    expect((await s.messages.list(true)).map((m) => m.host)).toEqual(['bad.test']);
    await s.messages.forgetTab(5);
    expect(await s.messages.list(true)).toEqual([]);
    expect(JSON.stringify(await s.session.get(MESSAGES_KEY))).not.toContain('bad.test');
  });

  it('adds nothing for a tab that is gone: nobody knows if it was private', async () => {
    const s = setup();
    expect(await s.messages.page(77, BAD)).toBeNull();
    expect(await s.messages.list(true)).toEqual([]);
  });

  it('runs only the buttons of that kind of message', async () => {
    const s = setup();
    const pop = (await s.messages.add(1, 'a.test', popupMsg('https://a.test/1')))!;
    const pw = (await s.messages.add(1, 'x.test', {
      kind: 'password',
      check: 'lookalike',
      site: 'x.test',
      imitates: 'y.test',
    }))!;
    expect(await s.messages.act(pop.id, 'proceed')).toEqual({ done: false });
    expect(await s.messages.act(pop.id, 'open')).toEqual({ done: true });
    expect(s.api.tabs.create).toHaveBeenCalledWith({ url: 'https://a.test/1', windowId: 1 });
    expect(await s.messages.act(pop.id, 'allow')).toEqual({ done: true });
    expect(s.allowPopups).toHaveBeenCalledWith('news.test');
    expect(await s.messages.act(pw.id, 'known')).toEqual({ done: true });
    expect(s.knowSite).toHaveBeenCalledWith('x.test');
    const page = (await s.messages.page(1, BAD))!;
    // The tab shows no error page: there is nothing to close.
    expect(await s.messages.act(page.id, 'close')).toEqual({ done: false });
    expect(await s.messages.act(page.id, 'proceed')).toEqual({ done: true });
    expect(s.allowPage).toHaveBeenCalledWith(1, 'bad.test');
    expect(s.api.tabs.update).toHaveBeenCalledWith(1, { url: BAD.url });
    await expect(s.messages.act(99, 'open')).rejects.toThrow('no longer there');
  });
});

describe('PrivatePages', () => {
  it('a link in the same tab: goes back and shows the notice there', async () => {
    const s = setup();
    s.commit(5, 'https://start.test/');
    await s.pages.blocked(5, BAD);
    expect(s.api.tabs.goBack).toHaveBeenCalledWith(5);
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]).toMatchObject({
      tabId: 5,
      message: {
        noad: 'page-notice',
        host: 'bad.test',
        danger: true,
        why: 'This site is on a malware or phishing list. NoAd returned you to this page.',
      },
    });
    expect(s.api.action.openPopup).not.toHaveBeenCalled();
  });

  it('a link in a new tab: closes it and shows the notice on the page with the link', async () => {
    const s = setup({ back: false });
    s.commit(5, 'https://start.test/');
    s.opened(6, 5);
    await s.pages.blocked(6, BAD);
    expect(s.api.tabs.remove).toHaveBeenCalledWith(6);
    expect(s.sent.map((x) => x.tabId)).toEqual([5]);
    expect(s.sent[0]!.message.why).toContain('NoAd closed the new tab.');
    expect(await s.messages.list(true)).toMatchObject([{ host: 'bad.test', tabId: 5, waiting: false }]);
  });

  it('no page before: "!" on the button, and the popup opens on the message with a countdown', async () => {
    const s = setup();
    await s.pages.blocked(6, BAD);
    expect(s.api.tabs.goBack).not.toHaveBeenCalled();
    expect(s.alert).toHaveBeenCalledWith(6, true);
    expect(s.api.action.openPopup).toHaveBeenCalledWith({ windowId: 2 });
    const [m] = await s.messages.list(true);
    expect(m).toMatchObject({ waiting: true, tabId: 6 });
    expect(await s.messages.focus(6)).toEqual({ id: m!.id, countdown: true });
    // The user opens the popup again: the message, without the countdown.
    expect(await s.messages.focus(6)).toEqual({ id: m!.id, countdown: false });
    // Another page loaded there: nothing to show, no "!".
    s.commit(6, 'https://ok.test/');
    await vi.waitFor(async () => expect(await s.messages.focus(6)).toBeNull());
    expect(s.alert).toHaveBeenLastCalledWith(6, false);
  });

  it('no countdown for the only tab of the window, or when the popup was opened late', async () => {
    const s = setup();
    s.tabs.delete(5);
    await s.pages.blocked(6, BAD);
    expect(await s.messages.focus(6)).toMatchObject({ countdown: false });

    const late = setup();
    await late.pages.blocked(6, BAD);
    late.pass(6000);
    expect(await late.messages.focus(6)).toMatchObject({ countdown: false });
  });

  it('the browser does not open the popup: the "!" leads to the same message', async () => {
    const s = setup({ popup: false });
    await s.pages.blocked(6, BAD);
    expect(s.alert).toHaveBeenLastCalledWith(6, true);
    expect(await s.messages.focus(6)).toMatchObject({ countdown: false });
  });

  it('Settings → Messages, "Open the popup by itself" off: the "!" leads to the message', async () => {
    const s = setup({ openPopup: false });
    await s.pages.blocked(6, BAD);
    expect(s.api.action.openPopup).not.toHaveBeenCalled();
    expect(s.alert).toHaveBeenCalledWith(6, true);
    expect(await s.messages.focus(6)).toMatchObject({ countdown: false });
  });

  it('Messages off: keeps nothing and opens nothing; the notice still has "Proceed once"', async () => {
    const s = setup({ messages: false });
    await s.pages.blocked(6, BAD);
    expect(s.api.action.openPopup).not.toHaveBeenCalled();
    expect(s.alert).toHaveBeenCalledWith(6, true);
    s.commit(5, 'https://start.test/');
    await s.pages.blocked(5, BAD);
    expect(s.sent[0]?.message).toMatchObject({ host: 'bad.test', details: false });
    const ctx = { tabId: 5, frameId: 0, tabUrl: 'https://start.test/' } as unknown as RpcCallContext;
    expect(await s.pages.notice(ctx, s.sent[0]!.message.token, 'proceed')).toEqual({ done: true });
    expect(s.allowPage).toHaveBeenCalledWith(5, 'bad.test');
    expect(await s.messages.list(true)).toEqual([]);
    expect(JSON.stringify(await s.session.get(MESSAGES_KEY))).not.toContain('bad.test');
  });

  it('the notice’s buttons work only from its own page', async () => {
    const s = setup();
    s.commit(5, 'https://start.test/');
    await s.pages.blocked(5, BAD);
    const { token } = s.sent[0]!.message;
    const ctx = (over: Partial<RpcCallContext> = {}): RpcCallContext => ({
      sender: 'content-script',
      tabId: 5,
      frameId: 0,
      url: 'https://start.test/',
      tabUrl: 'https://start.test/',
      ...over,
    });
    for (const [c, t] of [
      [ctx({ tabId: 1 }), token],
      [ctx({ frameId: 3 }), token],
      [ctx({ url: 'https://other.test/', tabUrl: 'https://other.test/' }), token],
      [ctx(), 'x'.repeat(32)],
    ] as const)
      await expect(s.pages.notice(c, t, 'proceed')).rejects.toThrow('expired');
    expect(s.allowPage).not.toHaveBeenCalled();
    expect(await s.pages.notice(ctx(), token, 'proceed')).toEqual({ done: true });
    expect(s.allowPage).toHaveBeenCalledWith(5, 'bad.test');
    expect(s.api.tabs.update).toHaveBeenCalledWith(5, { url: BAD.url });
    // Once only.
    await expect(s.pages.notice(ctx(), token, 'proceed')).rejects.toThrow('expired');
  });
});
