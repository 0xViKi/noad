import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Frame, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Hiding elements: the zapper (temporary, per tab, with scroll unlock), the
 * picker's Preview button and "All sites" scope, the popup Hide tab, the
 * Dashboard Hiding section, and per-site annoyance kinds.
 */

const STORY = `<article><h1>Story</h1>${'<p>Some real text for the story. '.repeat(60)}</p></article>`;
const PAGES: Record<string, string> = {
  '/': `<!doctype html><title>hide</title><body>
<div id="promo" class="promo" style="height:60px;background:#fc0">Promo</div>
<div id="side" style="height:40px;background:#0cf">Side box</div>${STORY}
<script src="/lib.js?from=cdn"></script></body>`,
  // A modal that locks scrolling with a full-window backdrop.
  '/locked': `<!doctype html><title>locked</title>
<body style="overflow:hidden">
<div id="backdrop" style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:10"></div>
<div id="modal" style="position:fixed;top:30%;left:30%;width:300px;height:120px;background:#fff;z-index:11">Subscribe now</div>
${STORY}</body>`,
  '/annoy': `<!doctype html><title>annoy</title><body style="margin:0">
<header id="bar" style="position:fixed;top:0;left:0;right:0;height:48px;background:#333;color:#fff">Site header</header>
<div id="intercom-container" style="position:fixed;right:10px;bottom:10px;width:60px;height:60px;background:#06f"></div>
<div id="news" style="position:fixed;top:20%;left:20%;width:400px;height:200px;background:#fff;border:1px solid">
  <p>Join our newsletter for 10% off</p><input type="email" name="email"><button>Sign up</button></div>
<div id="float" style="position:fixed;right:10px;bottom:100px;width:240px;height:135px"><video width="240" height="135"></video></div>
<div style="height:60px"></div>${STORY}</body>`,
};

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/lib.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.libLoaded = true;');
      return;
    }
    const body = PAGES[req.url ?? '/'];
    if (body === undefined) res.writeHead(404).end();
    else res.writeHead(200, { 'content-type': 'text/html' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function tabIdOf(ui: Page, url: string): Promise<number> {
  return ui.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === u)!.id!;
  }, url);
}

