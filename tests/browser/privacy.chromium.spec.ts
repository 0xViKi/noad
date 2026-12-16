import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { waitReady } from './helpers.ts';

/**
 * Phase 6 on Chromium Standard: a site on a bundled threat list opens the
 * blocked page with a security warning; tracking parameters are removed from
 * page addresses (needs all-sites access, like every DNR redirect).
 */
let server: Server;
let port = 0;

/** A domain the bundled phishing list blocks (every host resolves to this machine in tests). */
const phishingHost = (() => {
  const text = readFileSync(
    new URL('../../apps/extension/lists/phishing-filter.txt', import.meta.url),
    'utf8',
  );
  const m = /^\|\|([a-z0-9.-]+)\^$/m.exec(text);
  if (!m?.[1]) throw new Error('no domain in the phishing list');
  return m[1];
})();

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

  test('blocks a phishing site with a security warning', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://${phishingHost}:${port}/login`).catch(() => undefined);
    await page.waitForURL(/blocked\.html/);
    await expect(page.getByTestId('blocked-host')).toHaveText(phishingHost);
    await expect(page.getByTestId('blocked-threat')).toContainText('Phishing URL Blocklist');
  });

  test('removes tracking parameters from page addresses', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://shop.test:${port}/item?id=7&utm_source=news&utm_campaign=x&color=red`);
    await expect(page).toHaveTitle('landed');
    expect(page.url()).toBe(`http://shop.test:${port}/item?id=7&color=red`);
  });
});
