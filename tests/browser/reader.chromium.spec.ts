import { readFileSync, readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { pngPixel } from '../fixtures/png.ts';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Reader view in a real page: activation time over the whole article corpus,
 * the page restored exactly on close (DOM snapshot diff), keys, preferences
 * that persist, auto-activation, the message on pages that are not articles,
 * and a page with a strict Content Security Policy.
 */

const DIR = new URL('../fixtures/articles/pages/', import.meta.url);
const EXPECTED = JSON.parse(
  readFileSync(new URL('../fixtures/articles/expected.json', import.meta.url), 'utf8'),
) as Record<string, { article: boolean; title?: string }>;
const FILES = readdirSync(DIR)
  .filter((f) => f.endsWith('.html'))
  .sort();
const ARTICLES = FILES.filter((f) => EXPECTED[f]?.article);

interface State {
  active: boolean;
  title: string | null;
  words: number;
  ms: number;
  error: string | null;
  prefs: { fontSize: number; theme: string } | null;
}

let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const csp = url.pathname.startsWith('/csp/');
    const file = url.pathname.replace(/^\/(csp\/)?/, '');
    if (!FILES.includes(file)) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        ...(csp ? { 'content-security-policy': "default-src 'none'; img-src 'self'" } : {}),
      })
      .end(readFileSync(new URL(file, DIR)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function tabIdOf(ui: Page, url: string): Promise<number> {
  return ui.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!, url);
}

const snapshot = (page: Page) => page.evaluate(() => document.documentElement.outerHTML);

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('opens every corpus article within budget and restores the page exactly', async ({
    context,
    openExtensionPage,
  }) => {
    test.setTimeout(120_000);
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const times: number[] = [];
    for (const file of ARTICLES) {
      const url = `http://reader.test:${port}/${file}`;
      await page.goto(url);
      const tabId = await tabIdOf(ui, url);
      // Cosmetic filtering may still shorten the page just after load: scroll a little and let it settle.
      await page.evaluate(() => window.scrollTo(0, 120));
      await page.waitForTimeout(50);
      const scroll = await page.evaluate(() => window.scrollY);
      const before = await snapshot(page);
      const on = (await rpc(ui, 'reader.toggle', { tabId })) as State;
      expect(on.active, file).toBe(true);
      expect(on.title, file).toBe(EXPECTED[file]!.title);
      times.push(on.ms);
      // The page cannot reach the overlay.
      expect(await page.evaluate(() => document.querySelector('noad-reader')?.shadowRoot ?? 'none')).toBe(
        'none',
      );
      expect(await page.evaluate(() => document.body.hasAttribute('inert'))).toBe(true);
      const off = (await rpc(ui, 'reader.toggle', { tabId })) as State;
      expect(off.active).toBe(false);
      expect(await snapshot(page), file).toBe(before);
      expect(await page.evaluate(() => window.scrollY), `${file} scroll`).toBe(scroll);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1]!;
    console.log(
      `reader activation (ms): median ${times[times.length >> 1]!.toFixed(1)}, p95 ${p95.toFixed(1)}, max ${times.at(-1)!.toFixed(1)}`,
    );
    expect(p95).toBeLessThan(250);
  });

  test('keys, preferences, page messages and auto-activation', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://reader.test:${port}/04-blog-sourdough.html`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'reader.toggle', { tabId });

    // Keys go to the overlay: "+" makes the text larger and is saved as the default.
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    await expect
      .poll(
        async () => ((await rpc(ui, 'reader.get')) as { defaults: { fontSize: number } }).defaults.fontSize,
      )
      .toBe(21);
    await page.keyboard.press('Escape');
    expect(((await rpc(ui, 'reader.state', { tabId })) as State).active).toBe(false);
    expect(await page.evaluate(() => document.querySelector('noad-reader'))).toBeNull();

    // The saved preference applies next time, and the site's own settings win over the defaults.
    await rpc(ui, 'reader.setSite', { host: 'reader.test', patch: { prefs: { theme: 'dark' } } });
    const again = (await rpc(ui, 'reader.toggle', { tabId })) as State;
    expect(again.prefs).toMatchObject({ fontSize: 21, theme: 'dark' });
    await rpc(ui, 'reader.toggle', { tabId });

    // A page that is not an article: a message, and the page is not changed otherwise.
    const listUrl = `http://reader.test:${port}/34-not-article-search.html`;
    await page.goto(listUrl);
    const fail = (await rpc(ui, 'reader.toggle', { tabId: await tabIdOf(ui, listUrl) })) as State;
    expect(fail.active).toBe(false);
    expect(fail.error).toMatch(/not an article/);
    expect(await page.evaluate(() => document.querySelectorAll('noad-reader').length)).toBe(1);
    expect(await page.evaluate(() => document.body.hasAttribute('inert'))).toBe(false);

    // Auto-activation: articles on the site open in Reader view; other pages stay as they are.
    await rpc(ui, 'reader.setSite', { host: 'reader.test', patch: { auto: true } });
    const autoUrl = `http://reader.test:${port}/13-minimal-solar.html`;
    await page.goto(autoUrl);
    await expect
      .poll(
        async () => ((await rpc(ui, 'reader.state', { tabId: await tabIdOf(ui, autoUrl) })) as State).active,
      )
      .toBe(true);
    await page.goto(listUrl);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.querySelector('noad-reader'))).toBeNull();
  });

  test('works on a page with a strict Content Security Policy', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    await rpc(ui, 'reader.setDefaults', { theme: 'sepia' });
    const page = await context.newPage();
    await page.setViewportSize({ width: 800, height: 600 });
    const url = `http://reader.test:${port}/csp/01-news-bees.html`;
    await page.goto(url);
    const on = (await rpc(ui, 'reader.toggle', { tabId: await tabIdOf(ui, url) })) as State;
    expect(on.active).toBe(true);
    // Sepia background (#f4ead5) where the page had white: the overlay's styles applied.
    const px = pngPixel(await page.screenshot(), 10, 590);
    expect(px).toEqual({ r: 0xf4, g: 0xea, b: 0xd5 });
  });

  test('bundled fonts load under a strict CSP, only while Reader view is open', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    await rpc(ui, 'reader.setDefaults', { theme: 'cyberpunk', fontFamily: 'sans' });
    const page = await context.newPage();
    await page.setViewportSize({ width: 800, height: 600 });
    // An article with code blocks: Reader view asks for the monospace font itself (reader.fonts).
    const url = `http://reader.test:${port}/csp/30-docs-csv.html`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);
    const faces = () =>
      page.evaluate(() =>
        [...document.fonts]
          .filter((f) => f.family.includes('NoAd'))
          .map((f) => `${f.family.replace(/"/g, '')}/${f.status}`),
      );
    expect(await faces()).toEqual([]);
    expect(((await rpc(ui, 'reader.toggle', { tabId })) as State).active).toBe(true);
    await expect
      .poll(async () => [...new Set(await faces())].sort())
      .toEqual(['NoAd Atkinson/loaded', 'NoAd JetBrains Mono/loaded', 'NoAd Space Grotesk/loaded']);
    // Cyberpunk background: #0b0b10, or a scanline row 2% lighter.
    const px = pngPixel(await page.screenshot(), 10, 590);
    expect(Math.max(px.r, px.g, px.b)).toBeLessThan(0x18);
    expect(px.b).toBeGreaterThan(px.r);
    expect(((await rpc(ui, 'reader.toggle', { tabId })) as State).active).toBe(false);
    expect(await faces()).toEqual([]);
    expect(pageErrors(page)).toEqual([]);
  });
});

