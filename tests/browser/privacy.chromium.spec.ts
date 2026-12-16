import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 6 on Chromium Standard: a site on a bundled threat list opens the
 * blocked page with a security warning; tracking parameters are removed from
 * page addresses (needs all-sites access, like every DNR redirect).
 */
let server: Server;
let port = 0;

/** A domain the bundled phishing list blocks (every host resolves to this machine in tests). */
const phishingHost = (() => {
  const text = readFileSync(
    new URL('../../apps/extension/lists/phishing-filter.txt', import.meta.url),
    'utf8',
  );
  const m = /^\|\|([a-z0-9.-]+)\^$/m.exec(text);
  if (!m?.[1]) throw new Error('no domain in the phishing list');
  return m[1];
})();

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<!doctype html><title>landed</title><p>landed<canvas width="120" height="40"></canvas>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('blocks a phishing site with a security warning', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://${phishingHost}:${port}/login`).catch(() => undefined);
    await page.waitForURL(/blocked\.html/);
    await expect(page.getByTestId('blocked-host')).toHaveText(phishingHost);
    await expect(page.getByTestId('blocked-threat')).toContainText('Phishing URL Blocklist');
  });

  test('removes tracking parameters from page addresses', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://shop.test:${port}/item?id=7&utm_source=news&utm_campaign=x&color=red`);
    await expect(page).toHaveTitle('landed');
    expect(page.url()).toBe(`http://shop.test:${port}/item?id=7&color=red`);
  });
});

/** What a page sees: notification permission, a canvas readout, device details. */
const probe = (page: Page) =>
  page.evaluate(async () => {
    const c = document.querySelector('canvas')!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f60';
    ctx.fillRect(0, 0, 120, 40);
    ctx.fillStyle = '#069';
    ctx.font = '16px sans-serif';
    ctx.fillText('NoAd fingerprint', 4, 24);
    const gl = document.createElement('canvas').getContext('webgl');
    return {
      permission: Notification.permission,
      asked: await Notification.requestPermission(),
      canvas: [c.toDataURL(), c.toDataURL()],
      cores: navigator.hardwareConcurrency,
      renderer: gl ? (gl.getParameter(0x9246) as string) : null,
      native: Function.prototype.toString.call(HTMLCanvasElement.prototype.toDataURL),
    };
  });

test.describe('page guards and browser settings', () => {
  test.use({ allSites: true, grant: ['privacy'] });

  test('the guards answer notification prompts and blur the canvas fingerprint, except on paused sites', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#privacy');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://guard.test:${port}/`);
    const before = await probe(page);

    await ui.getByRole('switch', { name: 'Block notification prompts' }).click();
    await ui.getByRole('switch', { name: 'Turn the fingerprint guard on' }).click();
    await expect(ui.getByTestId('privacy-guard-status')).toBeVisible();

    await page.goto(`http://guard.test:${port}/a`);
    const first = await probe(page);
    expect(first.permission).toBe('denied');
    expect(first.asked).toBe('denied');
    expect(first.cores).toBe(4);
    // Repeat readouts in a page agree; another page load gives another image.
    expect(first.canvas[0]).toBe(first.canvas[1]);
    expect(first.canvas[0]).not.toBe(before.canvas[0]);
    expect(first.native).toContain('[native code]');
    if (first.renderer !== null) expect(first.renderer).toBe('ANGLE (Generic GPU)');
    await page.goto(`http://guard.test:${port}/b`);
    expect((await probe(page)).canvas[0]).not.toBe(first.canvas[0]);

    await rpc(ui, 'protection.pauseSite', { hostname: 'guard.test', paused: true });
    await expect
      .poll(async () => {
        await page.goto(`http://guard.test:${port}/c`);
        return (await probe(page)).cores;
      })
      .toBe(before.cores);
    expect((await probe(page)).canvas[0]).toBe(before.canvas[0]);
  });

  test("shows and changes the browser's own privacy settings", async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#privacy');
    await waitReady(ui);
    const row = ui.getByTestId('browser-privacy-webrtc');
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Use the private setting' }).click();
    await expect(row.getByRole('combobox')).toHaveValue('default_public_interface_only');
    await expect(row).toContainText('Set by NoAd');
    const policy = () =>
      ui.evaluate(async () => (await chrome.privacy.network.webRTCIPHandlingPolicy.get({})).value);
    expect(await policy()).toBe('default_public_interface_only');
    await row.getByRole('button', { name: 'Browser default' }).click();
    await expect(row.getByRole('combobox')).toHaveValue('default');
    expect(await policy()).toBe('default');
  });
});