async function clickAt(page: Page, selector: string) {
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function pickerPanel(page: Page): Promise<Frame> {
  await expect.poll(() => page.frames().some((f) => f.url().includes('/picker.html'))).toBe(true);
  return page.frames().find((f) => f.url().includes('/picker.html'))!;
}

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('zapper hides until the tab closes, survives reloads, undoes and keeps', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://zap.test:${port}/`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'zapper.start', { tabId });
    await expect(page.locator('noad-zapper')).toHaveCount(1);
    // The toolbar is in a closed shadow root.
    expect(await page.evaluate(() => document.querySelector('noad-zapper')?.shadowRoot ?? null)).toBeNull();

    // The page never sees the click that zaps.
    await page.evaluate(() => {
      (window as unknown as { clicks: number }).clicks = 0;
      document.addEventListener('click', () => (window as unknown as { clicks: number }).clicks++);
    });
    await clickAt(page, '#promo');
    await expect(page.locator('#promo')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(0);
    await expect
      .poll(() => rpc(ui, 'hiding.temp', { tabId }))
      .toEqual({
        host: 'zap.test',
        selectors: ['#promo'],
      });
    // Hidden by NoAd's stylesheet, not an inline style.
    await expect.poll(() => page.locator('#promo').getAttribute('style')).not.toContain('none');

    await clickAt(page, '#side');
    await expect(page.locator('#side')).toBeHidden();
    await page.keyboard.press('Control+z');
    await expect(page.locator('#side')).toBeVisible();
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#promo']);
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-zapper')).toHaveCount(0);

    // After a reload, in the same tab.
    await page.reload();
    await expect(page.locator('#promo')).toBeHidden();
    await expect(page.locator('article')).toBeVisible();
    // Not in another tab.
    const other = await context.newPage();
    await other.goto(url);
    await expect(other.locator('#promo')).toBeVisible();
    await other.close();

    // Keep it for good (all sites), then the temporary filter is gone.
    expect(await rpc(ui, 'hiding.tempKeep', { tabId, selector: '#promo', scope: 'all' })).toEqual({
      filter: '###promo',
    });
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['###promo'] });
    expect(((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors).toEqual([]);
    await rpc(ui, 'myFilters.remove', { filter: '###promo' });

    // Closing the tab forgets its filters.
    await rpc(ui, 'zapper.start', { tabId });
    await clickAt(page, '#side');
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(1);
    await page.close();
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(0);
  });

  test('zapping a modal unlocks scrolling and removes the backdrop; Unlock scroll works alone', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://locked.test:${port}/locked`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);

    expect(await rpc(ui, 'hiding.unlock', { tabId })).toEqual({ unlocked: true, backdrops: 1 });
    await expect(page.locator('#backdrop')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('auto');
    await expect(page.locator('#modal')).toBeVisible(); // has text: not a backdrop

    await page.reload();
    await rpc(ui, 'zapper.start', { tabId });
    await clickAt(page, '#modal');
    await expect(page.locator('#modal')).toBeHidden();
    await expect(page.locator('#backdrop')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('auto');
  });

  test('picker: Preview is a button, and "All sites" saves a filter without a site', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://pick.test:${port}/`;
    await page.goto(url);
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });
    const panel = await pickerPanel(page);
    await expect(panel.getByTestId('picker-hint')).toBeVisible();
    await page.mouse.move(5, 5);
    await page.hover('#promo');
    await page.keyboard.press('Enter');
    const filter = panel.getByTestId('picker-filter');
    await expect(filter).toHaveValue('pick.test###promo');

    const preview = panel.getByTestId('picker-preview');
    await expect(preview).toHaveRole('button');
    await expect(preview).toHaveAttribute('aria-pressed', 'false');
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');
    await expect(preview).toHaveText('Stop preview');
    await expect(page.locator('#promo')).toBeHidden();
    await preview.click();
    await expect(page.locator('#promo')).toBeVisible();

    await panel.getByTestId('picker-scope-all').click();
    await expect(filter).toHaveValue('###promo');
    await panel.getByTestId('picker-save').click();
    await expect(panel.getByTestId('picker-saved')).toBeVisible();
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['###promo'] });
    await rpc(ui, 'myFilters.remove', { filter: '###promo' });
  });

  test('annoyance kinds hide chat, sign-up pop-ups and floating video, and unstick bars', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://annoy.test:${port}/annoy`;
    await page.goto(url);
    await expect(page.locator('#intercom-container')).toBeVisible();
    await expect(page.locator('#news')).toBeVisible();

    await rpc(ui, 'hiding.setAnnoyances', {
      host: 'annoy.test',
      kinds: ['sticky', 'floatingVideo', 'newsletter', 'chat'],
    });
    await page.reload();
    await expect(page.locator('#intercom-container')).toBeHidden();
    await expect(page.locator('#news')).toBeHidden();
    await expect(page.locator('#float')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.getElementById('bar')!).position))
      .toBe('static');
    await expect(page.locator('article')).toBeVisible();

    // Only on that site.
    const other = await context.newPage();
    await other.goto(`http://other.test:${port}/annoy`);
    await expect(other.locator('#intercom-container')).toBeVisible();
    await expect(other.locator('#news')).toBeVisible();
    await other.close();

    expect(await rpc(ui, 'hiding.setAnnoyances', { host: 'annoy.test', kinds: [] })).toEqual({ sites: [] });
  });

  test('popup Hide tab and Dashboard Hiding section', async ({ context, extensionId, openExtensionPage }) => {
    const page = await context.newPage();
    const url = `http://tab.test:${port}/`;
    await page.goto(url);
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'myFilters.save', { text: 'tab.test##.promo\nother.test##.x\n##.everywhere' });
    await rpc(ui, 'zapper.start', { tabId });
    await page.bringToFront();
    await clickAt(page, '#side');
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#side']);
    await page.keyboard.press('Escape');

    // The popup follows the active tab: open it in the background of the site's tab.
    const popup = await context.newPage();
    await page.bringToFront();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByTestId('site-hostname')).toHaveText('tab.test');
    await popup.getByTestId('popup-tab-hide').click();
    const hide = popup.getByTestId('popup-hide');
    await expect(hide).toBeVisible();
    await expect(hide.getByTestId('hide-temp')).toContainText('#side');
    await expect(hide.getByTestId('hide-saved')).toContainText('tab.test##.promo');
    await expect(hide.getByTestId('hide-saved')).not.toContainText('other.test');
    await hide.getByTestId('hide-remove').click();
    await expect(hide.getByTestId('hide-temp')).toContainText('Nothing zapped');
    await expect(page.locator('#side')).toBeVisible();
    await hide.getByTestId('hide-annoyances').locator('summary').click();
    await hide.getByRole('switch', { name: 'Chat widgets' }).click();
    await expect(hide.getByTestId('hide-note')).toHaveText('Reload the page to apply.');

    const dash = await openExtensionPage('dashboard.html#hiding');
    await expect(dash.getByTestId('hiding-page')).toBeVisible();
    await expect(dash.getByTestId('hiding-groups')).toContainText('All sites');
    await expect(dash.getByTestId('hiding-groups')).toContainText('tab.test');
    await expect(dash.getByTestId('hiding-annoyances')).toContainText('Chat widgets');
  });

  test('popup Stats: Block a domain the page loaded from, on this site only', async ({
    context,
    extensionId,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://shop.test:${port}/`;
    // The page loads a script from another site.
    await page.goto(url);
    await page.evaluate((src) => {
      const s = document.createElement('script');
      s.src = src;
      document.body.append(s);
    }, `http://cdn.other.test:${port}/lib.js`);
    await expect
      .poll(() => page.evaluate(() => (window as { libLoaded?: boolean }).libLoaded === true))
      .toBe(true);

    const popup = await context.newPage();
    await page.bringToFront();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByTestId('site-hostname')).toHaveText('shop.test');
    await popup.getByTestId('popup-tab-stats').click();
    await popup.getByTestId('domains-view-loaded').click();
    const loaded = popup.getByTestId('loaded-domains');
    const row = loaded.getByTestId('loaded-domain').filter({ hasText: 'cdn.other.test' });
    await expect(row).toBeVisible();
    // Own-site loads are not listed.
    await expect(loaded).not.toContainText('shop.test');

    await row.getByTestId('domain-block').click();
    await expect(row.getByTestId('domain-block')).toHaveText('Undo');
    await expect(loaded.getByTestId('domain-block-note')).toBeVisible();
    const filter = '||cdn.other.test^$domain=shop.test';
    expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).toContain(filter);

    // Blocked on this site, not on another one.
    const load = (p: Page) =>
      p.evaluate(
        (src) =>
          new Promise<string>((resolve) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve('loaded');
            s.onerror = () => resolve('blocked');
            document.body.append(s);
          }),
        `http://cdn.other.test:${port}/lib.js?${Math.random()}`,
      );
    await page.reload();
    await expect.poll(() => load(page)).toBe('blocked');
    const other = await context.newPage();
    await other.goto(`http://news.test:${port}/`);
    expect(await load(other)).toBe('loaded');
    await other.close();

    // Undo removes the rule.
    await row.getByTestId('domain-block').click();
    await expect(row.getByTestId('domain-block')).toHaveText('Block');
    expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).not.toContain(filter);
  });
});
