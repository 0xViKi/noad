import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { waitReady } from './helpers.ts';

/**
 * Skip tracking redirects ($urlskip) on Chromium Standard: DNR sends the
 * wrapper link to NoAd's skip page, which goes straight to the target. The
 * wrapper's own address is never requested.
 */
let server: Server;
let port = 0;
const hits: string[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(`${req.headers.host}${req.url}`);
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>landed</title><p>landed');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  // uBO Privacy (on from Medium): `||gate.sc^*url=http$doc,urlskip=?url`. The test
  // server has a port, so the rule must have `^` after the host.
  test('a tracking redirect link goes straight to its target', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#logger');
    await waitReady(ui);
    const target = `http://news.test:${port}/story?id=7`;
    const wrapper = `http://gate.sc:${port}/?url=${encodeURIComponent(target)}&token=x`;
    const page = await context.newPage();
    await expect
      .poll(
        async () => {
          hits.length = 0;
          await page.goto(wrapper).catch(() => undefined);
          await page.waitForURL(/news\.test/, { timeout: 3000 }).catch(() => undefined);
          return page.url();
        },
        { timeout: 20_000 },
      )
      .toBe(target);
    await expect(page).toHaveTitle('landed');
    expect(hits.some((h) => h.startsWith('gate.sc'))).toBe(false);
    expect(hits).toContain(`news.test:${port}/story?id=7`);
  });

  // Instagram opens some links from a button: to the pop-up guard that is a click on no link.
  test("a button that opens the site's own tracking redirect gets the clean target in a new tab", async ({
    context,
    openExtensionPage,
  }) => {
    const go = (to: string) => `https://l.instagram.com/?u=${encodeURIComponent(to)}&e=AUBo`;
    const html = (body: string) => ({ contentType: 'text/html', body: `<!doctype html>${body}` });
    const page1 = html(
      `<button id="link" onclick="window.open('${go('https://www.youtube.com/@noad?fbclid=PAZX')}')">link</button>
       <button id="ad" onclick="window.open('https://cheap-deals.test/')">ad</button>`,
    );
    await context.route('https://www.instagram.com/**', (r) => r.fulfill(page1));
    await context.route('https://www.youtube.com/**', (r) => r.fulfill(html('<title>landed</title>')));
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto('https://www.instagram.com/noad/');
    const opened = context.waitForEvent('page');
    await page.click('#link');
    const tab = await opened;
    await expect(tab).toHaveURL('https://www.youtube.com/@noad');
    await expect(tab).toHaveTitle('landed');
    await page.waitForTimeout(1000);
    expect(tab.isClosed()).toBe(false);
    await expect(page.locator('noad-notice')).toHaveCount(0);

    // Any other tab from a button is still a pop-up.
    await page.bringToFront();
    await page.click('#ad');
    await expect(page.locator('noad-notice')).toHaveCount(1);
  });

  test('a wrapper with no target opens the link itself once, not a loop', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const page = await context.newPage();
    // The rule matches (`url=http`), but `?url` is not a web address: no target.
    const wrapper = `http://gate.sc:${port}/?x=url=http&url=nope`;
    const navs: string[] = [];
    page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));
    const asked: string[] = [];
    page.on('request', (r) => r.isNavigationRequest() && asked.push(r.url()));
    await page.goto(wrapper).catch(() => undefined);
    // Chromium tries https first (HTTPS upgrades); the test server speaks only
    // http, so the address the browser goes back to may fail to load here.
    await expect
      .poll(() => asked.filter((u) => u.includes('/?x=url=http&url=nope')).length)
      .toBeGreaterThan(1);
    await page.waitForTimeout(1500);
    expect(navs.filter((u) => u.endsWith('/skip.html')).length).toBe(1);
  });
});

test('without site access the link loads as before', async ({ context, openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const page = await context.newPage();
  const wrapper = `http://www.google.com:${port}/url?q=${encodeURIComponent('http://news.test/')}`;
  await page.goto(wrapper);
  await expect(page).toHaveTitle('landed');
  expect(page.url()).toBe(wrapper);
});
