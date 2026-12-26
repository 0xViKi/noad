import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { clickTool, rpc, toolPart, waitReady } from './helpers.ts';

/** Password-field warning (S6): a notice on new and look-alike sites, quiet on known ones. */
test.use({ allSites: true });

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const framed = req.url === '/framed';
    res.writeHead(200, { 'content-type': 'text/html' }).end(
      framed
        ? `<!doctype html><title>shop</title><iframe src="http://pay.gate.test:${port}/" width="300" height="80"></iframe>`
        : `<!doctype html><title>login</title><form><input name="u"><input type="password" name="p"></form>
             <button id="modal" onclick="document.querySelector('dialog').showModal()">sign in</button>
             <dialog><input type="password" id="dp"></dialog>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const notice = (page: Page) => page.locator('noad-notice');
const title = async (page: Page) => (await toolPart(page, 'noad-notice', 'password:title'))?.text;

test('warns before a password on a new or look-alike site, not on a known one', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#privacy');
  await waitReady(ui);
  const page = await context.newPage();

  // New site (http here, so "not encrypted" comes first).
  await page.goto(`http://login.mybank.test:${port}/`);
  await page.locator('input[name=p]').focus();
  await expect.poll(() => title(page)).toBe('Page is not encrypted');
  await page.locator('input[name=p]').fill('secret');
  await page.locator('input[name=u]').focus(); // "change" fires on blur
  await expect
    .poll(async () => ((await rpc(ui, 'privacy.get')) as { passwordSites: number }).passwordSites)
    .toBe(1);

  // A look-alike of the site just used.
  await page.goto(`http://login.mybamk.test:${port}/`);
  await page.locator('input[name=p]').focus();
  await expect.poll(() => title(page)).toBe('Is this the real site?');
  expect((await toolPart(page, 'noad-notice', 'password:url'))?.text).toBe('mybamk.test');

  // Leave this page goes back; nothing is remembered.
  await clickTool(page, 'noad-notice', 'password:leave');
  await expect(page).toHaveURL(/login\.mybank\.test/);

  // Turned off: no notice.
  await rpc(ui, 'privacy.update', { passwordWarning: false });
  await page.goto(`http://other.test:${port}/`);
  await page.locator('input[name=p]').focus();
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);

  // The list can be cleared from the Privacy page.
  await ui.reload();
  await ui.getByTestId('password-sites-clear').click();
  await expect
    .poll(async () => ((await rpc(ui, 'privacy.get')) as { passwordSites: number }).passwordSites)
    .toBe(0);
});

test('the warning works over a modal dialog, for a frame, and in a stack', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#privacy');
  await waitReady(ui);
  const page = await context.newPage();

  // A field in a frame: the main page shows the notice and names the frame's site.
  await page.goto(`http://shop.test:${port}/framed`);
  await page.frameLocator('iframe').locator('input[name=p]').focus();
  await expect
    .poll(async () => (await toolPart(page, 'noad-notice', 'password:url'))?.text)
    .toBe('http://gate.test');

  // The sign-in dialog makes the page inert; the notice's button still works.
  await page.goto(`http://paypa1.test:${port}/`);
  await page.click('#modal');
  await page.locator('#dp').focus();
  await expect.poll(() => title(page)).toBe('Is this the real site?');

  // A blocked pop-up joins it: two cards, the newest on top, none over the other.
  const send = (message: object) =>
    ui.evaluate(async (m) => {
      const c = (
        globalThis as unknown as {
          chrome: {
            tabs: {
              query(q: object): Promise<{ id: number; url?: string }[]>;
              sendMessage(i: number, m: object, o: object): Promise<void>;
            };
          };
        }
      ).chrome;
      const tab = (await c.tabs.query({})).find((t) => t.url?.includes('paypa1.test'))!;
      await c.tabs.sendMessage(tab.id, m, { frameId: 0 });
    }, message);
  const popup = { noad: 'popup-notice', token: 'x', count: 1, url: 'https://ads.example/', why: 'Test.' };
  await send(popup);
  await expect
    .poll(async () => (await toolPart(page, 'noad-notice', 'popup:title'))?.text)
    .toBe('Pop-up blocked');
  const low = (await toolPart(page, 'noad-notice', 'password:title'))!;
  const high = (await toolPart(page, 'noad-notice', 'popup:allow'))!;
  expect(high.y + high.h).toBeLessThan(low.y);

  // Another notice over it does not disturb the countdown: the bar agrees with the seconds.
  await page.waitForTimeout(1500);
  await send({ ...popup, noad: 'password-notice', kind: 'new', site: 'forum.test', imitates: null });
  await page.waitForTimeout(500);
  const bar = (await toolPart(page, 'noad-notice', 'popup:bar'))!;
  const seconds = Number((await toolPart(page, 'noad-notice', 'popup:seconds'))!.text);
  const left = (bar.w / (await toolPart(page, 'noad-notice', 'popup:track'))!.w) * 5;
  expect(seconds).toBeLessThan(5);
  expect(Math.abs(seconds - 0.5 - left)).toBeLessThan(1);

  await clickTool(page, 'noad-notice', 'password:known');
  await expect.poll(() => title(page)).toBe('New site for a password');
  expect((await toolPart(page, 'noad-notice', 'popup:title'))?.text).toBe('Pop-up blocked');
  expect(((await rpc(ui, 'privacy.get')) as { passwordSites: number }).passwordSites).toBe(1);
});
