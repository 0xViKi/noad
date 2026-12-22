import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * NoAd's blocked page on Chromium Standard (DNR): a page blocked by a domain
 * rule or the denylist opens the blocked page with the reason; "Proceed once"
 * opens it in that tab. Also the DNS section's domain check.
 */
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>landed</title><p>landed');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('shows the blocked page with the reason, and proceeds once', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#dns');
    await waitReady(ui);
    await rpc(ui, 'lists.importCustom', { title: 'Block', text: '! Title: Block\n||blocked-site.test^\n' });

    const page = await context.newPage();
    await expect
      .poll(
        async () => {
          await page.goto(`http://blocked-site.test:${port}/path?q=1`).catch(() => undefined);
          await page.waitForURL(/blocked\.html/, { timeout: 2000 }).catch(() => undefined);
          return page.url();
        },
        { timeout: 15_000 },
      )
      .toContain('/blocked.html');
    await page.getByTestId('blocked-stay').click(); // or the tab closes after 3 s
    await expect(page.getByTestId('blocked-host')).toHaveText('blocked-site.test');
    await expect(page.getByTestId('blocked-url')).toHaveText(`http://blocked-site.test:${port}/path?q=1`);
    await expect(page.getByTestId('blocked-reason')).toContainText('blocked-site.test');

    await page.getByTestId('blocked-proceed').click();
    await expect(page).toHaveTitle('landed');
    expect(page.url()).toBe(`http://blocked-site.test:${port}/path?q=1`);

    // Only this tab: another tab still gets the blocked page.
    const other = await context.newPage();
    await other.goto(`http://blocked-site.test:${port}/`).catch(() => undefined);
    await other.waitForURL(/blocked\.html/);

    // The domain check in the DNS section.
    await ui.reload();
    await waitReady(ui);
    await ui.getByTestId('dns-input').fill('www.blocked-site.test');
    await ui.getByTestId('dns-check').click();
    await expect(ui.getByTestId('dns-third-party')).toHaveText('Blocked');
    await expect(ui.getByTestId('dns-page')).toHaveText('Blocked');
    await expect(ui.getByTestId('dns-result')).toContainText('Block');
    await ui.getByTestId('dns-input').fill('fine.test');
    await ui.getByTestId('dns-check').click();
    await expect(ui.getByTestId('dns-third-party')).toHaveText('Not blocked');
    await expect(ui.getByTestId('dns-cname-note')).toContainText('Not available');
  });

  test('a denylisted site shows the blocked page with the site reason', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#sites');
    await waitReady(ui);
    await rpc(ui, 'sites.set', { host: 'denied.test', patch: { deny: true } });
    const page = await context.newPage();
    await expect
      .poll(
        async () => {
          await page.goto(`http://denied.test:${port}/`).catch(() => undefined);
          await page.waitForURL(/blocked\.html/, { timeout: 2000 }).catch(() => undefined);
          return page.url();
        },
        { timeout: 15_000 },
      )
      .toContain('/blocked.html');
    await page.getByTestId('blocked-stay').click();
    await expect(page.getByTestId('blocked-reason')).toContainText('Your site settings');
  });

  test('leaves by itself after 3 s: closes a new tab, goes back in a tab with history', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#sites');
    await waitReady(ui);
    await rpc(ui, 'sites.set', { host: 'gone.test', patch: { deny: true } });

    // A tab with history: back to the page before.
    const page = await context.newPage();
    await page.goto(`http://start.test:${port}/`);
    await expect(page).toHaveTitle('landed');
    await page.goto(`http://gone.test:${port}/`).catch(() => undefined);
    await page.waitForURL(/blocked\.html/);
    await expect(page.getByTestId('blocked-countdown')).toContainText('Going back in');
    await page.waitForURL(`http://start.test:${port}/`, { timeout: 6000 });

    // A pop-up with nothing to go back to: closed.
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.evaluate((u) => void window.open(u), `http://gone.test:${port}/ad`),
    ]);
    await popup.waitForURL(/blocked\.html/);
    await expect(popup.getByTestId('blocked-countdown')).toContainText('Closing this tab in');
    await popup.waitForEvent('close', { timeout: 6000 });

    // "Stay on this page" keeps it, with the choices.
    const stay = await context.newPage();
    await stay.goto(`http://gone.test:${port}/again`).catch(() => undefined);
    await stay.waitForURL(/blocked\.html/);
    await stay.getByTestId('blocked-stay').click();
    await stay.waitForTimeout(4000);
    expect(stay.isClosed()).toBe(false);
    await expect(stay.getByTestId('blocked-proceed')).toBeVisible();
  });
});
