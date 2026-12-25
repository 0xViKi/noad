import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { chromium } from '@playwright/test';
import { CHROMIUM_DIST, expect, test } from './fixtures.ts';
import { clickTool, rpc, toolPart, waitReady } from './helpers.ts';

/**
 * Pop-up blocking with the bundled lists: EasyList `||popads.net^$popup`.
 * Every host resolves to the local server, so nothing leaves the machine.
 *
 * Closing a pop-up is checked in a browser with no automation attached:
 * Playwright holds each new tab paused for its debugger, and a tab closed in
 * that pause can leave the opener's `window.open` waiting (a test-harness
 * effect; a browser without a debugger returns from it at once).
 */
let server: Server;
let port = 0;
const reports: Record<string, string>[] = [];

/** A page that opens `/pop?n=` as a pop-up, waits up to 4 s, reports, then goes to the next case. */
function openerPage(n: number, last: number, blankFirst: boolean): string {
  return `<!doctype html><title>opener</title><script>
const n = ${n}, s = Date.now();
const target = 'http://www.popads.net:${port}/pop?n=' + n;
// Give the lists time to load once at browser start.
setTimeout(() => {
  const w = window.open(${blankFirst ? "'about:blank'" : 'target'}, '_blank');
  ${blankFirst ? 'if (w) setTimeout(() => (w.location.href = target), 100);' : ''}
  const t0 = Date.now();
  const tick = () => {
    if (!w || w.closed || Date.now() - t0 > 4000) {
      fetch('/report?n=' + n + '&closed=' + (w ? w.closed : 'null')).then(() => {
        if (n < ${last}) location.href = '/opener?n=' + (n + 1);
      });
      return;
    }
    setTimeout(tick, 50);
  };
  tick();
}, n === 1 ? 3000 : 0);
</script>`;
}

/**
 * A video page whose player opens an ad in a new tab on click (no link), and
 * an ordinary link that opens a story in a new tab.
 */
const VIDEO_PAGE = () => `<!doctype html><title>video</title>
<div id="player" style="width:600px;height:300px;background:#000"></div>
<p><a id="story" href="http://friends.test:${port}/article" target="_blank">A story</a></p>
<script>
window.w = null;
document.getElementById('player').addEventListener('click', () => {
  window.w = window.open('http://cheap-deals.test:${port}/landing');
});
</script>`;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.pathname === '/report') {
      reports.push(Object.fromEntries(u.searchParams));
      res.end('ok');
      return;
    }
    const html =
      u.pathname === '/video'
        ? VIDEO_PAGE()
        : u.pathname === '/opener'
          ? openerPage(Number(u.searchParams.get('n')), 4, u.searchParams.get('n') === '4')
          : '<!doctype html><title>page</title><p>page';
    res.writeHead(200, { 'content-type': 'text/html' }).end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Opens `url` from the page; true when the pop-up was closed within 3 s. */
function popupClosed(page: Page, url: string): Promise<boolean> {
  return page.evaluate(
    (u) =>
      new Promise<boolean>((resolve) => {
        const w = window.open(u, '_blank');
        if (w === null) return resolve(false);
        const started = Date.now();
        const tick = (): void => {
          if (w.closed) return resolve(true);
          if (Date.now() - started > 3000) {
            w.close();
            return resolve(false);
          }
          setTimeout(tick, 50);
        };
        tick();
      }),
    url,
  );
}

