import type { ExtensionApi } from '@noad/browser-adapters';
import { CosmeticIndex, compileListCosmetics } from '@noad/cosmetic-engine';
import type { NetworkRule } from '@noad/shared-types';
import { describe, expect, it, vi } from 'vitest';
import {
  type ClickInfo,
  POPUP_CLICK_MS,
  POPUP_UNDER_MS,
  POPUP_WATCH_MS,
  PopupGuard,
  byBrowserControls,
  guardVerdict,
} from './popups.ts';

const LIST = [
  '||popads.example^$popup',
  '||clicks.example^$popup,domain=news.example',
  '@@||popads.example/ok^$popup',
  '||ads.example^', // not a pop-up filter: never closes a tab
].join('\n');

function setup(now = { t: 0 }) {
  const index = new CosmeticIndex([compileListCosmetics('easylist', LIST, 'chromium')]);
  const remove = vi.fn(() => Promise.resolve());
  const onBlocked = vi.fn();
  const guard = new PopupGuard({
    api: { tabs: { create: vi.fn(), remove } } as unknown as ExtensionApi,
    popupRule: (url, opener) => Promise.resolve(index.popup(url, opener)),
    tabUrl: (id) => Promise.resolve(id === 1 ? 'https://news.example/story' : null),
    onBlocked,
    now: () => now.t,
  });
  return { guard, remove, onBlocked, now };
}

