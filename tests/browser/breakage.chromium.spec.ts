import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 8: "This site may be broken" (first-party blocks, quick reloads, an
 * anti-adblock message) in the popup, and opt-in list recommendations.
 */
test.use({ allSites: true });

const WALL = `<!doctype html><html lang="de-AT"><head><title>wall</title></head><body>
<div id="onetrust-banner-sdk">Wir verwenden Cookies.</div>
<main><p>Ein Artikel über das Wetter.</p></main>
<div class="overlay"><h2>Adblocker erkannt</h2><p>Please <b>disable your ad blocker</b> to continue.</p></div>
</body></html>`;
const PLAIN = `<!doctype html><html lang="en"><head><title>plain</title></head><body>
<p>Nothing to see.</p><img src="/adserver.png?1"><img src="/adserver.png?2"><img src="/adserver.png?3"><img src="/adserver.png?4">
</body></html>`;

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.startsWith('/adserver.')) {
      res.writeHead(200, { 'content-type': 'image/png' }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(path === '/wall' ? WALL : PLAIN);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

type Info = { breakage: string[]; firstPartyBlocks: number };
const tabIdOf = (ui: Page, url: string) =>
  ui.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id ?? -1, url);
const info = async (ui: Page, url: string): Promise<Info> =>
  (await rpc(ui, 'page.info', { tabId: await tabIdOf(ui, url) })) as Info;

test('popup: "This site may be broken" with the signs, and pause on the site', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);

  // An anti-adblock message.
  const wall = await context.newPage();
  const wallUrl = `http://wall.test:${port}/wall`;
  await wall.goto(wallUrl);
  await expect
    .poll(async () => (await info(ui, `${wallUrl}*`)).breakage, { timeout: 10_000 })
    .toEqual(['anti-adblock']);

  // Requests to the site itself blocked (EasyList: /adserver.), then quick reloads.
  const plain = await context.newPage();
  const plainUrl = `http://plain.test:${port}/plain`;
  await plain.goto(plainUrl);
  await expect
    .poll(async () => (await info(ui, `${plainUrl}*`)).firstPartyBlocks, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(3);
  expect((await info(ui, `${plainUrl}*`)).breakage).toContain('first-party');
  await plain.reload();
  await plain.reload();
  await expect
    .poll(async () => (await info(ui, `${plainUrl}*`)).breakage, { timeout: 10_000 })
    .toContain('reloads');

  await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
  const popup = await openExtensionPage('popup.html');
  await plain.bringToFront();
  await popup.reload();
  const hint = popup.getByTestId('may-be-broken');
  await expect(hint).toContainText('This site may be broken');
  await expect(hint).toContainText('blocked requests to this site itself');
  await expect(hint).toContainText('loaded again and again');
  await popup.getByTestId('broken-pause').click();
  await expect(hint).toHaveCount(0);
  const state = (await rpc(ui, 'protection.get')) as { settings: { pausedSites: string[] } };
  expect(state.settings.pausedSites).toContain('plain.test');
});

test('list recommendations: off by default, counted only when on, suggestions in Lists', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  type View = { enabled: boolean; pages: number; consentPages: number; items: { id: string }[] };
  const view = () => rpc(ui, 'recommendations.get') as Promise<View>;

  const page = await context.newPage();
  await page.goto(`http://wall.test:${port}/wall?0`);
  await page.waitForTimeout(2500);
  expect(await view()).toMatchObject({ enabled: false, pages: 0 });

  // Turned on in Settings.
  await ui.goto(ui.url().replace(/#.*$/, '') + '#settings');
  await ui.getByRole('switch', { name: 'List recommendations' }).click();
  await expect.poll(async () => (await view()).enabled).toBe(true);

  for (let i = 1; i <= 5; i++) {
    await page.goto(`http://wall.test:${port}/wall?${i}`);
    await expect.poll(async () => (await view()).pages, { timeout: 10_000 }).toBe(i);
  }
  const v = await view();
  expect(v.consentPages).toBe(5);
  expect(v.items.map((i) => i.id)).toEqual(['cookies']);

  await ui.goto(ui.url().replace(/#.*$/, '') + '#lists');
  const panel = ui.getByTestId('recommendations');
  await expect(panel).toContainText('uBlock filters – Cookie notices');
  await expect(panel).toContainText('5 of 5 pages you opened showed a cookie-consent banner');
  await expect(panel.getByRole('button', { name: 'Subscribe' })).toBeVisible();

  // Off again: the counts are deleted.
  await panel.getByRole('switch', { name: 'List recommendations' }).click();
  await expect.poll(async () => (await view()).enabled).toBe(false);
  await panel.getByRole('switch', { name: 'List recommendations' }).click();
  await expect.poll(async () => (await view()).pages).toBe(0);
});
