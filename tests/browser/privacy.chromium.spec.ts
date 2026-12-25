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
/** A page whose own scripts try the tricks at load (no click: no user activation). */
const SCAM_PAGE = `<!doctype html><title>scam</title><textarea>evil</textarea><script>
const len0 = history.length;
for (let i = 0; i < 20; i++) history.pushState({ i }, '', '#trap' + i);
const ta = document.querySelector('textarea');
ta.select();
window.result = { pushed: history.length - len0, copied: document.execCommand('copy') };
for (let i = 0; i < 6; i++) alert('loop');
</script>`;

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
  server = createServer((req, res) => {
    if (req.url === '/cookie') {
      res
        .writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sid=abc; Path=/; Max-Age=3600' })
        .end('<!doctype html><title>cookie</title><script>localStorage.setItem("k", "v")</script>');
      return;
    }
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        req.url === '/scam'
          ? SCAM_PAGE
          : '<!doctype html><title>landed</title><p>landed<canvas width="120" height="40"></canvas>',
      );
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
    await page.getByTestId('blocked-stay').click(); // or the tab closes after 3 s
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

  test('scam-page, clipboard and stronger fingerprint guards', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#privacy');
    await waitReady(ui);
    // Scam-page and clipboard guards are on by default.
    await rpc(ui, 'privacy.update', { fingerprintGuard: true, fingerprintStrong: true });
    await ui.reload();
    await expect(ui.getByTestId('privacy-guard-status')).toBeVisible();
    await expect(ui.getByRole('switch', { name: 'Stronger fingerprint guard: turn off' })).toBeVisible();
    const page = await context.newPage();
    await page.goto(`http://guard.test:${port}/s`);
    const r = await page.evaluate(async () => ({
      ids: [window.open, window.alert, history.pushState].map((f) => Function.prototype.toString.call(f)),
      screen: [screen.width === (outerWidth || innerWidth), screen.colorDepth],
      fonts: await (window as unknown as { queryLocalFonts?: () => Promise<unknown> })
        .queryLocalFonts?.()
        .then(
          () => 'listed',
          (e: Error) => e.name,
        ),
    }));
    let dialogs = 0;
    page.on('dialog', (d) => {
      dialogs++;
      void d.dismiss();
    });
    await page.goto(`http://guard.test:${port}/scam`);
    const loaded = await page.evaluate(
      () => (window as unknown as { result: { pushed: number; copied: boolean } }).result,
    );
    expect(loaded).toEqual({ pushed: 5, copied: false });
    expect(dialogs).toBe(3);
    for (const id of r.ids) expect(id).toContain('[native code]');
    expect(r.screen).toEqual([true, 24]);
    if (r.fonts !== undefined) expect(r.fonts).toBe('NotAllowedError');

    // Crypto-address swap in a copy handler: the selected address is kept.
    const btc = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const evil = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
    await page.setContent(
      `<p id="a">${btc}</p><script>document.addEventListener('copy', (e) => { e.clipboardData.setData('text/plain', '${evil}'); e.preventDefault(); window.copied = e.clipboardData.getData('text/plain'); });</script>`,
    );
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('a')!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    await page.keyboard.press('Control+C');
    expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(btc);
  });

  test('clean copied links (on by default)', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#privacy');
    await waitReady(ui);
    await expect(ui.getByTestId('privacy-guard-status')).toBeVisible();
    const page = await context.newPage();
    await page.goto(`http://guard.test:${port}/copy`);
    const link = 'https://shop.example/item?id=7&utm_source=news&fbclid=abc&color=red';
    await page.evaluate((text) => {
      const p = document.createElement('p');
      p.id = 'l';
      p.textContent = text;
      document.body.replaceChildren(p);
      document.addEventListener('copy', (e) => {
        (window as unknown as { copied?: string }).copied = e.clipboardData!.getData('text/plain');
      });
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('l')!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    }, link);
    await page.keyboard.press('Control+C');
    expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(
      'https://shop.example/item?id=7&color=red',
    );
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

    // An on/off setting shows Block | Allow: the private choice is lime, the other magenta.
    const pings = ui.getByTestId('browser-privacy-hyperlinkAuditing');
    const choice = pings.getByTestId('browser-privacy-hyperlinkAuditing-choice');
    const block = choice.getByRole('button', { name: 'Block' });
    const allow = choice.getByRole('button', { name: 'Allow' });
    await expect(allow).toHaveAttribute('aria-pressed', 'true');
    await expect(allow).toHaveClass(/bg-magenta/);
    await block.click();
    await expect(block).toHaveAttribute('aria-pressed', 'true');
    await expect(block).toHaveClass(/bg-lime/);
    const auditing = () =>
      ui.evaluate(async () => (await chrome.privacy.websites.hyperlinkAuditingEnabled.get({})).value);
    expect(await auditing()).toBe(false);
    await pings.getByRole('button', { name: 'Browser default' }).click();
    await expect(allow).toHaveAttribute('aria-pressed', 'true');
    expect(await auditing()).toBe(true);
  });
});

test.describe('forget sites', () => {
  test.use({ allSites: true, grant: ['browsingData'] });

  test("deletes one site's cookies and storage, not other sites'", async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#privacy');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://forget.test:${port}/cookie`);
    await page.goto(`http://keep.test:${port}/cookie`);
    const cookies = async (host: string) => (await context.cookies(`http://${host}:${port}/`)).length;
    expect(await cookies('forget.test')).toBe(1);
    expect(await cookies('keep.test')).toBe(1);

    await expect(ui.getByTestId('forget-needs-permission')).toHaveCount(0);
    await ui.getByTestId('forget-input').fill('www.forget.test');
    await ui.getByTestId('forget-now').click();
    await expect(ui.getByTestId('forget-done')).toContainText('Forgot forget.test');
    await expect.poll(() => cookies('forget.test')).toBe(0);
    expect(await cookies('keep.test')).toBe(1);
    await page.goto(`http://forget.test:${port}/`);
    expect(await page.evaluate(() => localStorage.getItem('k'))).toBeNull();
    await page.goto(`http://keep.test:${port}/`);
    expect(await page.evaluate(() => localStorage.getItem('k'))).toBe('v');

    // The keep-list is saved, invalid names refused.
    await ui.getByTestId('forget-keep').fill('bank.example\nnot a site!');
    await ui.getByTestId('forget-keep-save').click();
    await expect(ui.getByRole('alert')).toContainText('Not a site name');
    await ui.getByTestId('forget-keep').fill('https://Bank.example/login\nmail.example');
    await ui.getByTestId('forget-keep-save').click();
    await expect(ui.getByTestId('forget-done')).toHaveText('Keep-list saved.');
    await expect(ui.getByTestId('forget-keep')).toHaveValue('bank.example\nmail.example');
  });
});
