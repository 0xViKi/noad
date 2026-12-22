import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc } from './helpers.ts';

/** The brand footer, the dark default, the popup's live feed and quick chips. */
let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (new URL(req.url ?? '/', 'http://x').pathname.endsWith('.js'))
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* ok */');
    else res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>news</title><p>news');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

test.use({ allSites: true });

test('dark by default; author credit on the dashboard and setup pages', async ({ openExtensionPage }) => {
  for (const path of ['dashboard.html', 'onboarding.html']) {
    const page = await openExtensionPage(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const link = page.getByTestId('author-link');
    await expect(link).toHaveText('0xViKi');
    await expect(link).toHaveAttribute('href', 'https://github.com/0xViKi');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.getByTestId('brand-footer')).toContainText('No ads. No trackers. No compromises.');
  }
});

test('popup: live feed of this page and the quick chips', async ({
  context,
  extensionId,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await expect
    .poll(async () => ((await rpc(ui, 'protection.get')) as { backend: { ready: boolean } }).backend.ready)
    .toBe(true);
  const site = await context.newPage();
  await site.goto(`http://news.test:${port}/`);
  expect(await loadScript(site, `http://adserver.test:${port}/ads.js`)).toBe('blocked');

  // The popup follows the active tab: open it in the background of the site's tab.
  const popup = await context.newPage();
  await site.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('site-hostname')).toHaveText('news.test');
  await expect(popup.getByTestId('live-feed-row').first()).toContainText('adserver.test', {
    timeout: 15_000,
  });
  await expect(popup.getByTestId('live-feed-row').first()).toContainText('EasyList');

  // Block scripts on the site, then undo it.
  const chip = popup.getByTestId('chip-scripts');
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(chip).toHaveText('Scripts blocked');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');

  // Pause for an hour: the site row shows the remaining time and the chip goes away.
  await popup.getByTestId('pause-hour').click();
  await expect(popup.getByTestId('pause-until')).toBeVisible();
  await expect(popup.getByTestId('pause-hour')).toHaveCount(0);
});
