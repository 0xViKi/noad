import type { BrowserContext, Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Popup → Messages, and blocked pages in private windows on Chromium: the
 * browser does not open NoAd's blocked page there, so NoAd goes back (or
 * closes the new tab) and shows a notice; with no page before, the popup
 * opens by itself.
 */
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]!;
    res.writeHead(200, { 'content-type': 'text/html' }).end(
      host === 'start.test'
        ? `<!doctype html><title>start</title><h1>start</h1>
           <a id="same" href="http://denied.test:${port}/a">same tab</a>
           <a id="new" target="_blank" href="http://denied.test:${port}/b">new tab</a>`
        : `<!doctype html><title>${host}</title><p>landed`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Allows NoAd in private windows, as a user would. */
async function allowPrivate(context: BrowserContext, extensionId: string): Promise<void> {
  const settings = await context.newPage();
  await settings.goto(`chrome://extensions/?id=${extensionId}`);
  await settings.locator('#devMode').click();
  // Allowing it restarts the extension.
  const worker = context.waitForEvent('serviceworker', { timeout: 20_000 }).catch(() => undefined);
  await settings.locator('#allow-incognito').click();
  await worker;
  await settings.waitForTimeout(1000);
}

interface Tab {
  id: number;
  url?: string;
  active: boolean;
}
const tabsOf = (ui: Page, windowId: number) =>
  ui.evaluate((id) => chrome.tabs.query({ windowId: id }), windowId) as Promise<Tab[]>;
const privateWindow = (ui: Page, url?: string) =>
  ui.evaluate(async (u) => {
    const w = await chrome.windows.create({ incognito: true, focused: true, ...(u ? { url: u } : {}) });
    return w!.id!;
  }, url);
/** The number of NoAd's notices, and the title, of a tab's page (null: the browser's error page). */
const pageOf = (ui: Page, tabId: number) =>
  ui.evaluate(async (id) => {
    const [r] = await chrome.scripting
      .executeScript({
        target: { tabId: id },
        func: () => ({
          notices: document.querySelectorAll('noad-notice').length,
          title: document.title,
          url: location.href,
        }),
      })
      .catch(() => []);
    return r?.result ?? null;
  }, tabId);
/** The action popup, as another NoAd page sees it. */
const popupText = (ui: Page) =>
  ui.evaluate(
    () => chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector('main')?.innerText ?? null,
  );
const clickInPopup = (ui: Page, testId: string) =>
  ui.evaluate(
    (id) =>
      chrome.extension
        .getViews({ type: 'popup' })[0]!
        .document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
        .click(),
    testId,
  );
const badge = (ui: Page, tabId: number) =>
  ui.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);

test.describe('blocked pages in a private window', () => {
  test.use({ allSites: true });

  test('goes back, closes the new tab, or opens the popup by itself', async ({
    context,
    extensionId,
    openExtensionPage,
  }) => {
    test.setTimeout(120_000);
    await allowPrivate(context, extensionId);
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    await rpc(ui, 'sites.set', { host: 'denied.test', patch: { deny: true } });
    const start = `http://start.test:${port}/`;
    const win = await privateWindow(ui, start);
    await expect.poll(async () => (await tabsOf(ui, win))[0]?.url).toBe(start);
    const tab = (await tabsOf(ui, win))[0]!.id;
    const notices = async () => (await pageOf(ui, tab))?.notices;
    const click = (id: string) =>
      ui.evaluate(
        ([t, i]) =>
          chrome.scripting.executeScript({
            target: { tabId: t },
            func: (x) => document.getElementById(x)!.click(),
            args: [i],
          }),
        [tab, id] as [number, string],
      );

    // A link in the same tab: back on the page, with the notice.
    await click('same');
    await expect.poll(notices, { timeout: 15_000 }).toBe(1);
    expect((await tabsOf(ui, win)).map((t) => t.url)).toEqual([start]);
    // It closes by itself after 5 s.
    await expect.poll(notices, { timeout: 9000 }).toBe(0);

    // A link in a new tab: that tab closes, the notice is on the page with the link.
    await click('new');
    await expect.poll(notices, { timeout: 15_000 }).toBe(1);
    expect(await tabsOf(ui, win)).toMatchObject([{ id: tab, url: start, active: true }]);

    // Private sites are not in the activity log, nor in a normal window's messages.
    expect(JSON.stringify(await rpc(ui, 'activity.read'))).not.toContain('denied.test');
    expect(await rpc(ui, 'messages.list', { private: false })).toEqual([]);
    expect(await rpc(ui, 'messages.list', { private: true })).toHaveLength(2);

    // A typed address in a new tab: the popup opens on the message, and the tab closes after 5 s.
    const typed = () =>
      ui.evaluate(
        async ([w, u]) => (await chrome.tabs.create({ windowId: w as number, url: u as string })).id!,
        [win, `http://denied.test:${port}/typed`],
      );
    const second = await typed();
    await expect.poll(() => popupText(ui), { timeout: 10_000 }).toContain('Closing this tab in');
    expect(await popupText(ui)).toContain(`http://denied.test:${port}/typed`);
    expect(await popupText(ui)).toContain('Your site settings');
    expect(await badge(ui, second)).toBe('!');
    await expect.poll(async () => (await tabsOf(ui, win)).map((t) => t.id), { timeout: 9000 }).toEqual([tab]);
    await expect.poll(() => popupText(ui)).toBeNull();

    // A click in the rail stops the countdown: the tab stays, with "!".
    const third = await typed();
    await expect.poll(() => popupText(ui), { timeout: 10_000 }).toContain('Closing this tab in');
    await clickInPopup(ui, 'popup-bell');
    await expect.poll(() => popupText(ui)).not.toContain('Closing this tab in');
    await ui.waitForTimeout(5500);
    expect((await tabsOf(ui, win)).map((t) => t.id)).toEqual([tab, third]);
    expect(await badge(ui, third)).toBe('!');

    // Proceed once: the page loads in that tab, and the "!" goes.
    await clickInPopup(ui, 'popup-bell');
    await ui.evaluate(() =>
      chrome.extension
        .getViews({ type: 'popup' })[0]!
        .document.querySelector<HTMLElement>('[data-testid="message"] button')!
        .click(),
    );
    await expect.poll(() => popupText(ui)).toContain('Proceed once');
    await clickInPopup(ui, 'message-proceed');
    await expect
      .poll(async () => (await tabsOf(ui, win)).find((t) => t.id === third)?.url)
      .toBe(`http://denied.test:${port}/typed`);
    await expect.poll(async () => (await pageOf(ui, third))?.title).toBe('denied.test');
    expect(await badge(ui, third)).not.toBe('!');

    // The window closes: nothing about its sites is left.
    await ui.evaluate((id) => chrome.windows.remove(id), win);
    await expect.poll(() => rpc(ui, 'messages.list', { private: true })).toEqual([]);
    expect(
      await ui.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null))),
    ).not.toContain('denied.test');
  });
});

