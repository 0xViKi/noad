import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 6 on Chromium Standard: the site security report (popup card and
 * Dashboard → Security), the address check and download checks.
 */
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? '/';
    if (path === '/r') {
      res.writeHead(302, { location: `http://login.paypa1.test:${port}/login` }).end();
    } else if (path === '/login') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        `<!doctype html><title>Log in</title>
         <script src="http://cdn.other.test:${port}/lib.js"></script>
         <form action="http://collector.test:${port}/post" method="post">
           <input name="user"><input type="password" name="pass"><button>Log in</button>
         </form>`,
      );
    } else if (path === '/lib.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.lib = 1;');
    } else if (path === '/files/invoice.pdf.exe') {
      res
        .writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment; filename="invoice.pdf.exe"',
        })
        .end('MZ not a real program');
    } else {
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<!doctype html><title>files</title><a id="dl" href="/files/invoice.pdf.exe">invoice</a>');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

interface Site {
  findings: { code: string; confidence: string }[];
  page: { passwordForms: number; thirdPartySites: string[] } | null;
  redirects: { chain: string[]; hops: number } | null;
  score: { score: number; items: { id: string }[] };
}

const tabIdOf = (ui: Page, url: string) =>
  ui.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id ?? -1, url);

test.describe('with site access and the webRequest permission', () => {
  test.use({ allSites: true, grant: ['webRequest'] });

  test('reports a lookalike login page in the popup and the dashboard', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://go.test:${port}/r`);
    await expect(page).toHaveTitle('Log in');
    const tabId = await tabIdOf(ui, `http://login.paypa1.test:${port}/*`);
    const site = async () => (await rpc(ui, 'security.site', { tabId })) as Site;
    await expect.poll(async () => (await site()).page?.passwordForms, { timeout: 10_000 }).toBe(1);

    const s = await site();
    const codes = s.findings.map((f) => `${f.code}:${f.confidence}`);
    expect(codes).toContain('homograph-brand:high');
    expect(codes).toContain('password-over-http:high');
    expect(codes).toContain('password-on-lookalike:high');
    expect(codes).toContain('password-cross-origin-action:high');
    expect(s.page?.thirdPartySites).toContain('other.test');
    expect(s.redirects?.chain).toEqual([
      `http://go.test:${port}/r`,
      `http://login.paypa1.test:${port}/login`,
    ]);
    expect(s.score.items.map((i) => i.id)).toContain('third-parties');

    // Popup card for the active tab.
    const popup = await openExtensionPage('popup.html');
    await rpc(popup, 'config.update', { ui: { popupView: 'advanced' } });
    await page.bringToFront();
    await popup.reload();
    await popup.getByTestId('popup-tab-security').click();
    await expect(popup.getByTestId('popup-security')).toBeVisible();
    await expect(
      popup.getByTestId('popup-findings').locator('[data-confidence="high"]').first(),
    ).toBeVisible();
    await expect(popup.getByTestId('privacy-score')).toContainText(String(s.score.score));

    // Dashboard report with the breakdown.
    const report = await openExtensionPage(`dashboard.html?tab=${tabId}#security`);
    await expect(report.getByTestId('site-host')).toHaveText('login.paypa1.test');
    await expect(report.getByTestId('site-findings').locator('[data-code="homograph-brand"]')).toBeVisible();
    await expect(report.getByTestId('score-breakdown').locator('tr[data-item]')).toHaveCount(7);
    await expect(report.getByTestId('redirect-chain').locator('li')).toHaveCount(2);
    await expect(report.getByTestId('third-parties')).toContainText('other.test');
    await expect(report.getByTestId('site-permissions')).toContainText('geolocation');
  });
});

test('checks a pasted address for look-alike letters', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#security');
  await ui.getByTestId('check-address-input').fill('https://xn--pypal-4ve.com/signin');
  await ui.getByTestId('check-address').click();
  const result = ui.getByTestId('check-result');
  await expect(result).toContainText('pаypal.com');
  await expect(result.locator('[data-code="homograph-brand"][data-confidence="high"]')).toBeVisible();
  await ui.getByTestId('check-address-input').fill('ftp://files.test/x');
  await ui.getByTestId('check-address').click();
  await expect(ui.getByRole('alert')).toContainText('http or https');
});

test('asks for the downloads permission', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#security');
  await expect(ui.getByTestId('downloads-permission')).toBeVisible();
});

test.describe('with the downloads permission', () => {
  test.use({ grant: ['downloads'] });

  test('checks a download with a double extension', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#security');
    await expect(ui.getByTestId('downloads')).toContainText('No download since the browser started');
    const page = await context.newPage();
    await page.goto(`http://files.test:${port}/`);
    const download = page.waitForEvent('download');
    await page.click('#dl');
    await download;
    await ui.bringToFront();
    const item = ui.getByTestId('download-item').first();
    await expect(item).toContainText('invoice.pdf.exe', { timeout: 10_000 });
    await expect(
      item.locator('[data-code="download-double-extension"][data-confidence="high"]'),
    ).toBeVisible();
    await expect(item.locator('[data-code="download-over-http"]')).toBeVisible();
  });
});
