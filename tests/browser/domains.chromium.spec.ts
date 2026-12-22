import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { waitReady } from './helpers.ts';

/**
 * Dashboard → Blocked domains, and the NoAd extras list. Every host resolves
 * to the local server, so nothing leaves the machine.
 */
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' })
      .end('<!doctype html><title>landed</title><p>landed');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** True when a request from the page to `url` is blocked. */
const blocked = (page: Page, url: string) =>
  page.evaluate(
    (u) =>
      fetch(u).then(
        () => false,
        () => true,
      ),
    url,
  );

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('blocks added domains by kind; malware also on opening; extras list on', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#domains');
    await waitReady(ui);
    await expect(ui.getByTestId('domains-empty')).toBeVisible();

    await ui.getByTestId('domain-input').fill('https://ads.mine.test/x.js');
    await ui.getByTestId('domain-add').click();
    await expect(ui.getByTestId('domain-row')).toHaveCount(1);
    await ui.getByTestId('domain-input').fill('bad.mine.test');
    await ui.getByTestId('domain-kind-malware').check();
    await ui.getByTestId('domain-add').click();
    await expect(ui.getByTestId('domain-row')).toHaveCount(2);
    await ui.getByTestId('domain-input').fill('co.uk');
    await ui.getByTestId('domain-add').click();
    await expect(ui.getByTestId('domains-refused')).toContainText('public suffix');

    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    // Subdomains included; other hosts untouched.
    await expect
      .poll(() => blocked(page, `http://cdn.ads.mine.test:${port}/a.js`), { timeout: 10_000 })
      .toBe(true);
    expect(await blocked(page, `http://friends.test:${port}/a.js`)).toBe(false);
    // NoAd extras (on in every mode): the Clickadu domain from a real ad.
    expect(await blocked(page, `http://www.clickadu.tech:${port}/static/video/a.mp4`)).toBe(true);
    expect(await blocked(page, `http://adv1.clickadu.tech:${port}/whob.gif?x=1`)).toBe(true);

    // An ad domain still opens when you go to it; a malware domain shows the blocked page.
    const ad = await context.newPage();
    await ad.goto(`http://ads.mine.test:${port}/`);
    await expect(ad).toHaveTitle('landed');
    const bad = await context.newPage();
    await bad.goto(`http://www.bad.mine.test:${port}/`).catch(() => undefined);
    await bad.waitForURL(/blocked\.html/);
    await bad.getByTestId('blocked-stay').click(); // or the tab closes after 3 s
    await expect(bad.getByTestId('blocked-host')).toHaveText('www.bad.mine.test');

    // Unblock: requests go through again.
    await ui.getByRole('button', { name: 'Unblock ads.mine.test' }).click();
    await expect(ui.getByTestId('domain-row')).toHaveCount(1);
    await expect
      .poll(() => blocked(page, `http://cdn.ads.mine.test:${port}/a.js`), { timeout: 10_000 })
      .toBe(false);

    // Import: hosts file lines.
    await ui.getByTestId('domains-import-text').fill('0.0.0.0 t1.mine.test t2.mine.test\n');
    await ui.getByTestId('import-kind-privacy').check();
    await ui.getByTestId('domains-import').click();
    await expect(ui.getByTestId('domain-row')).toHaveCount(3);
    await expect
      .poll(() => blocked(page, `http://t2.mine.test:${port}/p.gif`), { timeout: 10_000 })
      .toBe(true);
  });
});