test.describe('Messages in the popup', () => {
  test.use({ allSites: true });

  test('the bell and the fifth tab, the reason and the buttons, Clear all', async ({
    context,
    extensionId,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    await rpc(ui, 'sites.set', { host: 'denied.test', patch: { deny: true } });
    const site = await context.newPage();
    await expect
      .poll(
        async () => {
          await site.goto(`http://denied.test:${port}/`).catch(() => undefined);
          await site.waitForURL(/blocked\.html/, { timeout: 2000 }).catch(() => undefined);
          return site.url();
        },
        { timeout: 15_000 },
      )
      .toContain('/blocked.html');
    await site.getByTestId('blocked-stay').click();

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const bell = popup.getByTestId('popup-bell');
    // NoAd's own page shows the block in a normal window: the popup opens on its usual view.
    await expect(bell).toHaveAccessibleName(/^Msg\.\s?, 1 new$/);
    await expect(popup.getByTestId('popup-messages')).toHaveCount(0);
    await bell.click();
    const card = popup.getByTestId('message');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Page blocked');
    await card.getByRole('button').first().click();
    await expect(popup.getByTestId('message-more')).toContainText('Your site settings');
    await expect(popup.getByTestId('message-close')).toHaveCount(0);
    await expect(bell).toHaveAccessibleName('Msg.');
    // The bell again: back to the Simple view.
    await bell.click();
    await expect(popup.getByTestId('popup-messages')).toHaveCount(0);

    // Advanced: the fifth tab; it is not remembered as the last view.
    await popup.getByTestId('view-toggle').click();
    await popup.getByTestId('popup-tab-security').click();
    await popup.keyboard.press('ArrowDown');
    await expect(popup.getByTestId('popup-tab-messages')).toBeFocused();
    await expect(popup.getByTestId('popup-tab-messages')).toHaveAttribute('aria-selected', 'true');
    await popup.getByTestId('messages-clear').click();
    await expect(popup.getByTestId('messages-none')).toBeVisible();
    await popup.reload();
    await expect(popup.getByTestId('popup-messages')).toHaveCount(0);
    await rpc(ui, 'config.update', { ui: { popupView: 'simple' } });
  });

  test('Settings → Messages: off removes the bell and the kept messages', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#settings');
    await waitReady(ui);
    await rpc(ui, 'sites.set', { host: 'denied.test', patch: { deny: true } });
    const site = await context.newPage();
    const block = () =>
      expect
        .poll(
          async () => {
            await site.goto(`http://denied.test:${port}/`).catch(() => undefined);
            await site.waitForURL(/blocked\.html/, { timeout: 2000 }).catch(() => undefined);
            return site.url();
          },
          { timeout: 15_000 },
        )
        .toContain('/blocked.html');
    const kept = async () => ((await rpc(ui, 'messages.list', { private: false })) as unknown[]).length;
    await block();
    await expect.poll(kept).toBe(1);
    const box = ui.getByTestId('message-settings');
    const messages = box.getByRole('switch', { name: 'Messages in the popup' });
    const auto = box.getByRole('switch', { name: 'Open the popup by itself' });
    await expect(auto).toBeEnabled();
    await messages.click();
    await expect(messages).not.toBeChecked();
    await expect(auto).toBeDisabled();
    await expect.poll(kept).toBe(0);
    await site.goto('about:blank');
    await block();
    await expect(site.getByTestId('blocked-stay')).toBeVisible();
    expect(await kept()).toBe(0);

    const popup = await openExtensionPage('popup.html');
    await expect(popup.getByTestId('open-settings')).toBeVisible();
    await expect(popup.getByTestId('popup-bell')).toHaveCount(0);
    await popup.getByTestId('view-toggle').click();
    await expect(popup.getByTestId('popup-tab-security')).toBeVisible();
    await expect(popup.getByTestId('popup-tab-messages')).toHaveCount(0);
    await messages.click();
    await expect(auto).toBeEnabled();
    await popup.reload();
    await expect(popup.getByTestId('popup-tab-messages')).toBeVisible();
    await rpc(ui, 'config.update', { ui: { popupView: 'simple' } });
  });
});
