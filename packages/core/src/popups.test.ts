import type { ExtensionApi } from '@noad/browser-adapters';
import { CosmeticIndex, compileListCosmetics } from '@noad/cosmetic-engine';
import { describe, expect, it, vi } from 'vitest';
import { POPUP_WATCH_MS, PopupGuard } from './popups.ts';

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