test('dashboard: defaults and per-site settings', async ({ openExtensionPage }) => {
  const page = await openExtensionPage('dashboard.html#reader');
  await expect(page.getByTestId('reader-sites-empty')).toBeVisible();
  await page.getByTestId('reader-theme').selectOption('dark');
  await page.getByTestId('reader-images').selectOption('none');
  await expect
    .poll(async () => ((await rpc(page, 'reader.get')) as { defaults: object }).defaults)
    .toMatchObject({ theme: 'dark', images: 'none' });
  // An invalid site name cannot be added.
  await page.getByTestId('reader-site-input').fill('not a site');
  await expect(page.getByRole('button', { name: 'Add' })).toBeDisabled();
  await page.getByTestId('reader-site-input').fill('https://www.Example.com/news');
  await page.getByRole('button', { name: 'Add' }).click();
  const row = page.getByTestId('reader-site-example.com');
  await expect(row).toBeVisible();
  await row.getByTestId('reader-site-selector').fill('main article');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => ((await rpc(page, 'reader.get')) as { sites: object[] }).sites)
    .toEqual([{ host: 'example.com', auto: true, selector: 'main article' }]);
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('reader-sites-empty')).toBeVisible();
  expect(pageErrors(page)).toEqual([]);
});

test('without site access, the popup button is the way in (activeTab)', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('popup.html');
  await waitReady(ui);
  const page = await context.newPage();
  const url = `http://reader.test:${port}/01-news-bees.html`;
  await page.goto(url);
  await page.bringToFront();
  // Without site access the tab's address is hidden; the active tab is the page.
  const tabId = await ui.evaluate(
    async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]!.id!,
  );
  // An extension page that is not the popup has no activeTab grant: refused, nothing changes.
  await expect(rpc(ui, 'reader.toggle', { tabId })).rejects.toThrow();
  expect(await page.evaluate(() => document.querySelector('noad-reader'))).toBeNull();
});
