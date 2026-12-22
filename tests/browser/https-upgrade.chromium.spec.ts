import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * HTTPS upgrade (S4). The test server speaks http only, so the upgraded
 * https load fails: NoAd must put the site on the fallback list and load the
 * page over http again.
 */
test.use({ allSites: true });

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<!doctype html><title>plain http</title><p>ok</p>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test('upgrades to https and falls back to http where https fails', async ({ context, openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#privacy');
  await waitReady(ui);
  await ui.getByRole('switch', { name: /Load pages over https: turn on/ }).click();
  await expect.poll(async () => ((await rpc(ui, 'https.get')) as { active: boolean }).active).toBe(true);
  await expect(ui.getByTestId('https-browser')).toContainText('cannot be read by extensions');

  const page = await context.newPage();
  const url = `http://www.nohttps.test:${port}/a`;
  await page.goto(url).catch(() => undefined); // the first, upgraded load fails
  await expect.poll(() => page.url(), { timeout: 10_000 }).toBe(url);
  await expect(page.locator('p')).toHaveText('ok');
  await expect
    .poll(async () => ((await rpc(ui, 'https.get')) as { fallbacks: string[] }).fallbacks)
    .toEqual(['nohttps.test']);

  // The site is no longer upgraded: it loads over http straight away.
  await page.goto(`http://nohttps.test:${port}/b`);
  expect(page.url()).toBe(`http://nohttps.test:${port}/b`);

  await ui.reload();
  await expect(ui.getByTestId('https-fallbacks')).toContainText('nohttps.test');
  await ui.getByRole('button', { name: 'Try https again on these sites' }).click();
  await expect(ui.getByTestId('https-fallbacks')).toHaveCount(0);
});
