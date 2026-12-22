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
  await expect(popup.getByTestId('page-blocked')).toHaveText('1', { timeout: 15_000 });

  // Stats tab: the blocked domain, the live feed; Allow adds an exception, Undo removes it.
  await popup.getByTestId('popup-tab-stats').click();
  await expect(popup.getByTestId('live-feed-row').first()).toContainText('adserver.test');
  await expect(popup.getByTestId('live-feed-row').first()).toContainText('EasyList');
  const row = popup.getByTestId('blocked-domain').filter({ hasText: 'adserver.test' });
  await row.getByTestId('domain-allow').click();
  await expect(row.getByTestId('domain-allow')).toHaveText('Undo');
  const exception = '@@||adserver.test^$domain=news.test';
  expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).toContain(exception);
  await expect(popup.getByTestId('reload-page')).toBeVisible();
  await expect.poll(async () => loadScript(site, `http://adserver.test:${port}/ads.js?2`)).toBe('loaded');
  await row.getByTestId('domain-allow').click();
  await expect(row.getByTestId('domain-allow')).toHaveText('Allow');
  expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).not.toContain(exception);

  // The tab is remembered; back to Site.
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');
  await popup.getByTestId('popup-tab-site').click();

  // Site broken? A lower mode for this site.
  await popup.getByTestId('report-broken').locator('summary').click();
  await popup.getByTestId('report-lower').click();
  await expect(popup.getByTestId('hero-mode')).toHaveText('Mode Light · this site');
  await rpc(ui, 'sites.set', { host: 'news.test', patch: { mode: null } });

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

test("the Logger opens filtered to the popup's tab", async ({ openExtensionPage }) => {
  const logger = await openExtensionPage('dashboard.html?tab=12345#logger');
  await expect(logger.getByLabel('Tab')).toHaveValue('12345');
  await expect(logger.getByTestId('logger-tab-note')).toBeVisible();
});

test('popup: Undo after a pause, the grade card, the icon footer', async ({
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
  expect(await loadScript(site, `http://adserver.test:${port}/ads.js?u`)).toBe('blocked');
  const popup = await context.newPage();
  await site.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('site-hostname')).toHaveText('news.test');

  // The shield names the counts for assistive technology.
  await expect(popup.getByRole('img', { name: /^Blocked on this page: Ads 1/ })).toBeVisible();

  // Pause: the bar offers Undo and Reload; Undo resumes the site.
  await popup.getByRole('switch', { name: 'Pause NoAd on news.test' }).click();
  await expect(popup.getByTestId('protection-status')).toHaveText('Paused');
  const bar = popup.getByTestId('undo-bar');
  await expect(bar).toContainText('Paused on news.test');
  await expect(bar.getByTestId('reload-page')).toBeVisible();
  await bar.getByTestId('undo').click();
  await expect(popup.getByRole('switch', { name: 'Pause NoAd on news.test' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(popup.getByTestId('protection-status')).toHaveText('Protected');
  // Undo is gone; the page still needs a reload.
  await expect(bar.getByTestId('undo')).toHaveCount(0);
  await expect(bar).toContainText('Reload the page to apply');

  // The Undo offer ends after 5 s.
  await popup.getByRole('switch', { name: 'Turn NoAd off everywhere' }).click();
  await expect(bar).toContainText('NoAd is off everywhere');
  await expect(bar.getByTestId('undo')).toHaveCount(0, { timeout: 8000 });
  await popup.getByRole('switch', { name: 'Turn NoAd on' }).click();

  // Security: the letter grade with the items that took points off and the Why list.
  await popup.getByTestId('popup-tab-security').click();
  const card = popup.getByTestId('privacy-score');
  await expect(card).toContainText(/^[ABCDF]/);
  await expect(card).toContainText(/\d+\/100/);
  await expect(popup.getByTestId('grade-why').locator('li').first()).toBeVisible();

  // Footer icons carry their names.
  await expect(popup.getByRole('button', { name: 'Logger' })).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Settings' })).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Setup & capabilities' })).toBeVisible();
});
