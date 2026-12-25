import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * Session recorders (P8): the popup warns when a page loads one (Hotjar here),
 * "Block session recorders" turns NoAd's list on, and it then blocks them in
 * every mode (Light here, where EasyPrivacy is off).
 */
test.use({ allSites: true });

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.endsWith('.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.loaded = true;');
      return;
    }
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        `<!doctype html><title>shop</title><p>shop</p><script src="http://static.hotjar.com:${port}/c/hotjar-1.js"></script>`,
      );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test('warns about a session recorder, blocks them on request', async ({ context, openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#privacy');
  await waitReady(ui);
  await rpc(ui, 'protection.update', { mode: 'light' });
  const page = await context.newPage();
  const url = `http://shop.test:${port}/`;
  await page.goto(url);
  const tabId = await ui.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id ?? -1, `${url}*`);
  await expect
    .poll(async () => ((await rpc(ui, 'page.info', { tabId })) as { recorders: string[] }).recorders, {
      timeout: 10_000,
    })
    .toEqual(['hotjar']);

  await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
  const popup = await openExtensionPage('popup.html');
  await page.bringToFront();
  await popup.reload();
  const note = popup.getByTestId('popup-recorders');
  await expect(note).toContainText('This site records your visit with Hotjar');
  await note.getByRole('button', { name: 'Block session recorders' }).click();
  await expect(note).toContainText('NoAd blocks it');
  const view = (await rpc(ui, 'privacy.get')) as { guards: { sessionRecorders: string } };
  expect(view.guards.sessionRecorders).toBe('block');

  // Light mode, list on: the recorder no longer loads; first-party on the vendor's own site does.
  await page.goto(`http://shop.test:${port}/plain`);
  await expect
    .poll(() => loadScript(page, `http://static.hotjar.com:${port}/c/hotjar-2.js`), { timeout: 10_000 })
    .toBe('blocked');
  await page.goto(`http://www.hotjar.com:${port}/`);
  expect(await loadScript(page, `http://static.hotjar.com:${port}/c/own.js`)).toBe('loaded');

  // The Privacy page shows the setting, and "Warn" turns the list off again.
  await ui.reload();
  const select = ui.getByRole('combobox', { name: 'Session recorders' });
  await expect(select).toHaveValue('block');
  await select.selectOption('warn');
  await expect(select).toHaveValue('warn');
  await page.goto(`http://shop.test:${port}/plain`);
  await expect
    .poll(() => loadScript(page, `http://static.hotjar.com:${port}/c/hotjar-3.js`), { timeout: 10_000 })
    .toBe('loaded');
});
