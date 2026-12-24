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

test('popup: live feed, stats strip, site sheets, Forget and the Pause menu', async ({
  context,
  extensionId,
  openExtensionPage,
}) => {
  test.setTimeout(60_000);
  const ui = await openExtensionPage('dashboard.html');
  await expect
    .poll(async () => ((await rpc(ui, 'protection.get')) as { backend: { ready: boolean } }).backend.ready)
    .toBe(true);
  const site = await context.newPage();
  await site.goto(`http://news.test:${port}/`);
  expect(await loadScript(site, `http://adserver.test:${port}/ads.js`)).toBe('blocked');

  // The popup follows the active tab: open it in the background of the site's tab.
  let popup = await context.newPage();
  await site.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('site-hostname')).toHaveText('news.test');
  await expect(popup.getByTestId('page-blocked')).toHaveText('1', { timeout: 15_000 });

  // Page tab (was Stats): its label shows the page's count; the summary, the blocked domain, the
  // live feed; Allow adds an exception, Undo removes it.
  await expect(popup.getByTestId('popup-tab-stats')).toHaveText(/^Page\s*1$/);
  await popup.getByTestId('popup-tab-stats').click();
  await expect(popup.getByTestId('page-summary-blocked')).toHaveText('1');
  await expect(popup.getByTestId('popup-stats')).not.toContainText('All time');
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

  // The popup opens on the tab chosen in Appearance (Site by default), not the last one.
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-site')).toHaveAttribute('aria-selected', 'true');

  // The stats strip shows today's count; a click opens Dashboard → Statistics.
  await expect(popup.getByTestId('strip-today')).not.toHaveText('0');
  const statsPage = context.waitForEvent('page');
  await popup.getByTestId('stats-strip').click();
  expect((await statsPage).url()).toMatch(/dashboard\.html#statistics$/);
  if (popup.isClosed()) {
    popup = await context.newPage();
    await site.bringToFront();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  }
  await expect(popup.getByTestId('site-hostname')).toHaveText('news.test');

  // Site broken? (Two cards, the default): the sheet lists the fixes; a lower mode for this site.
  await popup.getByTestId('report-broken').click();
  const broken = popup.getByTestId('broken-sheet');
  await expect(broken.getByRole('heading')).toContainText('Site broken?');
  await broken.getByTestId('report-lower').click();
  await expect(broken).toHaveCount(0);
  await expect(popup.getByTestId('hero-mode')).toHaveText('Mode Light · this site');
  await rpc(ui, 'sites.set', { host: 'news.test', patch: { mode: null } });

  // Site settings sheet: block scripts on the site, the card's summary follows; Escape closes.
  await popup.getByTestId('site-settings').click();
  const sheet = popup.getByTestId('settings-sheet');
  const scripts = sheet.getByRole('switch', { name: 'Block scripts on news.test' });
  await expect(scripts).toHaveAttribute('aria-checked', 'false');
  await scripts.click();
  await expect(scripts).toHaveAttribute('aria-checked', 'true');
  await popup.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(popup.getByTestId('site-settings-sub')).toHaveText('1 blocking · no profile');
  await popup.getByTestId('site-settings').click();
  await sheet.getByTestId('site-reset').click();
  await sheet.getByTestId('settings-sheet-close').click();
  await expect(popup.getByTestId('site-settings-sub')).toHaveText('defaults · no profile');

  // Forget asks first; Cancel changes nothing.
  await popup.getByTestId('action-forget').click();
  await expect(popup.getByTestId('forget-confirm')).toContainText('Forget news.test?');
  await popup.getByTestId('forget-confirm').getByRole('button', { name: 'Cancel' }).click();
  await expect(popup.getByTestId('forget-confirm')).toHaveCount(0);

  // Pause ▾ → 1 hour: the remaining time shows and Pause is off while paused.
  await popup.getByTestId('action-pause').click();
  await expect(popup.getByRole('menu')).toBeVisible();
  await popup.getByTestId('pause-60').click();
  await expect(popup.getByTestId('pause-until')).toBeVisible();
  await expect(popup.getByTestId('undo-bar')).toContainText('Paused on news.test for 1 hour');
  await expect(popup.getByTestId('action-pause')).toBeDisabled();
});

