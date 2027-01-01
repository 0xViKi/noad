import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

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

/** Opens the popup in the background of the site's tab (the popup follows the active tab). */
async function openPopup(context: BrowserContext, site: Page, extensionId: string) {
  const popup = await context.newPage();
  await site.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByTestId('site-hostname')).toHaveText('news.test');
  return popup;
}

test('popup Simple view: three switches, six tools, the all-sites card; S remembers Advanced', async ({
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
  expect(await loadScript(site, `http://adserver.test:${port}/ads.js?s`)).toBe('blocked');

  // A new user opens in Simple: the rail has the switch and the links, no views.
  let popup = await openPopup(context, site, extensionId);
  await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'simple');
  await expect(popup.getByTestId('view-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(popup.getByTestId('popup-tab-site')).toHaveCount(0);
  await expect(popup.getByTestId('page-blocked')).toHaveText('1', { timeout: 15_000 });
  await expect(popup.getByTestId('page-kinds')).toHaveText('Ads 1');
  await expect(popup.getByTestId('protection-status')).toHaveText('Protected');
  await expect(popup.getByTestId('hero-mode')).toHaveText('· Medium');

  // Hide page clutter: the site's element hiding.
  const hide = popup.getByTestId('simple-hide').getByRole('switch');
  await expect(hide).toHaveAttribute('aria-checked', 'true');
  await hide.click();
  await expect(hide).toHaveAttribute('aria-checked', 'false');
  await expect
    .poll(async () => {
      const s = (await rpc(ui, 'protection.get')) as {
        settings: { sites: { host: string; cosmetic: boolean }[] };
      };
      return s.settings.sites.find((x) => x.host === 'news.test')?.cosmetic;
    })
    .toBe(false);
  await hide.click();
  await expect(hide).toHaveAttribute('aria-checked', 'true');

  // Block pop-ups: off allows them on the site, on goes back to the filters.
  const pops = popup.getByTestId('simple-popups');
  await expect(pops).toContainText('None blocked on this page');
  await pops.getByRole('switch').click();
  await expect(pops).toContainText('Allowed on this site');
  await pops.getByRole('switch').click();
  await expect(pops).toContainText('None blocked on this page');

  // Six tools in two rows of three, each with the lit panel edge.
  const tools = ['zapper', 'reader', 'picker', 'unlock', 'clean-link', 'broken'];
  const boxes = await Promise.all(tools.map((t) => popup.getByTestId(`simple-${t}`).boundingBox()));
  expect(new Set(boxes.map((b) => Math.round(b!.y))).size).toBe(2);
  for (const b of boxes) expect(Math.round(b!.height)).toBe(46);
  expect(await popup.getByTestId('simple-zapper').evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(
    'none',
  );
  // Unlock page and Clean link answer in the view.
  await popup.getByTestId('simple-unlock').click();
  await expect(popup.getByTestId('simple-note')).toHaveText(
    'No scroll lock or blur found. NoAd keeps scrolling open until the page loads again.',
  );
  await popup.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await popup.getByTestId('simple-clean-link').click();
  await expect(popup.getByTestId('simple-note')).toHaveText(
    'Copied. The address had no tracking parameters.',
  );

  // Broken? opens the fixes; × or Escape closes.
  await popup.getByTestId('simple-broken').click();
  await popup.getByTestId('broken-sheet-close').click();
  await expect(popup.getByTestId('broken-sheet')).toHaveCount(0);
  await popup.getByTestId('simple-broken').click();
  await expect(popup.getByTestId('broken-sheet').getByRole('heading')).toContainText('Site broken?');
  await popup.keyboard.press('Escape');
  await expect(popup.getByTestId('broken-sheet')).toHaveCount(0);
  await expect(popup.getByTestId('strip-today')).not.toHaveText('0');

  // Protect this site off: paused until resumed; Undo turns it on again.
  const protect = popup.getByTestId('simple-protect').getByRole('switch');
  await protect.click();
  // The surge runs over the popup (the dashboard has none).
  await expect(popup.locator('html')).toHaveAttribute('data-power-run', 'off');
  await expect(popup.locator('.noad-power-fx')).toHaveCount(1);
  await expect(popup.getByTestId('protection-status')).toHaveText('Paused');
  await expect(popup.getByTestId('state-line')).toHaveAttribute('data-state', 'off-here');
  await expect(popup.getByTestId('simple-zapper')).toBeDisabled();
  await popup.getByTestId('undo').click();
  await expect(protect).toHaveAttribute('aria-checked', 'true');

  // The switch goes to Advanced; the popup opens there next time (Opens in: Last view used).
  await popup.getByTestId('view-toggle').click();
  await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'advanced');
  await expect(popup.getByTestId('popup-tab-site')).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(
      async () =>
        ((await rpc(ui, 'config.get')) as { config: { ui: { popupView: string } } }).config.ui.popupView,
    )
    .toBe('advanced');
  await popup.close();
  popup = await openPopup(context, site, extensionId);
  await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'advanced');
  // Always Simple wins over the last view.
  await rpc(ui, 'config.update', { ui: { popupOpens: 'simple' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'simple');
  await rpc(ui, 'config.update', { ui: { popupOpens: 'last', popupView: 'simple' } });
});

test('popup Simple view: one mode lower on this site, back, and a 1-hour pause', async ({
  context,
  extensionId,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  await rpc(ui, 'protection.update', { mode: 'aggressive' });
  const page = await context.newPage();
  await page.goto(`http://news.test:${port}/`);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 460, height: 480 });
  await page.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const mode = popup.getByTestId('hero-mode');
  const lower = popup.getByTestId('simple-mode-lower');
  const back = popup.getByTestId('simple-mode-back');
  /** Nothing is cut off or pushed out of the 460 px popup. */
  const fits = () =>
    popup.getByTestId('popup-hero').evaluate((el) => {
      const right = Math.max(
        ...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right),
      );
      return (
        el.scrollWidth <= el.clientWidth && right <= innerWidth && document.body.scrollWidth <= innerWidth
      );
    });
  await expect(mode).toHaveText('· Aggressive');
  await expect(back).toHaveCount(0);
  for (const [button, now] of [
    ['Use Strong', 'Strong'],
    ['Use Medium', 'Medium'],
    ['Use Light', 'Light'],
  ] as const) {
    await expect(lower).toHaveText(button);
    expect(await fits()).toBe(true);
    await lower.click();
    await expect(mode).toHaveText(`· ${now} (this site)`);
    await expect(back).toHaveAttribute('aria-label', 'Back to Aggressive, your mode for all sites');
  }
  await expect(lower).toHaveCount(0);
  await expect(back).toHaveText('Aggressive');
  expect(await fits()).toBe(true);
  await back.click();
  await expect(mode).toHaveText('· Aggressive');

  await popup.getByTestId('simple-pause').click();
  await expect(popup.getByTestId('simple-protect')).toContainText('Paused for');
  await expect(lower).toHaveCount(0);
  await expect(popup.getByTestId('simple-resume')).toHaveCSS('color', 'rgb(255, 42, 109)');
  await popup.getByTestId('simple-resume').click();
  await expect(popup.getByTestId('simple-pause')).toHaveText('Pause 1 h');
  await expect(popup.getByTestId('simple-protect').getByRole('switch')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('popup Advanced: Page view, site sheets, Forget and the Pause split button', async ({
  context,
  extensionId,
  openExtensionPage,
}) => {
  test.setTimeout(60_000);
  const ui = await openExtensionPage('dashboard.html');
  await expect
    .poll(async () => ((await rpc(ui, 'protection.get')) as { backend: { ready: boolean } }).backend.ready)
    .toBe(true);
  await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
  const site = await context.newPage();
  await site.goto(`http://news.test:${port}/`);
  expect(await loadScript(site, `http://adserver.test:${port}/ads.js`)).toBe('blocked');

  let popup = await openPopup(context, site, extensionId);
  await expect(popup.getByTestId('page-blocked')).toHaveText('1', { timeout: 15_000 });

  // Page view: the counts by kind, the blocked domain, the live feed; Allow adds an exception, Undo removes it.
  await expect(popup.getByTestId('popup-tab-stats')).toHaveText('Page');
  await popup.getByTestId('popup-tab-stats').click();
  await expect(popup.getByTestId('page-ads')).toHaveText('1');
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

  // The popup opens on the last view used; or on the view chosen in Appearance.
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');
  await rpc(ui, 'config.update', { ui: { popupStart: 'site' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-site')).toHaveAttribute('aria-selected', 'true');

  // The all-sites card shows today's count; a click opens Dashboard → Statistics.
  await expect(popup.getByTestId('strip-today')).not.toHaveText('0');
  const statsPage = context.waitForEvent('page');
  await popup.getByTestId('stats-strip').click();
  expect((await statsPage).url()).toMatch(/dashboard\.html#statistics$/);
  if (popup.isClosed()) popup = await openPopup(context, site, extensionId);

  // Site broken?: the sheet lists the fixes; a lower mode for this site.
  await popup.getByTestId('report-broken').click();
  const broken = popup.getByTestId('broken-sheet');
  await expect(broken.getByRole('heading')).toContainText('Site broken?');
  await broken.getByTestId('report-lower').click();
  await expect(broken).toHaveCount(0);
  await expect(popup.getByTestId('hero-mode')).toHaveText('· Light (this site)');
  await rpc(ui, 'sites.set', { host: 'news.test', patch: { mode: null } });

  // Site settings sheet: block scripts on the site, the tile's summary follows; Escape closes.
  await popup.getByTestId('site-settings').click();
  const sheet = popup.getByTestId('settings-sheet');
  const scripts = sheet.getByRole('switch', { name: 'Block scripts on news.test' });
  await expect(scripts).toHaveAttribute('aria-checked', 'false');
  await scripts.click();
  await expect(scripts).toHaveAttribute('aria-checked', 'true');
  // A switch is disabled while it saves and loses the focus: Escape must work from there too.
  await popup.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await popup.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(popup.getByTestId('site-settings-sub')).toHaveText('1 blocking · no profile');
  await popup.getByTestId('site-settings').click();
  await sheet.getByTestId('site-reset').click();
  await sheet.getByTestId('settings-sheet-close').click();
  await expect(popup.getByTestId('site-settings-sub')).toHaveText('defaults · no profile');

  // Pop-ups sheet: the site's policy.
  await popup.getByTestId('site-popups-tile').click();
  await expect(popup.getByTestId('popups-sheet').getByTestId('site-popups')).toBeVisible();
  await popup.getByTestId('popups-sheet-close').click();

  // Forget asks first; Cancel changes nothing.
  await popup.getByTestId('action-forget').click();
  await expect(popup.getByTestId('forget-confirm')).toContainText('Forget news.test?');
  await popup.getByTestId('forget-confirm').getByRole('button', { name: 'Cancel' }).click();
  await expect(popup.getByTestId('forget-confirm')).toHaveCount(0);

  // Pause ▾ → 1 hour: the remaining time shows and Pause becomes Resume in the paused colour; Resume now ends it.
  await popup.getByTestId('action-pause').click();
  await expect(popup.getByRole('menu')).toBeVisible();
  await popup.getByTestId('pause-60').click();
  await expect(popup.getByTestId('pause-until')).toBeVisible();
  await expect(popup.getByTestId('state-line')).toHaveAttribute('data-state', 'paused');
  await expect(popup.getByTestId('undo-bar')).toContainText('Paused on news.test for 1 hour');
  await expect(popup.getByTestId('action-pause')).toBeDisabled();
  const resume = popup.getByTestId('action-resume');
  await expect(resume).toHaveText('Resume');
  // Lime's paused colour is magenta.
  expect(await resume.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 42, 109)');
  await popup.getByTestId('resume-now').click();
  await expect(popup.getByTestId('pause-until')).toHaveCount(0);
  // The Pause half of the split button pauses for 1 hour in one click; Resume ends it.
  await popup.getByTestId('action-pause-1h').click();
  await expect(popup.getByTestId('pause-until')).toBeVisible();
  await popup.getByTestId('action-resume').click();
  await expect(popup.getByTestId('pause-until')).toHaveCount(0);
  await expect(popup.getByTestId('action-pause-1h')).toHaveText('Pause 1 h');
  await rpc(ui, 'protection.pauseSite', { hostname: 'news.test', paused: false });
  await rpc(ui, 'config.update', { ui: { popupView: 'simple' } });
});

test('popup Advanced: the rail, the mode picker looks, the rail tip', async ({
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
  await rpc(ui, 'config.update', {
    ui: { popupView: 'advanced', modePicker: 'hexchain', popupStart: 'last' },
  });
  const popup = await openPopup(context, site, extensionId);
  const modes = popup.getByRole('radiogroup', { name: 'Protection mode' });
  await expect(modes).toHaveAttribute('data-look', 'hexchain');
  // Hex chain: numbered hexes; the line fills up to the chosen mode (Medium, the 2nd).
  await expect(modes.locator('.noad-chain-hex')).toHaveText(['1', '2', '3', '4']);
  await expect(modes.locator('.noad-chain-hex[data-on]')).toHaveCount(2);

  // The one-time tip; Got it hides it for good.
  await expect(popup.getByTestId('rail-tip')).toBeVisible();
  await popup.getByTestId('rail-tip-close').click();
  await expect(popup.getByTestId('rail-tip')).toHaveCount(0);

  // A letter or a number is no shortcut (4.0.5); arrow keys move along the rail.
  for (const k of ['2', 's', 'p']) await popup.keyboard.press(k);
  await expect(popup.getByTestId('popup-tab-site')).toHaveAttribute('aria-selected', 'true');
  await popup.getByTestId('popup-tab-hide').click();
  await expect(popup.getByTestId('popup-hide')).toBeVisible();
  await expect(popup.getByTestId('hide-annoyances').getByRole('button')).toHaveCount(4);
  await popup.getByTestId('popup-tab-stats').click();
  await expect(popup.getByTestId('page-summary')).toBeVisible();
  await popup.getByTestId('popup-tab-security').click();
  await expect(popup.getByTestId('grade-why').locator('li').first()).toBeVisible({ timeout: 10_000 });
  await expect(popup.getByTestId('popup-guards')).toContainText('Scam page');
  await popup.getByTestId('popup-tab-security').focus();
  await popup.keyboard.press('ArrowUp');
  await expect(popup.getByTestId('popup-tab-stats')).toBeFocused();
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');

  // Advanced opens on: Last used.
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');
  await expect(popup.getByTestId('rail-tip')).toHaveCount(0);

  // Arrow keys move the mode in the picker.
  await popup.getByTestId('popup-tab-site').click();
  await popup.getByRole('radio', { name: 'Medium' }).focus();
  await popup.keyboard.press('ArrowRight');
  await expect(popup.getByRole('radio', { name: 'Strong' })).toHaveAttribute('aria-checked', 'true');
  await rpc(ui, 'protection.update', { mode: 'medium' });
  await rpc(ui, 'config.update', { ui: { popupView: 'simple', modePicker: 'chip', popupStart: 'site' } });
});

test("the Logger opens filtered to the popup's tab", async ({ openExtensionPage }) => {
  const logger = await openExtensionPage('dashboard.html?tab=12345#logger');
  await expect(logger.getByLabel('Tab')).toHaveValue('12345');
  await expect(logger.getByTestId('logger-tab-note')).toBeVisible();
});

test('popup: Undo after a pause, the grade card, the rail links', async ({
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
  await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
  const popup = await openPopup(context, site, extensionId);

  // The shield names the counts for assistive technology.
  await expect(popup.getByRole('img', { name: /^Blocked on this page: Ads 1/ })).toBeVisible();

  // A comet runs around it; with Motion "Reduced" it is hidden the next time the popup opens.
  const comet = popup.getByTestId('page-shield').locator('.noad-shield-comet').first();
  const offset = () => comet.evaluate((e) => getComputedStyle(e).strokeDashoffset);
  const before = await offset();
  await expect.poll(offset).not.toBe(before);
  await rpc(ui, 'config.update', { ui: { motion: 'reduced' } });
  await popup.reload();
  await expect.poll(() => comet.evaluate((e) => getComputedStyle(e).display)).toBe('none');
  await rpc(ui, 'config.update', { ui: { motion: 'full' } });
  await popup.reload();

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

  // Off everywhere (set in the dashboard): a grey shield, the note and Turn on.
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
  await expect(card).toContainText(/\d+ \/ 100/);
  await expect(popup.getByTestId('grade-why').locator('li').first()).toBeVisible();

  // The rail links carry their names.
  await expect(popup.getByRole('button', { name: 'Log (Logger)', exact: true })).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Set (Settings)', exact: true })).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Dash (Dashboard)', exact: true })).toBeVisible();
  await rpc(ui, 'config.update', { ui: { popupView: 'simple' } });
});

test('popup: one size, 460 x 480 px at medium text, in every view', async ({
  context,
  extensionId,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await expect
    .poll(async () => ((await rpc(ui, 'protection.get')) as { backend: { ready: boolean } }).backend.ready)
    .toBe(true);
  // An accent that is not lime, so the switch colour shows it does not follow the accent.
  await rpc(ui, 'config.update', { ui: { accent: 'violet' } });
  const site = await context.newPage();
  await site.goto(`http://news.test:${port}/`);
  const popup = await openPopup(context, site, extensionId);
  const size = async () => {
    const box = (await popup.getByTestId('popup-main').boundingBox())!;
    return `${Math.round(box.width)}x${Math.round(box.height)}`;
  };
  expect(await size()).toBe('460x480');
  // The NoAd mark in the accent at the top of the rail; switches: ON lime, OFF magenta.
  await expect(popup.getByTestId('rail-logo')).toHaveAttribute('src', /\/icons\/violet\/48\.png$/);
  const chip = popup.locator('.noad-switch[aria-checked="true"] .noad-switch-chip').first();
  const lime = await popup.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--noad-lime'),
  );
  expect(await chip.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(
    await popup.evaluate((c) => {
      const d = document.createElement('div');
      d.style.color = c;
      document.body.append(d);
      const v = getComputedStyle(d).color;
      d.remove();
      return v;
    }, lime.trim()),
  );
  const knob = popup.getByTestId('view-knob');
  await expect(knob).toHaveText('S');
  await popup.getByTestId('view-toggle').click();
  await expect(knob).toHaveText('A');
  // The open view's icon and text glow; the others do not. No action button cuts its text.
  const glow = (id: string) =>
    popup.getByTestId(id).evaluate((e) => {
      const svg = getComputedStyle(e.querySelector('svg')!).filter;
      return `${getComputedStyle(e).textShadow !== 'none'} ${svg !== 'none'}`;
    });
  expect(await glow('popup-tab-site')).toBe('true true');
  expect(await glow('popup-tab-hide')).toBe('false false');
  for (const b of await popup.getByTestId('action-row').getByRole('button').all())
    expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth), await b.innerText()).toBe(true);
  // Advanced has the same header, with this site's switch next to the host.
  await expect(popup.getByTestId('popup-hero').getByRole('switch')).toBeVisible();
  await expect(popup.getByTestId('page-kinds')).toBeVisible();
  for (const tab of ['hide', 'security', 'stats', 'site']) {
    await popup.getByTestId(`popup-tab-${tab}`).click();
    expect(await size()).toBe('460x480');
  }
  // Text size zooms the whole popup.
  await rpc(ui, 'config.update', { ui: { popupText: 'large' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-panel')).toBeVisible();
  expect(await size()).toBe('506x528');
  await rpc(ui, 'config.update', { ui: { popupText: 'medium', popupView: 'simple', accent: 'lime' } });
});