test.describe('Pop-up blocking', () => {
  test('closes pop-ups that $popup filters match, also ones that open blank first', async () => {
    test.setTimeout(60_000);
    reports.length = 0;
    const profile = mkdtempSync(join(tmpdir(), 'noad-popups-'));
    const browser = spawn(
      chromium.executablePath(),
      [
        '--headless=new',
        '--no-sandbox',
        '--no-first-run',
        // Pop-under scripts open on a click, which Chrome's own blocker lets
        // through; the page here has no click, so that blocker is off.
        '--disable-popup-blocking',
        `--user-data-dir=${profile}`,
        `--disable-extensions-except=${CHROMIUM_DIST}`,
        `--load-extension=${CHROMIUM_DIST}`,
        '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost',
        `http://news.test:${port}/opener?n=1`,
      ],
      { stdio: 'ignore' },
    );
    try {
      await expect.poll(() => reports.length, { timeout: 45_000 }).toBe(4);
      expect(reports).toEqual([
        { n: '1', closed: 'true' },
        { n: '2', closed: 'true' },
        { n: '3', closed: 'true' },
        { n: '4', closed: 'true' }, // about:blank first, then the pop-up address
      ]);
    } finally {
      const exited = new Promise((resolve) => browser.once('exit', resolve));
      browser.kill();
      await exited;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  test('keeps other pop-ups open, and all pop-ups on a paused site', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await popupClosed(page, `http://friends.test:${port}/article`)).toBe(false);

    await rpc(ui, 'protection.pauseSite', { hostname: 'news.test', paused: true });
    // Paused: nothing is checked, so the pop-up stays.
    expect(await popupClosed(page, `http://www.popads.net:${port}/pop?n=9`)).toBe(false);
  });

  test.describe('pop-up guard', () => {
    test.use({ allSites: true });

    test('closes the ad tab a click on a video opens, shows why, and follows the site policy', async ({
      context,
      extensionId,
      openExtensionPage,
    }) => {
      const ui = await openExtensionPage('popup.html');
      await waitReady(ui);
      const page = await context.newPage();
      const url = `http://video.test:${port}/video`;
      await page.goto(url);
      const tabId = await ui.evaluate(
        async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!,
        url,
      );
      const opened = () => page.evaluate(() => (window as unknown as { w: Window | null }).w);
      const closed = () => page.evaluate(() => (window as unknown as { w: Window | null }).w?.closed ?? null);
      const pages = () => context.pages().filter((p) => p.url().includes('cheap-deals.test')).length;

      // A click on the player (not a link) opens another site: closed, with a notice.
      await page.mouse.click(100, 100);
      await expect.poll(closed).toBe(true);
      type View = {
        policy: string | null;
        guard: boolean;
        items: { kind: string; url: string; why: string }[];
      };
      await expect
        .poll(async () => ((await rpc(ui, 'popups.recent', { tabId })) as View).items.length)
        .toBe(1);
      const view = (await rpc(ui, 'popups.recent', { tabId })) as View;
      expect(view).toMatchObject({ policy: null, guard: true });
      expect(view.items[0]).toMatchObject({ kind: 'guard', url: `http://cheap-deals.test:${port}/landing` });
      expect(view.items[0]!.why).toBe(
        'Pop-up guard: you clicked a part of the page that is not a link, and the page opened cheap-deals.test.',
      );
      await expect
        .poll(async () => (await toolPart(page, 'noad-notice', 'title'))?.text)
        .toBe('NoAd blocked a pop-up');
      expect((await toolPart(page, 'noad-notice', 'why'))?.text).toBe(view.items[0]!.why);

      // The popup's Site view lists it, with the reason (Pop-ups panel).
      await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
      const popup = await context.newPage();
      await page.bringToFront();
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await expect(popup.getByTestId('site-popups-tile-sub')).toContainText('1 blocked');
      await popup.getByTestId('site-popups-tile').click();
      const section = popup.getByTestId('site-popups');
      await expect(section).toBeVisible();
      await expect(popup.getByTestId('popups-filters')).toHaveAttribute('aria-pressed', 'true');
      await section.getByRole('button', { name: 'Why?' }).click();
      await expect(popup.getByTestId('popups-why')).toHaveText(view.items[0]!.why);
      await popup.close();

      // A link to another site is let through.
      await page.click('#story');
      await expect.poll(() => context.pages().some((p) => p.url().includes('friends.test'))).toBe(true);

      // The notice's "Allow on this site": pop-ups stay open on this site.
      await page.mouse.click(100, 100);
      await expect.poll(async () => (await toolPart(page, 'noad-notice', 'allow'))?.hidden).toBe(false);
      await clickTool(page, 'noad-notice', 'allow');
      await expect
        .poll(async () => ((await rpc(ui, 'popups.recent', { tabId })) as View).policy)
        .toBe('allow');
      const before = pages();
      await page.mouse.click(100, 100);
      await expect.poll(pages).toBe(before + 1);
      expect(await opened()).not.toBeNull();
      expect(await closed()).toBe(false);

      // Block all: even the link is closed.
      await rpc(ui, 'popups.setPolicy', { host: 'video.test', policy: 'block' });
      const links = context.pages().filter((p) => p.url().includes('friends.test')).length;
      await page.click('#story');
      await expect
        .poll(async () => ((await rpc(ui, 'popups.recent', { tabId })) as View).items[0]?.kind)
        .toBe('site');
      expect(context.pages().filter((p) => p.url().includes('friends.test')).length).toBe(links);
      await rpc(ui, 'popups.setPolicy', { host: 'video.test', policy: null });
    });

    test('Light mode has no guard; "Don\'t show again" turns the notice off', async ({
      context,
      openExtensionPage,
    }) => {
      const ui = await openExtensionPage('popup.html');
      await waitReady(ui);
      const page = await context.newPage();
      await page.goto(`http://video.test:${port}/video`);
      const closed = () => page.evaluate(() => (window as unknown as { w: Window | null }).w?.closed ?? null);
      await page.mouse.click(100, 100);
      await expect.poll(closed).toBe(true);
      await expect.poll(async () => (await toolPart(page, 'noad-notice', 'mute'))?.hidden).toBe(false);
      await clickTool(page, 'noad-notice', 'mute');
      await expect
        .poll(
          async () =>
            ((await rpc(ui, 'config.get')) as { config: { notifications: { popups: boolean } } }).config
              .notifications.popups,
        )
        .toBe(false);
      await rpc(ui, 'config.update', { notifications: { popups: true } });

      await rpc(ui, 'protection.update', { mode: 'light' });
      await page.reload();
      await page.mouse.click(100, 100);
      await page.waitForTimeout(1500);
      expect(await closed()).toBe(false);
      await rpc(ui, 'protection.update', { mode: 'medium' });
    });
  });
});