test('popup: the Tiles and Chips layouts and the mode picker looks', async ({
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
  const popup = await context.newPage();
  await site.bringToFront();

  await rpc(ui, 'config.update', { ui: { siteLayout: 'tiles', modePicker: 'pips' } });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('site-settings')).toHaveAttribute('data-layout', 'tiles');
  await expect(popup.getByTestId('stats-strip')).toHaveCount(0);
  await expect(popup.getByRole('radiogroup', { name: 'Protection mode' })).toHaveAttribute(
    'data-look',
    'pips',
  );
  const tile = popup.getByTestId('site-images');
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(tile).toContainText('blocked');
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
  await expect(popup.getByTestId('report-broken').getByTestId('report-logger')).toBeVisible();
  // The style applies to every tab.
  await popup.getByTestId('popup-tab-hide').click();
  await expect(popup.getByTestId('popup-hide')).toHaveAttribute('data-layout', 'tiles');
  const hiding = popup.getByTestId('hide-switch-tile');
  await expect(hiding).toHaveAttribute('aria-pressed', 'true');
  await expect(popup.getByTestId('hide-annoyances').getByRole('button')).toHaveCount(4);
  await popup.getByTestId('popup-tab-stats').click();
  await expect(popup.getByTestId('page-summary')).toHaveAttribute('data-layout', 'tiles');
  await popup.getByTestId('popup-tab-security').click();
  await expect(popup.getByTestId('popup-security')).toHaveAttribute('data-layout', 'tiles');
  await expect(popup.getByTestId('grade-why').locator('li').first()).toBeVisible();
  await popup.getByTestId('popup-tab-site').click();

  await rpc(ui, 'config.update', { ui: { siteLayout: 'chips', modePicker: 'cards' } });
  await popup.reload();
  await expect(popup.getByTestId('site-settings')).toHaveAttribute('data-layout', 'chips');
  await expect(popup.getByTestId('stats-strip')).toBeVisible();
  await expect(popup.getByRole('radiogroup', { name: 'Protection mode' })).toHaveAttribute(
    'data-look',
    'cards',
  );
  await expect(popup.getByRole('radio', { name: 'Strong' })).toContainText('+ annoyances');
  await popup.getByTestId('popup-tab-hide').click();
  await expect(popup.getByTestId('popup-hide')).toHaveAttribute('data-layout', 'chips');
  const kind = popup.getByTestId('hide-annoyances').getByRole('button').first();
  await expect(kind).toHaveAttribute('aria-pressed', /true|false/);
  await popup.getByTestId('popup-tab-security').click();
  await expect(popup.getByTestId('popup-security')).toHaveAttribute('data-layout', 'chips');
  await popup.getByTestId('popup-tab-site').click();
  // Arrow keys move the mode in every look.
  await popup.getByRole('radio', { name: 'Medium' }).focus();
  await popup.keyboard.press('ArrowRight');
  await expect(popup.getByRole('radio', { name: 'Strong' })).toHaveAttribute('aria-checked', 'true');
  await rpc(ui, 'protection.update', { mode: 'medium' });
  await rpc(ui, 'config.update', { ui: { siteLayout: 'cards', modePicker: 'chip' } });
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
  await popup.getByTestId('action-pause').click();
  await popup.getByTestId('pause-15').click();
  await expect(bar).toContainText('Paused on news.test for 15 minutes');
  await expect(bar.getByTestId('undo')).toHaveCount(0, { timeout: 8000 });
  await rpc(ui, 'protection.pauseSite', { hostname: 'news.test', paused: false });

  // Off everywhere (set in the dashboard): a grey shield, the note and Turn on in the header.
  await rpc(ui, 'protection.update', { enabled: false });
  await popup.reload();
  await expect(popup.getByTestId('protection-status')).toHaveText('Off everywhere');
  await expect(popup.getByTestId('off-note')).toBeVisible();
  await popup.getByTestId('turn-on').click();
  await expect(popup.getByTestId('protection-status')).toHaveText('Protected');
  await expect(popup.getByTestId('turn-on')).toHaveCount(0);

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

test('popup: the height follows the open tab, up to the 520 px cap', async ({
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
  const popup = await context.newPage();
  await site.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('popup-panel')).toBeVisible();
  // A background page pauses animations: show the popup page from here on.
  await popup.bringToFront();
  const panel = popup.getByTestId('popup-panel');
  const fits = () =>
    panel.evaluate((p) => {
      const inner = (p.firstElementChild as HTMLElement).offsetHeight;
      const main = p.closest('main')!.getBoundingClientRect().height;
      return main >= 519.5 ? 'max' : Math.abs(p.getBoundingClientRect().height - inner) < 1 ? 'fits' : 'off';
    });
  for (const tab of ['hide', 'security', 'stats', 'site']) {
    await popup.getByTestId(`popup-tab-${tab}`).click();
    await expect.poll(fits).not.toBe('off');
    expect(await popup.locator('main').evaluate((m) => m.getBoundingClientRect().height)).toBeLessThanOrEqual(
      520,
    );
  }
  // The panel animates its height; the first height has no transition.
  await expect(panel).toHaveClass(/transition-\[height\]/);
});
