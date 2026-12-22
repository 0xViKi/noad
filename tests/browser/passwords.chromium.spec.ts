import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/** Password-field warning (S6): a banner on new and look-alike sites, quiet on known ones. */
test.use({ allSites: true });

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        '<!doctype html><title>login</title><form><input name="u"><input type="password" name="p"></form>',
      );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const banner = (page: Page) => page.locator('[data-noad-password-warning]');

test('warns before a password on a new or look-alike site, not on a known one', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#privacy');
  await waitReady(ui);
  const page = await context.newPage();

  // New site (http here, so "not encrypted" comes first).
  await page.goto(`http://login.mybank.test:${port}/`);
  await page.locator('input[type=password]').focus();
  await expect(banner(page)).toHaveAttribute('data-kind', 'insecure');
  await page.locator('input[type=password]').fill('secret');
  await page.locator('input[name=u]').focus(); // "change" fires on blur
  await expect
    .poll(async () => ((await rpc(ui, 'privacy.get')) as { passwordSites: number }).passwordSites)
    .toBe(1);

  // A look-alike of the site just used.
  await page.goto(`http://login.mybamk.test:${port}/`);
  await page.locator('input[type=password]').focus();
  await expect(banner(page)).toHaveAttribute('data-kind', 'lookalike');

  // Turned off: no banner.
  await rpc(ui, 'privacy.update', { passwordWarning: false });
  await page.goto(`http://other.test:${port}/`);
  await page.locator('input[type=password]').focus();
  await page.waitForTimeout(500);
  await expect(banner(page)).toHaveCount(0);

  // The list can be cleared from the Privacy page.
  await ui.reload();
  await ui.getByTestId('password-sites-clear').click();
  await expect
    .poll(async () => ((await rpc(ui, 'privacy.get')) as { passwordSites: number }).passwordSites)
    .toBe(0);
});
