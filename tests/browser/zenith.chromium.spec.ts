import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, pageErrors, test } from './fixtures.ts';
import { clickTool, rpc, toolPart, waitReady } from './helpers.ts';

/** 4.0.0 ZENITH: the first setup, the tours, the pop-up notice styles, and the ways out of the page tools. */

interface Config {
  onboarding: { completedAt: number | null };
  tours: { popup: boolean; dashboard: boolean; advanced: boolean };
  protection: { mode: string };
  privacy: Record<string, unknown>;
  lists: { disabled: string[] };
  ui: Record<string, unknown>;
}
const config = async (page: Page) => ((await rpc(page, 'config.get')) as { config: Config }).config;

test.describe('First setup', () => {
  test('Recommended is the default; Maximum and single lines are saved at once; Skip goes back', async ({
    openExtensionPage,
  }) => {
    const page = await openExtensionPage('onboarding.html');
    const preset = page.getByRole('radiogroup', { name: 'Protection', exact: true });
    await expect(preset.getByRole('radio', { name: /^Recommended/ })).toHaveAttribute('aria-checked', 'true');

    await preset.getByRole('radio', { name: /^Maximum/ }).click();
    await expect(preset.getByRole('radio', { name: /^Maximum/ })).toHaveAttribute('aria-checked', 'true');
    let c = await config(page);
    expect(c.protection.mode).toBe('strong');
    expect(c.lists.disabled).not.toContain('hagezi-pro');
    expect(c.privacy).toMatchObject({
      fingerprintGuard: true,
      fingerprintStrong: true,
      httpsUpgrade: true,
      blockNotificationPrompts: true,
    });

    // A line of its own: the choice is now the user's.
    await page.getByRole('switch', { name: 'HTTPS upgrade' }).click();
    await expect(preset.getByRole('radio', { name: /^My choice/ })).toHaveAttribute('aria-checked', 'true');
    expect((await config(page)).privacy['httpsUpgrade']).toBe(false);

    await page.getByTestId('setup-skip').click();
    await expect(page.getByTestId('setup-step-5')).toContainText('NoAd is ready');
    await expect(page.getByTestId('setup-summary')).toContainText('Medium level');
    c = await config(page);
    expect(c.protection.mode).toBe('medium');
    expect(c.lists.disabled).toContain('hagezi-pro');
    expect(c.privacy['fingerprintGuard']).toBe(false);
    // Skipping chooses the settings; it cannot give the browser's permissions.
    await expect(page.getByTestId('setup-summary').getByRole('button', { name: /All sites/ })).toBeVisible();
    expect(pageErrors(page)).toEqual([]);
  });

  test('the steps in order: permissions, look, popup, Finish, then the dashboard tour once', async ({
    openExtensionPage,
  }) => {
    const page = await openExtensionPage('onboarding.html');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-permissions-count')).toHaveText(/^0 of [45] ready$/);
    for (const id of ['grant-all', 'setup-allow-browser', 'setup-allow-downloads', 'setup-allow-logger'])
      await expect(page.getByTestId(id)).toBeVisible();

    await page.getByTestId('setup-next').click();
    await page.getByRole('radio', { name: 'Violet' }).click();
    await expect.poll(async () => (await config(page)).ui['accent']).toBe('violet');
    await page.getByTestId('setup-next').click();
    await page.getByTestId('appearance-notice').getByRole('radio', { name: /^Slim/ }).click();
    await expect.poll(async () => (await config(page)).ui['notice']).toBe('slim');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-summary')).toContainText('Slim pop-up notice');
    await page.getByTestId('finish').click();

    await expect(page).toHaveURL(/dashboard\.html#overview$/);
    const tour = page.getByTestId('tour');
    await expect(tour).toHaveAttribute('data-step', '1');
    for (const title of ['Overview', 'Statistics and Sites', 'Protection', 'Customize']) {
      await expect(page.getByTestId('tour-title')).toHaveText(title);
      await page.getByTestId('tour-next').click();
    }
    await expect(tour).toHaveCount(0);
    await expect.poll(async () => (await config(page)).tours.dashboard).toBe(true);
    await page.reload();
    await expect(page.getByTestId('dash-total')).toBeVisible();
    await expect(tour).toHaveCount(0);

    // Advanced has its own two steps, the first time.
    await rpc(page, 'config.update', { ui: { mode: 'advanced' } });
    await page.reload();
    await expect(page.getByTestId('tour-title')).toHaveText('Logger and Rules');
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
    await expect.poll(async () => (await config(page)).tours.advanced).toBe(true);

    // Settings starts it again.
    await page.goto(page.url().replace(/#.*$/, '#settings'));
    await page.getByTestId('tour-again').click();
    await expect(page.getByTestId('tour-title')).toHaveText('Overview');
    await page.getByTestId('tour-skip').click();
    expect(pageErrors(page)).toEqual([]);
  });
});

test('popup tour: six steps, then the user’s own view; only once', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html');
  await rpc(ui, 'onboarding.complete');
  const popup = await openExtensionPage('popup.html');
  const main = popup.getByTestId('popup-main');
  for (const [title, view] of [
    ['This page', 'simple'],
    ['A site does not work?', 'simple'],
    ['Hide', 'advanced'],
    ['Page', 'advanced'],
    ['Security and privacy', 'advanced'],
    ['Messages', 'advanced'],
  ] as const) {
    await expect(popup.getByTestId('tour-title')).toHaveText(title);
    await expect(main).toHaveAttribute('data-view', view);
    // The card is inside the popup.
    const card = (await popup.locator('.noad-tour-card').boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    await popup.getByTestId('tour-next').click();
  }
  await expect(popup.getByTestId('tour')).toHaveCount(0);
  await expect(main).toHaveAttribute('data-view', 'simple');
  expect((await config(ui)).ui['popupView']).toBe('simple');
  await popup.reload();
  await expect(popup.getByTestId('protection-status')).toBeVisible();
  await expect(popup.getByTestId('tour')).toHaveCount(0);
  expect(pageErrors(popup)).toEqual([]);
});

test('Appearance: the pop-up notice has two styles with pictures, and "Show it" plays the chosen one', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#appearance');
  await ui.getByTestId('appearance-toggle-popup').click();
  const cards = ui.getByTestId('appearance-notice');
  await expect(cards.getByRole('radio', { name: /^Card/ })).toHaveAttribute('aria-checked', 'true');
  await ui.getByTestId('notice-show').click();
  await expect.poll(async () => (await toolPart(ui, 'noad-notice', 'title'))?.text).toBe('Pop-up blocked');
  // Its buttons only close it: nothing is allowed or turned off.
  await clickTool(ui, 'noad-notice', 'mute');
  await expect(ui.locator('noad-notice')).toHaveCount(0);
  await cards.getByRole('radio', { name: /^Slim/ }).click();
  await expect.poll(async () => (await config(ui)).ui['notice']).toBe('slim');
  await ui.getByTestId('notice-show').click();
  await expect(ui.locator('noad-notice')).toHaveCount(1);
  // It closes by itself.
  await expect(ui.locator('noad-notice')).toHaveCount(0, { timeout: 9000 });
  expect(pageErrors(ui)).toEqual([]);
});

test.describe('page tools', () => {
  test.use({ allSites: true });
  let server: Server;
  let port = 0;
  test.beforeAll(async () => {
    server = createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(
        req.url === '/frame'
          ? '<input id="i">'
          : `<h1>Page</h1><div id="promo" style="width:300px;height:60px">Promo</div><iframe src="http://other.test:${port}/frame"></iframe>`,
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

  test('Esc closes Snooze and Banish, also when an embedded frame had the keyboard', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://news.test:${port}/`;
    await page.goto(url);
    const tabId = await ui.evaluate(
      async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!,
      url,
    );
    for (const [method, tag] of [
      ['zapper.start', 'noad-zapper'],
      ['picker.start', 'noad-picker'],
    ] as const) {
      await page.bringToFront();
      await page.frameLocator('iframe').locator('#i').click();
      await rpc(ui, method, { tabId });
      await expect(page.locator(tag)).toHaveCount(1);
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await expect(page.locator(tag)).toHaveCount(0);
    }
  });

  test('a right-click closes Snooze and Banish: nothing is hidden, and the page does not see it', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://news.test:${port}/`;
    await page.goto(url);
    await page.evaluate(() => {
      const w = window as unknown as { menus: number };
      w.menus = 0;
      document.addEventListener('contextmenu', () => w.menus++);
    });
    const shown = () => page.evaluate(() => document.body.innerText);
    const before = await shown();
    const tabId = await ui.evaluate(
      async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!,
      url,
    );
    await page.bringToFront();
    for (const [method, tag] of [
      ['zapper.start', 'noad-zapper'],
      ['picker.start', 'noad-picker'],
    ] as const) {
      await rpc(ui, method, { tabId });
      await expect(page.locator(tag)).toHaveCount(1);
      await page.mouse.move(60, 40);
      await page.mouse.click(60, 40, { button: 'right' });
      await expect(page.locator(tag)).toHaveCount(0);
    }
    expect(await shown()).toBe(before);
    const menus = () => page.evaluate(() => (window as unknown as { menus: number }).menus);
    expect(await menus()).toBe(0);
    // After the tool, the page has its right-click back.
    await page.mouse.click(60, 40, { button: 'right' });
    expect(await menus()).toBe(1);
  });
});
