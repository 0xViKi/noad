import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/**
 * Real blocking through the bundled static rulesets (Chromium Standard).
 * Rules come from the bundled list snapshots (generic ones, so the test does
 * not depend on HSTS-preloaded hosts, which Chromium upgrades to HTTPS):
 *   EasyList     /adserver.     (Light and up)
 *   EasyPrivacy  /matomo.js     (Medium and up)
 *   StevenBlack  doubleclick.net (Aggressive; navigation is blocked before any HTTPS upgrade)
 */
let server: Server;
let port = 0;
const hits: string[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(`${req.headers.host ?? ''}${req.url ?? ''}`);
    if (new URL(req.url ?? '/', 'http://x').pathname.endsWith('.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* ok */');
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>news</title><p>news');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const AD = () => `http://adserver.test:${port}/ads.js`;
const TRACKER = () => `http://stats.test:${port}/matomo.js`;
const THIRD_PARTY_LIB = () => `http://cdn.thirdparty.test:${port}/lib.js`;

/** Loads a script from the page and reports whether it ran or was blocked. */
function loadScript(page: Page, src: string): Promise<'loaded' | 'blocked'> {
  return page.evaluate(
    (url) =>
      new Promise<'loaded' | 'blocked'>((resolve) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = () => resolve('loaded');
        s.onerror = () => resolve('blocked');
        document.head.append(s);
      }),
    src,
  );
}

async function rpc(page: Page, method: string, params?: unknown): Promise<unknown> {
  return page.evaluate(
    async ([m, p]) => {
      const res = await chrome.runtime.sendMessage<
        unknown,
        { ok: boolean; result?: unknown; error?: unknown }
      >({ noad: 1, method: m, params: p });
      if (!res.ok) throw new Error(JSON.stringify(res.error));
      return res.result;
    },
    [method, params] as const,
  );
}

test.describe('Chromium Standard: blocking with bundled lists', () => {
  test('modes, global switch and site pause', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    const state = (await rpc(ui, 'protection.get')) as {
      settings: { mode: string };
      backend: { active: string[] };
    };
    expect(state.settings.mode).toBe('medium');
    expect(state.backend.active).toEqual(expect.arrayContaining(['easylist', 'easyprivacy']));

    const page = await context.newPage();

    await page.goto(`http://news.test:${port}/`);

    // Medium (default): ads and trackers blocked, ordinary third-party scripts allowed.
    expect(await loadScript(page, AD())).toBe('blocked');
    expect(await loadScript(page, TRACKER())).toBe('blocked');
    expect(await loadScript(page, THIRD_PARTY_LIB())).toBe('loaded');

    // Light: ads only.
    await rpc(ui, 'protection.update', { mode: 'light' });
    expect(await loadScript(page, `${AD()}?2`)).toBe('blocked');
    expect(await loadScript(page, `${TRACKER()}?2`)).toBe('loaded');

    // Aggressive: third-party scripts blocked, hosts list blocks navigation.
    await rpc(ui, 'protection.update', { mode: 'aggressive' });
    expect(await loadScript(page, `${THIRD_PARTY_LIB()}?3`)).toBe('blocked');
    const nav = await context.newPage();
    await expect(nav.goto(`http://doubleclick.net:${port}/`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
    await nav.close();

    // Pause this site: everything on it loads.
    await rpc(ui, 'protection.update', { mode: 'medium' });
    await rpc(ui, 'protection.pauseSite', { hostname: 'news.test', paused: true });
    await page.reload();
    expect(await loadScript(page, `${AD()}?4`)).toBe('loaded');
    await rpc(ui, 'protection.pauseSite', { hostname: 'news.test', paused: false });
    await page.reload();
    expect(await loadScript(page, `${AD()}?5`)).toBe('blocked');

    // Global switch off: nothing is blocked anywhere.
    const off = (await rpc(ui, 'protection.update', { enabled: false })) as { backend: { active: string[] } };
    expect(off.backend.active).toEqual([]);
    expect(await loadScript(page, `${AD()}?6`)).toBe('loaded');
    await rpc(ui, 'protection.update', { enabled: true });
    expect(await loadScript(page, `${AD()}?7`)).toBe('blocked');

    // Blocked requests never reached the server.
    const adHits = hits.filter((h) => h.startsWith('adserver.test')).map((h) => h.split('?')[1]);
    expect(adHits).toEqual(['4', '6']);
  });

  test('counts blocks per page, per day and per domain', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, `${AD()}?s1`)).toBe('blocked');
    expect(await loadScript(page, `${AD()}?s2`)).toBe('blocked');
    expect(await loadScript(page, `${TRACKER()}?s3`)).toBe('blocked');
    expect(await loadScript(page, `${THIRD_PARTY_LIB()}?s4`)).toBe('loaded');

    // The news page is the active tab: find its id the way the popup does.
    await page.bringToFront();
    const tabId = await ui.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return tab!.id!;
    });
    type Summary = { page: { ads: number; trackers: number }; today: { ads: number; trackers: number } };
    await expect
      .poll(async () => ((await rpc(ui, 'stats.summary', { tabId })) as Summary).page)
      .toEqual({ ads: 2, trackers: 1, other: 0 });
    const summary = (await rpc(ui, 'stats.summary', { tabId })) as Summary & {
      topDomain: { domain: string; count: number };
    };
    expect(summary.today).toMatchObject({ ads: 2, trackers: 1 });
    expect(summary.topDomain).toEqual({ domain: 'adserver.test', count: 2 });
    await expect.poll(() => ui.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)).toBe('3');

    // A new page load resets the page counter, not the daily one.
    await page.reload();
    await expect
      .poll(async () => ((await rpc(ui, 'stats.summary', { tabId })) as Summary).page)
      .toEqual({ ads: 0, trackers: 0, other: 0 });

    const dash = await openExtensionPage('dashboard.html');
    await expect(dash.getByTestId('dash-today')).toHaveText('3');
    await expect(dash.getByTestId('top-domains')).toContainText('adserver.test');
    await dash.getByRole('button', { name: 'Clear statistics' }).click();
    await dash.getByTestId('confirm-clear').click();
    await expect(dash.getByTestId('dash-total')).toHaveText('0');
  });
});