describe('PopupGuard', () => {
  it('closes a new tab whose address matches a $popup filter', async () => {
    const { guard, remove, onBlocked } = setup();
    expect(await guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://www.popads.example/go' })).toBe(true);
    expect(remove).toHaveBeenCalledWith(9);
    expect(onBlocked).toHaveBeenCalledWith(
      expect.objectContaining({ openerTabId: 1, url: 'https://www.popads.example/go' }),
    );
    expect(guard.blocked).toBe(1);
  });

  it('follows $domain (the opener), exceptions and plain network rules', async () => {
    const { guard, remove } = setup();
    expect(await guard.opened({ sourceTabId: 1, tabId: 2, url: 'https://clicks.example/x' })).toBe(true);
    expect(await guard.opened({ sourceTabId: 1, tabId: 3, url: 'https://popads.example/ok' })).toBe(false);
    expect(await guard.opened({ sourceTabId: 1, tabId: 4, url: 'https://ads.example/x' })).toBe(false);
    // Unknown opener (not a web page): nothing is checked.
    expect(await guard.opened({ sourceTabId: 5, tabId: 6, url: 'https://popads.example/' })).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('checks the navigations of a blank pop-up for a few seconds only', async () => {
    const { guard, remove, now } = setup();
    expect(await guard.opened({ sourceTabId: 1, tabId: 7, url: 'about:blank' })).toBe(false);
    expect(await guard.navigated(7, 'https://popads.example/a')).toBe(true);
    expect(await guard.opened({ sourceTabId: 1, tabId: 8, url: 'about:blank' })).toBe(false);
    now.t += POPUP_WATCH_MS + 1;
    expect(await guard.navigated(8, 'https://popads.example/a')).toBe(false);
    // A tab no page opened is never checked.
    expect(await guard.navigated(10, 'https://popads.example/a')).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('pop-up guard', () => {
  const click = (href: string | null, age = 100) => ({ href, age });
  it('closes a new tab to another site when the click was not on a link to it', () => {
    expect(guardVerdict('https://ads.example/x', 'https://video.example/watch', click(null))).toEqual({
      kind: 'guard',
      link: null,
    });
    expect(
      guardVerdict('https://ads.example/x', 'https://video.example/', click('https://other.example/a')),
    ).toEqual({ kind: 'guard', link: 'https://other.example/a' });
    // A javascript: link is not a link to a site.
    expect(
      guardVerdict(
        'https://ads.example/x',
        'https://video.example/',
        click(['javascript', 'void(0)'].join(':')),
      ),
    ).toEqual({
      kind: 'guard',
      link: null,
    });
  });

  it('lets through links to that site, the same site, safe services and unexplained tabs', () => {
    const opener = 'https://news.example/story';
    expect(guardVerdict('https://www.other.example/a', opener, click('https://other.example/a'))).toBeNull();
    expect(guardVerdict('https://m.news.example/b', opener, click(null))).toBeNull();
    expect(guardVerdict('https://accounts.google.com/o/oauth2', opener, click(null))).toBeNull();
    expect(guardVerdict('https://twitter.com/intent/tweet', opener, click(null))).toBeNull();
    // No click, or an old one: no evidence, nothing closed.
    expect(guardVerdict('https://ads.example/x', opener, null)).toBeNull();
    expect(guardVerdict('https://ads.example/x', opener, click(null, POPUP_CLICK_MS + 1))).toBeNull();
    expect(guardVerdict('about:blank', opener, click(null))).toBeNull();
  });

  function guardSetup(site: 'block' | 'allow' | null, guardOn = true, last: ClickInfo | null = click(null)) {
    const index = new CosmeticIndex([compileListCosmetics('easylist', LIST, 'chromium')]);
    const remove = vi.fn(() => Promise.resolve());
    const onBlocked = vi.fn();
    const lastClick = vi.fn(() => Promise.resolve(last));
    const guard = new PopupGuard({
      api: { tabs: { create: vi.fn(), remove } } as unknown as ExtensionApi,
      popupRule: (url, opener) => Promise.resolve(index.popup(url, opener)),
      tabUrl: () => Promise.resolve('https://video.example/watch'),
      settings: () => Promise.resolve({ site, guard: guardOn }),
      lastClick,
      onBlocked,
      now: () => 1000,
    });
    return { guard, remove, onBlocked, lastClick };
  }

  it('closes a click-opened ad tab and keeps it in the tab list with the reason', async () => {
    const { guard, remove, lastClick } = guardSetup(null);
    expect(
      await guard.opened({ sourceTabId: 1, sourceFrameId: 3, tabId: 9, url: 'https://ads.example/landing' }),
    ).toBe(true);
    expect(lastClick).toHaveBeenCalledWith(1, 3);
    expect(remove).toHaveBeenCalledWith(9);
    expect(guard.recent(1)).toEqual([
      expect.objectContaining({
        id: 1,
        url: 'https://ads.example/landing',
        reason: { kind: 'guard', link: null },
      }),
    ]);
    expect(guard.find(1, 1)?.url).toBe('https://ads.example/landing');
    guard.forgetTab(1);
    expect(guard.recent(1)).toEqual([]);
  });

  it('follows the site policy and the mode', async () => {
    const block = guardSetup('block');
    expect(
      await block.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://video.example/same-site' }),
    ).toBe(true);
    expect(block.guard.recent(1)[0]?.reason).toEqual({ kind: 'site' });
    const allow = guardSetup('allow');
    expect(await allow.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://popads.example/x' })).toBe(
      false,
    );
    expect(await allow.guard.navigated(9, 'https://popads.example/y')).toBe(false);
    // Light mode: no guard, the filters still apply.
    const light = guardSetup(null, false);
    expect(await light.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://ads.example/x' })).toBe(false);
    expect(light.lastClick).not.toHaveBeenCalled();
    expect(await light.guard.opened({ sourceTabId: 1, tabId: 8, url: 'https://popads.example/x' })).toBe(
      true,
    );
    expect(light.guard.recent(1)[0]?.reason.kind).toBe('filter');
  });
});

describe('pop-up guard: later addresses and tab-under', () => {
  const OPENER = 'https://video.example/watch';
  function setup(clicks: Record<number, ClickInfo | null>, guardOn = true, site: 'block' | null = null) {
    const now = { t: 1000 };
    const remove = vi.fn(() => Promise.resolve());
    const update = vi.fn(() => Promise.resolve());
    const stop = vi.fn(() => Promise.resolve());
    const onlyFilter = { url: '' };
    const guard = new PopupGuard({
      api: { tabs: { create: vi.fn(), remove, update } } as unknown as ExtensionApi,
      popupRule: (url) =>
        Promise.resolve(url === onlyFilter.url ? ({ raw: '||popads.example^$popup' } as NetworkRule) : null),
      isRedirect: async (url) => {
        await new Promise((r) => setTimeout(r, 5));
        return url.includes('/?u=');
      },
      tabUrl: () => Promise.resolve(OPENER),
      settings: () => Promise.resolve({ site, guard: guardOn }),
      lastClick: (tabId) => Promise.resolve(clicks[tabId] ?? null),
      stopNavigation: stop,
      now: () => now.t,
    });
    return { guard, remove, update, stop, now, clicks, onlyFilter };
  }
  const noLink = { href: null, age: 50 };

  it("keeps a tab a button opened through the site's own tracking redirect", async () => {
    const { guard, remove, onlyFilter } = setup({ 1: noLink });
    // A blank tab first, then the redirect; the target can arrive before NoAd knows about it.
    await guard.opened({ sourceTabId: 1, tabId: 9, url: 'about:blank' });
    const hops = [
      guard.navigated(9, 'https://l.video.example/?u=https%3A%2F%2Fshop.example%2F'),
      guard.navigated(9, 'https://shop.example/', true),
    ];
    expect(await Promise.all(hops)).toEqual([false, false]);
    expect(remove).not.toHaveBeenCalled();
    // Filters still check where it goes.
    onlyFilter.url = 'https://popads.example/';
    await guard.opened({ sourceTabId: 1, tabId: 8, url: 'https://l.video.example/?u=x' });
    expect(await guard.navigated(8, 'https://popads.example/', true)).toBe(true);
  });

  it('judges the addresses a tab went to while NoAd still asked about its page', async () => {
    const { guard } = setup({ 1: noLink });
    const own = guard.opened({ sourceTabId: 1, tabId: 9, url: 'about:blank' });
    void guard.navigated(9, 'https://l.video.example/?u=x');
    void guard.navigated(9, 'https://shop.example/', true);
    expect(await own).toBe(false);
    const ad = guard.opened({ sourceTabId: 1, tabId: 8, url: 'about:blank' });
    void guard.navigated(8, 'https://ads.example/');
    expect(await ad).toBe(true);
    const gone = guard.opened({ sourceTabId: 1, tabId: 7, url: 'https://ads.example/' });
    guard.forgetTab(7);
    expect(await gone).toBe(false);
  });

  it("closes an ad that uses another site's tracking redirect", async () => {
    const { guard } = setup({ 1: noLink });
    const url = 'https://l.other.example/?u=https%3A%2F%2Fads.example%2F';
    expect(await guard.opened({ sourceTabId: 1, tabId: 9, url })).toBe(true);
  });

  it('closes a tab that starts on the same site and then goes to an ad', async () => {
    const { guard, remove } = setup({ 1: noLink });
    expect(await guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://video.example/go' })).toBe(false);
    // Not at the start of the hop (it may lead on), but when the ad is there.
    expect(await guard.navigated(9, 'https://ads.example/x')).toBe(false);
    expect(await guard.navigated(9, 'https://ads.example/x', true)).toBe(true);
    expect(remove).toHaveBeenCalledWith(9);
  });

  it('keeps a tab the user opened with a link on the site, or clicked in', async () => {
    const link = setup({ 1: { href: 'https://video.example/out?to=shop', age: 50 } });
    await link.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://video.example/out?to=shop' });
    expect(await link.guard.navigated(9, 'https://shop.example/', true)).toBe(false);

    const own = setup({ 1: noLink });
    await own.guard.opened({ sourceTabId: 1, tabId: 9, url: 'https://video.example/list' });
    own.now.t += 2000;
    own.clicks[9] = { href: 'https://shop.example/', age: 10 };
    expect(await own.guard.navigated(9, 'https://shop.example/')).toBe(false);
    expect(await own.guard.navigated(9, 'https://shop.example/', true)).toBe(false);
    expect(own.remove).not.toHaveBeenCalled();
  });

  it('stops the opener on its way to an ad, and brings the page back when it was too late', async () => {
    const { guard, stop, update } = setup({ 1: noLink });
    await guard.opened({ sourceTabId: 1, tabId: 9, url: OPENER });
    expect(await guard.openerLeaving(1, 'https://ads.example/x')).toBe(true);
    expect(stop).toHaveBeenCalledWith(1);
    expect(guard.recent(1)[0]?.reason).toEqual({ kind: 'guard', link: null, under: true });
    expect(await guard.openerLeft(1, 'https://ads.example/x')).toBe(true);
    expect(update).toHaveBeenCalledWith(1, { url: OPENER });
    expect(guard.recent(1)).toHaveLength(1);
    // The page is back: nothing more is watched.
    expect(await guard.openerLeft(1, 'https://ads.example/x')).toBe(false);
  });

  it('brings the page back when an own address redirects to an ad', async () => {
    const { guard, update } = setup({ 1: noLink });
    await guard.opened({ sourceTabId: 1, tabId: 9, url: OPENER });
    expect(await guard.openerLeaving(1, 'https://video.example/go')).toBe(false);
    expect(await guard.openerLeft(1, 'https://ads.example/x')).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(guard.recent(1)).toHaveLength(1);
  });

  it('lets the opener go where the user clicked, after the time is over, and with the guard off', async () => {
    const link = setup({ 1: noLink });
    await link.guard.opened({ sourceTabId: 1, tabId: 9, url: OPENER });
    link.clicks[1] = { href: 'https://friends.example/a', age: 5 };
    expect(await link.guard.openerLeaving(1, 'https://friends.example/a')).toBe(false);
    expect(await link.guard.openerLeft(1, 'https://friends.example/a')).toBe(false);

    const late = setup({ 1: noLink });
    await late.guard.opened({ sourceTabId: 1, tabId: 9, url: OPENER });
    late.now.t += POPUP_UNDER_MS + 1;
    expect(await late.guard.openerLeaving(1, 'https://ads.example/x')).toBe(false);

    const light = setup({ 1: noLink }, false);
    await light.guard.opened({ sourceTabId: 1, tabId: 9, url: OPENER });
    expect(await light.guard.openerLeaving(1, 'https://ads.example/x')).toBe(false);
    // No pop-up: a page may go where it wants.
    expect(await setup({ 1: noLink }).guard.openerLeaving(1, 'https://ads.example/x')).toBe(false);
  });

  it('knows a navigation from the browser itself', () => {
    const d = { tabId: 1, frameId: 0, url: OPENER };
    expect(byBrowserControls({ ...d, transitionType: 'typed' })).toBe(true);
    expect(
      byBrowserControls({ ...d, transitionType: 'link', transitionQualifiers: ['from_address_bar'] }),
    ).toBe(true);
    expect(
      byBrowserControls({ ...d, transitionType: 'link', transitionQualifiers: ['client_redirect'] }),
    ).toBe(false);
    expect(byBrowserControls(d)).toBe(false);
  });
});
