import type { ExtensionApi } from '@noad/browser-adapters';
import { CosmeticIndex, compileListCosmetics } from '@noad/cosmetic-engine';
import { describe, expect, it, vi } from 'vitest';
import { type ClickInfo, POPUP_CLICK_MS, POPUP_WATCH_MS, PopupGuard, guardVerdict } from './popups.ts';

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
    // The guard checks the first web address only; later hops follow the filters.
    expect(await guard.opened({ sourceTabId: 1, tabId: 10, url: 'about:blank' })).toBe(false);
    expect(await guard.navigated(10, 'https://video.example/next')).toBe(false);
    expect(await guard.navigated(10, 'https://ads.example/hop')).toBe(false);
    expect(await guard.navigated(10, 'https://popads.example/x')).toBe(true);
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
