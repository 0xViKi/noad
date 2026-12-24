import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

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

test.describe('Chromium Standard: blocking with bundled lists', () => {
  test('modes, global switch and site pause', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    type State = { settings: { mode: string }; backend: { ready: boolean; active: string[] } };
    // The rulesets are enabled at startup, which may still be running.
    await expect.poll(async () => ((await rpc(ui, 'protection.get')) as State).backend.ready).toBe(true);
    const state = (await rpc(ui, 'protection.get')) as State;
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
    await waitReady(ui);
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
      .toEqual({ ads: 2, trackers: 1, threats: 0, other: 0 });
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
      .toEqual({ ads: 0, trackers: 0, threats: 0, other: 0 });

    const dash = await openExtensionPage('dashboard.html');
    await expect(dash.getByTestId('dash-today')).toHaveText('3');
    await expect(dash.getByTestId('top-domains')).toContainText('adserver.test');
    await dash.getByRole('button', { name: 'Clear statistics' }).click();
    await dash.getByTestId('confirm-clear').click();
    await expect(dash.getByTestId('dash-total')).toHaveText('0');
  });

  test('Statistics section: list contribution, top trackers and the opt-in tracker graph', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#statistics');
    await waitReady(ui);
    await expect(ui.getByTestId('graph-off')).toBeVisible();
    await ui.getByRole('switch', { name: 'Keep per-site data for the tracker graph' }).click();
    await expect(ui.getByTestId('graph-empty')).toBeVisible();

    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, `${AD()}?g1`)).toBe('blocked');
    expect(await loadScript(page, `${TRACKER()}?g2`)).toBe('blocked');
    type Details = { lists: { list: string; count: number }[]; topTrackers: { domain: string }[] };
    await expect
      .poll(async () => ((await rpc(ui, 'stats.details')) as Details).lists.map((l) => l.list).sort())
      .toEqual(expect.arrayContaining(['easylist', 'easyprivacy']));
    type Graph = {
      nodes: { id: string; kind: string }[];
      edges: { source: string; target: string; kind: string }[];
    };
    const graph = (await rpc(ui, 'stats.graph')) as Graph;
    expect(graph.nodes).toEqual(expect.arrayContaining([{ id: 'news.test', kind: 'site', count: 2 }]));
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'news.test', target: 'adserver.test', kind: 'observed' }),
      ]),
    );

    await ui.reload();
    await expect(ui.getByTestId('stats-lists')).toContainText('EasyList');
    await expect(ui.getByTestId('stats-lists')).toContainText('EasyPrivacy');
    await expect(ui.getByTestId('stats-top-trackers')).toContainText('stats.test');
    await expect(ui.getByTestId('tracker-graph')).toBeVisible();
    // Move, zoom and reset: buttons, keys and the wheel change the view, not the data.
    const zoom = ui.getByTestId('graph-zoom');
    await expect(zoom).toHaveText('100%');
    await ui.getByTestId('graph-zoom-in').click();
    await expect(zoom).not.toHaveText('100%');
    await ui.getByTestId('graph-reset').click();
    await expect(zoom).toHaveText('100%');
    await ui.getByTestId('tracker-graph-frame').focus();
    await ui.keyboard.press('+');
    await expect(zoom).not.toHaveText('100%');
    await ui.keyboard.press('0');
    await expect(zoom).toHaveText('100%');
    const frame = (await ui.getByTestId('tracker-graph-frame').boundingBox())!;
    await ui.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await ui.mouse.wheel(0, -300);
    await expect(zoom).not.toHaveText('100%');
    await ui.getByTestId('graph-reset').click();
    await ui.getByRole('button', { name: /^news\.test, site/ }).focus();
    await expect(ui.getByTestId('graph-readout')).toContainText('news.test · site');
    await ui.getByRole('button', { name: 'Show table' }).last().click();
    await expect(ui.getByTestId('graph-table')).toContainText('Observed (blocks)');

    // Turning the breakdown off deletes the per-site data.
    await ui.getByRole('switch', { name: 'Stop keeping per-site data' }).click();
    await expect(ui.getByTestId('graph-off')).toBeVisible();
    await rpc(ui, 'config.update', { stats: { perSiteBreakdown: true } });
    expect(((await rpc(ui, 'stats.graph')) as Graph).nodes).toEqual([]);
  });

  test('a site mode: Aggressive on one site, popup scope switch', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    type State = { backend: { ready: boolean } };
    await expect.poll(async () => ((await rpc(ui, 'protection.get')) as State).backend.ready).toBe(true);
    await rpc(ui, 'sites.set', { host: 'strict.test', patch: { mode: 'aggressive' } });

    const strict = await context.newPage();
    await strict.goto(`http://strict.test:${port}/`);
    const other = await context.newPage();
    await other.goto(`http://news.test:${port}/`);
    // Third-party scripts: blocked on the Aggressive site only.
    expect(await loadScript(strict, `${THIRD_PARTY_LIB()}?s1`)).toBe('blocked');
    expect(await loadScript(other, `${THIRD_PARTY_LIB()}?s2`)).toBe('loaded');
    // Network lists follow the global mode on Chromium Standard (documented).
    expect(await loadScript(strict, `${AD()}?s3`)).toBe('blocked');

    // Back to the global mode.
    await rpc(ui, 'sites.set', { host: 'strict.test', patch: { mode: null } });
    expect(await loadScript(strict, `${THIRD_PARTY_LIB()}?s4`)).toBe('loaded');

    // Global Aggressive, one site set lower: that site loads third-party scripts.
    await rpc(ui, 'protection.update', { mode: 'aggressive' });
    await rpc(ui, 'sites.set', { host: 'news.test', patch: { mode: 'medium' } });
    expect(await loadScript(other, `${THIRD_PARTY_LIB()}?s5`)).toBe('loaded');
    expect(await loadScript(strict, `${THIRD_PARTY_LIB()}?s6`)).toBe('blocked');
    await rpc(ui, 'sites.set', { host: 'news.test', patch: { mode: null } });
    await rpc(ui, 'protection.update', { mode: 'medium' });
  });
});
