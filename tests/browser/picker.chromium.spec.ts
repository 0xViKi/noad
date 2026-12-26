import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { clickTool, rpc, toolPart, waitReady } from './helpers.ts';

/**
 * Element picker in a real page: the page script highlights the element,
 * proposes selectors in its sheet (a closed shadow root in the top layer),
 * saves the filter to "My filters", the element is hidden at once and on the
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

    // The picker is in a closed shadow root; the page cannot see it.
    await expect(page.locator('noad-picker')).toHaveCount(1);
    expect(await page.evaluate(() => document.querySelector('noad-picker')?.shadowRoot ?? null)).toBeNull();
    const part = (k: string) => toolPart(page, 'noad-picker', k);
    await expect.poll(async () => (await part('hint'))?.text).toContain('Click an element');
    expect((await part('sheet'))?.hidden).toBe(true);

    // The glass takes the pointer: hover the image's place, then ↑ for its parent.
    const img = (await page.locator('#top-banner img').boundingBox())!;
    await page.mouse.move(10, 10);
    await page.mouse.move(img.x + 5, img.y + 5);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await part('filter'))?.value).toBe('picker.test###top-banner');
    await expect.poll(async () => (await part('hint'))?.text).toBe('1 element selected');
    // The slider goes from the exact selector to broader ones.
    expect(Number((await part('range'))?.value)).toBe(0);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await part('filter'))?.value).not.toBe('picker.test###top-banner');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await part('filter'))?.value).toBe('picker.test###top-banner');
    // Block its request instead.
    await clickTool(page, 'noad-picker', 'network');
    await expect.poll(async () => (await part('filter'))?.value).toBe(`||picker.test/banner.png`);
    await clickTool(page, 'noad-picker', 'network');

    // Edit by hand: hiding the whole page is refused; the article needs a confirmation.
    await clickTool(page, 'noad-picker', 'edit');
    const type = async (text: string) => {
      await clickTool(page, 'noad-picker', 'filter');
      await page.keyboard.press('Control+a');
      await page.keyboard.type(text);
    };
    await type('picker.test##body');
    await expect.poll(async () => (await part('save'))?.disabled).toBe(true);
    await type('picker.test##article');
    await expect.poll(async () => (await part('confirm-main'))?.hidden).toBe(false);
    expect((await part('save'))?.disabled).toBe(true);
    // Another site's name is refused by the background.
    await type('example.com###top-banner');
    await expect.poll(async () => (await part('hint'))?.text).toBe('1 element selected');
    // While you edit, Save stays inside the panel (wide system fonts wrap the row).
    const [save, panel] = [(await part('save'))!, (await part('panel'))!];
    expect(save.x + save.w).toBeLessThanOrEqual(panel.x + panel.w);
    await clickTool(page, 'noad-picker', 'save');
    await expect.poll(async () => (await part('error'))?.text).toContain('is not this site');
    // Typing never reached the page.
    expect(await page.evaluate(() => document.title)).toBe('picker');

    await type('picker.test###top-banner');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await part('saved'))?.hidden).toBe(false);
    await expect(page.locator('#top-banner')).toBeHidden();
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['picker.test###top-banner'] });

    // From "My filters" on the next load.
    await page.reload();
    await expect(page.locator('#top-banner')).toBeHidden();
    await expect(page.locator('article')).toBeVisible();

    // A new session starts in picking; Esc closes it.
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });
    await expect.poll(async () => (await part('hint'))?.text).toContain('Click an element');
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-picker')).toHaveCount(0);
    await rpc(ui, 'myFilters.remove', { filter: 'picker.test###top-banner' });
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: [] });
    await page.reload();
    await expect(page.locator('#top-banner')).toBeVisible();
  });

  test('only the picker on the page can save, and only with its token', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    // An extension page is not the picker.
    await expect(
      rpc(ui, 'picker.save', { token: 'a'.repeat(32), filter: 'picker.test##.x' }),
    ).rejects.toThrow();
    // No picker frame is web-accessible any more: a page cannot frame one.
    const page = await context.newPage();
    await page.goto(`http://picker.test:${port}/`);
    const id = new URL(ui.url()).host;
    await page.evaluate((src) => {
      const f = document.createElement('iframe');
      f.src = src;
      document.body.append(f);
    }, `chrome-extension://${id}/picker.html`);
    await page.waitForTimeout(500);
    expect(page.frames().some((f) => f.url().includes('/picker.html'))).toBe(false);
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: [] });
  });
});
