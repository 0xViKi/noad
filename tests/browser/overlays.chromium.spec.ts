import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 5 exit fixtures (shared with Firefox, `tests/fixtures/pages`): cookie
 * banner, newsletter modal and sticky ad hidden by the bundled lists in Strong
 * mode, scrolling given back, consent never clicked, false positives kept, a
 * site's own dialog left locked, SPA navigation, the paywall note, and the
 * content-script budget.
 */
test.use({ allSites: true });

const PAGES = new URL('../fixtures/pages/', import.meta.url);
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const name = path.startsWith('/spa') ? 'spa' : path.slice(1) || 'idle';
    let body: Buffer;
    try {
      body = readFileSync(new URL(`${name}.html`, PAGES));
    } catch {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const shown = (page: Page, id: string) =>
  page.evaluate((i) => {
    const el = document.getElementById(i);
    return el !== null && el.getClientRects().length > 0;
  }, id);
const overflowY = (page: Page) => page.evaluate(() => getComputedStyle(document.body).overflowY);

async function setMode(ui: Page, mode: string): Promise<void> {
  await rpc(ui, 'protection.update', { mode });
  await waitReady(ui);
}

test('Strong mode: banners, modals and sticky ads hidden, scrolling back, consent never given', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const page = await context.newPage();

  // Medium: annoyance lists are off, so the banner shows and the page stays locked.
  await page.goto(`http://overlays.test:${port}/overlays`);
  await expect.poll(() => shown(page, 'sticky')).toBe(false); // EasyList (all modes)
  expect(await shown(page, 'onetrust-banner-sdk')).toBe(true);
  expect(await overflowY(page)).toBe('hidden');

  await setMode(ui, 'strong');
  await page.reload();
  await expect.poll(() => shown(page, 'onetrust-banner-sdk')).toBe(false);
  await expect.poll(() => shown(page, 'newsletter_popup')).toBe(false);
  expect(await shown(page, 'newsletter_popup_overlay')).toBe(false);
  expect(await shown(page, 'sticky')).toBe(false);
  // False positives: similar names that are content.
  for (const id of ['header', 'article', 'recipe', 'newsletter-archive'])
    expect(await shown(page, id)).toBe(true);
  // Scrolling is back, and the consent button was never clicked.
  await expect.poll(() => overflowY(page)).toBe('auto');
  await page.evaluate(() => window.scrollTo(0, 1000));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.dataset.consent ?? null)).toBeNull();
  expect(await page.evaluate(() => document.cookie)).not.toContain('OptanonAlertBoxClosed');

  // The site's own open dialog keeps its lock.
  await page.goto(`http://overlays.test:${port}/dialog`);
  await page.waitForTimeout(1500);
  expect(await shown(page, 'login')).toBe(true);
  expect(await overflowY(page)).toBe('hidden');

  await setMode(ui, 'medium');
});

test('single-page app: rules apply to views added after navigation', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  await setMode(ui, 'strong');
  const page = await context.newPage();
  await page.goto(`http://overlays.test:${port}/spa`);
  await page.click('#go');
  await expect(page).toHaveURL(/\/spa\/two$/);
  await expect.poll(() => shown(page, 'two')).toBe(true);
  await expect.poll(() => shown(page, 'spa-sticky')).toBe(false);
  await expect.poll(() => shown(page, 'spa-generic')).toBe(false);
  expect(await shown(page, 'spa-recipe')).toBe(true);
  await setMode(ui, 'medium');
});

test('paywall note and the content-script budget', async ({ context, openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const tabIdOf = (url: string) =>
    ui.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id ?? -1, url);
  type Info = { paywall: boolean; contentCost: { frameId: number; ms: number; passes: number }[] };
  const info = async (url: string): Promise<Info> =>
    (await rpc(ui, 'page.info', { tabId: await tabIdOf(url) })) as Info;

  const article = await context.newPage();
  const articleUrl = `http://news.test:${port}/article`;
  await article.goto(articleUrl);
  await expect.poll(async () => (await info(`${articleUrl}*`)).paywall, { timeout: 10_000 }).toBe(true);
  // The popup says so for the active tab (Advanced → Site).
  await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
  const popup = await openExtensionPage('popup.html');
  await article.bringToFront();
  await popup.reload();
  await expect(popup.getByTestId('popup-paywall')).toContainText('does not bypass paywalls');

  // An ordinary page: the top frame's own cost at load stays within 2 ms
  // (ARCHITECTURE §10), median of 5 loads after one warm-up load.
  const idle = await context.newPage();
  const idleUrl = `http://news.test:${port}/idle`;
  const costs: number[] = [];
  for (let i = 0; i < 6; i++) {
    await idle.goto(`${idleUrl}?${i}`);
    await expect
      .poll(async () => (await info(`${idleUrl}*`)).contentCost.length, { timeout: 10_000 })
      .toBe(1);
    costs.push((await info(`${idleUrl}*`)).contentCost[0]!.ms);
  }
  const cold = costs.shift()!;
  costs.sort((a, b) => a - b);
  console.log(`content-script cost, idle page (ms): first load ${cold}; then ${costs.join(', ')}`);
  // Shared CI runners measure near the limit (2.0 ms medians seen with an
  // unchanged content script), so CI fails only above 4 ms and logs the value.
  // Budget revised in Phase 10 (ARCHITECTURE §10): the total includes the
  // top-frame checks run once, 2 s after load (0.6-0.8 ms; Phase 8); the work
  // at load measured 1.2-1.4 ms. Chrome 158 measured 1.9-2.2 ms in total,
  // Edge 155 2.2-2.3 ms.
  const budget = process.env['CI'] ? 4 : 3;
  expect(costs[2]).toBeLessThan(budget);
  expect(await article.evaluate(() => document.title)).toBe('article');

  // A busy feed: recorded, not gated (passes slow down under load).
  const busy = await context.newPage();
  const busyUrl = `http://news.test:${port}/busy`;
  await busy.goto(busyUrl);
  await expect(busy).toHaveTitle('busy done', { timeout: 10_000 });
  await expect.poll(async () => (await info(`${busyUrl}*`)).contentCost.length, { timeout: 10_000 }).toBe(1);
  const b = (await info(`${busyUrl}*`)).contentCost[0]!;
  console.log(`content-script cost, busy feed (2000 posts): ${b.ms} ms over ${b.passes} passes`);
});
