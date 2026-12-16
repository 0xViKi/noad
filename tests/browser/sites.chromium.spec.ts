import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * Site settings on Chromium Standard (DNR, priority 7000): block scripts
 * (requests, and inline scripts through a page CSP), block images, the
 * denylist, a temporary pause, and reset. They beat a list exception.
 */
let server: Server;
let port = 0;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.endsWith('.js')) res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* ok */');
    else if (path.endsWith('.png')) res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    else {
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<!doctype html><title>news</title><script>document.title = "inline ran"</script><p>news');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function loadImage(page: Page, src: string): Promise<'loaded' | 'blocked'> {
  return page.evaluate(
    (url) =>
      new Promise<'loaded' | 'blocked'>((resolve) => {
        const img = new Image();
        img.onload = () => resolve('loaded');
        img.onerror = () => resolve('blocked');
        img.src = url;
      }),
    src,
  );
}

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('blocks by site settings, denies a site, pauses for a time and resets', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#sites');
    await waitReady(ui);
    // A list exception for the script: the site setting must still win.
    await rpc(ui, 'lists.importCustom', { title: 'Allow', text: '! Title: Allow\n@@/lib.js$script\n' });
    const state = (await rpc(ui, 'protection.get')) as { siteScope: string };
    expect(state.siteScope).toBe('top');

    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    await expect(page).toHaveTitle('inline ran');
    expect(await loadScript(page, `http://cdn.other.test:${port}/lib.js`)).toBe('loaded');

    // Add the site in the Sites section and turn on "Block scripts".
    await ui.getByTestId('site-input').fill('https://www.news.test/some/page');
    await ui.getByTestId('site-add-edit').click();
    await ui.getByTestId('dash-site-scripts').getByRole('switch').click();
    await expect(ui.getByTestId('site-policy')).toContainText('Blocks scripts');

    await expect
      .poll(async () => {
        await page.reload();
        return page.title();
      })
      .toBe('news');
    expect(await loadScript(page, `http://cdn.other.test:${port}/lib.js?1`)).toBe('blocked');
    expect(await loadScript(page, `http://news.test:${port}/own.js`)).toBe('blocked');
    expect(await loadImage(page, `http://img.other.test:${port}/a.png`)).toBe('loaded');

    // Block images too.
    await ui.getByTestId('dash-site-images').getByRole('switch').click();
    await expect
      .poll(() => loadImage(page, `http://img.other.test:${port}/b.png?${Date.now()}`))
      .toBe('blocked');
    // Another site is not affected.
    const other = await context.newPage();
    await other.goto(`http://blog.test:${port}/`);
    await expect(other).toHaveTitle('inline ran');
    expect(await loadImage(other, `http://img.other.test:${port}/c.png`)).toBe('loaded');

    // Denylist: the site does not load, as a page or from other pages.
    await ui.getByTestId('site-input').fill('ads.bad.test');
    await ui.getByTestId('site-add-deny').click();
    await expect(ui.getByTestId('denylist')).toContainText('ads.bad.test');
    await expect
      .poll(() => loadImage(other, `http://ads.bad.test:${port}/x.png?${Date.now()}`))
      .toBe('blocked');
    await expect(other.goto(`http://ads.bad.test:${port}/`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);

    // A temporary pause beats the site settings, and records when it ends.
    const paused = (await rpc(ui, 'protection.pauseSite', {
      hostname: 'news.test',
      paused: true,
      minutes: 60,
    })) as { settings: { pauseUntil: Record<string, number> } };
    expect(paused.settings.pauseUntil['news.test']).toBeGreaterThan(Date.now() + 59 * 60_000);
    await expect
      .poll(async () => {
        await page.reload();
        return page.title();
      })
      .toBe('inline ran');

    // Reset: settings and pause go.
    await ui.reload();
    await ui.getByTestId('site-policy').getByRole('button', { name: 'Edit' }).click();
    await ui.getByTestId('dash-site-reset').click();
    await expect(ui.getByTestId('site-policies')).toHaveCount(0);
    await expect(ui.getByTestId('allowlist')).toHaveCount(0);
    const after = (await rpc(ui, 'protection.get')) as {
      settings: { sites: unknown[]; pausedSites: string[] };
    };
    expect(after.settings.pausedSites).toEqual([]);
    expect(after.settings.sites).toHaveLength(1); // the denylist entry stays
  });
});
