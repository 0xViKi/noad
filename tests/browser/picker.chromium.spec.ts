import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Element picker in a real page: the page script highlights and proposes a
 * selector, the panel (an extension page in a frame inside a closed shadow
 * root) saves it to "My filters", the element is hidden at once and on the
 * next load, and Undo takes it back.
 */

const PAGE = `<!doctype html><title>picker</title>
<body>
<div id="top-banner" class="promo"><img src="/banner.png" width="300" height="50" alt="ad"></div>
<article><h1>Story</h1>${'<p>Some real text for the story. '.repeat(40)}</p></article>
</body>`;

let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/banner.png') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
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

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('picks, saves, hides, survives a reload and undoes', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://picker.test:${port}/`;
    await page.goto(url);
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });

    // The panel is in a closed shadow root; the page cannot see it.
    expect(await page.evaluate(() => document.querySelector('noad-picker')?.shadowRoot ?? null)).toBeNull();
    const panel = await expect
      .poll(() => page.frames().find((f) => f.url().includes('/picker.html')))
      .toBeTruthy()
      .then(() => page.frames().find((f) => f.url().includes('/picker.html'))!);
    await expect(panel.getByTestId('picker-hint')).toBeVisible();
    // The token is not left in the panel's address.
    expect(panel.url()).not.toContain('#');

    await page.mouse.move(10, 10);
    await page.hover('#top-banner img');
    await page.keyboard.press('ArrowUp'); // the image's parent
    await page.keyboard.press('Enter');
    const filter = panel.getByTestId('picker-filter');
    await expect(filter).toHaveValue('picker.test###top-banner');
    await expect(panel.getByTestId('picker-count')).toHaveText('Matches 1 element.');
    await expect(panel.getByTestId('picker-network')).toContainText(`||picker.test/banner.png`);

    // Hiding the whole page is refused; hiding the article needs a confirmation.
    await filter.fill('picker.test##body');
    await expect(panel.getByTestId('picker-save')).toBeDisabled();
    await filter.fill('picker.test##article');
    await expect(panel.getByTestId('picker-confirm-main')).toBeVisible();
    await expect(panel.getByTestId('picker-save')).toBeDisabled();
    // Another site's name is refused by the background.
    await filter.fill('example.com###top-banner');
    await expect(panel.getByTestId('picker-count')).toHaveText('Matches 1 element.');
    await panel.getByTestId('picker-save').click();
    await expect(panel.getByTestId('picker-error')).toContainText('is not this site');

    await filter.fill('picker.test###top-banner');
    await panel.getByTestId('picker-save').click();
    await expect(panel.getByTestId('picker-saved')).toBeVisible();
    await expect(page.locator('#top-banner')).toBeHidden();
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['picker.test###top-banner'] });

    // From "My filters" on the next load.
    await page.reload();
    await expect(page.locator('#top-banner')).toBeHidden();
    await expect(page.locator('article')).toBeVisible();

    // Undo, in a new session.
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });
    const again = await expect
      .poll(() => page.frames().find((f) => f.url().includes('/picker.html')))
      .toBeTruthy()
      .then(() => page.frames().find((f) => f.url().includes('/picker.html'))!);
    await expect(again.getByTestId('picker-hint')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-picker')).toHaveCount(0);
    await rpc(ui, 'myFilters.remove', { filter: 'picker.test###top-banner' });
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: [] });
    await page.reload();
    await expect(page.locator('#top-banner')).toBeVisible();
  });

  test('only the picker panel can save, and only with its token', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    // An extension page is not the panel.
    await expect(
      rpc(ui, 'picker.save', { token: 'a'.repeat(32), filter: 'picker.test##.x' }),
    ).rejects.toThrow();
    // A web page cannot frame the panel by its static address (use_dynamic_url),
    // so it can neither probe for NoAd nor drive the panel.
    const page = await context.newPage();
    await page.goto(`http://picker.test:${port}/`);
    const id = new URL(ui.url()).host;
    await page.evaluate(
      (src) => {
        const f = document.createElement('iframe');
        f.src = src;
        document.body.append(f);
      },
      `chrome-extension://${id}/picker.html#${'b'.repeat(32)}`,
    );
    await page.waitForTimeout(500);
    expect(page.frames().some((f) => f.url().includes('/picker.html'))).toBe(false);
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: [] });
  });
});
