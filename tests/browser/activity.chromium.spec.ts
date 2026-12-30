import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Activity log, notifications, the command palette and keyboard commands
 * (Phase 8) on Chromium Standard. List downloads go to Playwright's router.
 */
const EASYLIST_URL = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt';

test.describe('Activity and the command palette', () => {
  test('changes are logged; filter and clear the activity', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#activity');
    await waitReady(ui);
    await expect(ui.getByTestId('activity-empty')).toBeVisible();
    await rpc(ui, 'protection.update', { mode: 'strong' });
    await rpc(ui, 'protection.pauseSite', { hostname: 'news.example', paused: true, minutes: 15 });
    await ui.reload();
    const list = ui.getByTestId('activity-list');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list.locator('li').first()).toContainText('Paused on news.example');
    await expect(list.locator('li').first()).toContainText('For 15 minutes.');
    await expect(list).toContainText('Protection mode set to strong');
    await ui.getByLabel('Show', { exact: true }).selectOption('list-update');
    await expect(ui.getByTestId('activity-empty')).toBeVisible();
    await ui.getByLabel('Show', { exact: true }).selectOption('all');
    await ui.getByRole('button', { name: 'Clear activity' }).click();
    await ui.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(ui.getByTestId('activity-empty')).toBeVisible();
    expect(await rpc(ui, 'activity.read')).toEqual([]);
    expect(pageErrors(ui)).toEqual([]);
  });

  test('Ctrl+K searches lists, rules and sites, and runs actions', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    await rpc(ui, 'myFilters.addRule', { filter: '||palette-rule.example^' });
    await rpc(ui, 'protection.pauseSite', { hostname: 'paused-site.example', paused: true });

    await ui.keyboard.press('Control+k');
    const dialog = ui.getByRole('dialog', { name: 'Command palette' });
    await expect(dialog).toBeVisible();
    const input = dialog.getByRole('combobox');
    await input.fill('easylist');
    await expect(dialog.getByRole('option').first()).toContainText('EasyList');
    await input.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(ui).toHaveURL(/#lists$/);

    await ui.getByRole('button', { name: 'Search' }).click();
    await input.fill('palette-rule');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toContainText('Rule');
    await input.press('Escape');
    await expect(dialog).toBeHidden();

    await ui.keyboard.press('Control+k');
    await input.fill('paused-site');
    await expect(dialog.getByRole('option').first()).toContainText('Paused');
    await input.fill('mode strong');
    await expect(dialog.getByRole('option', { selected: true })).toContainText('Set protection mode: Strong');
    await input.press('Enter');
    await expect(dialog.getByRole('status')).toHaveText('Done: Set protection mode: Strong');
    type State = { settings: { mode: string } };
    expect(((await rpc(ui, 'protection.get')) as State).settings.mode).toBe('strong');
    // Arrow keys move the selection.
    await input.fill('');
    await input.press('ArrowDown');
    await expect(dialog.getByRole('option', { selected: true })).toHaveCount(1);
    expect(pageErrors(ui)).toEqual([]);
  });

  test('keyboard commands are declared, at most four with keys', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html');
    const commands = await ui.evaluate(() => chrome.commands.getAll());
    const byName = Object.fromEntries(commands.map((c) => [c.name, c.shortcut ?? '']));
    expect(byName).toMatchObject({
      'toggle-reader': 'Alt+Shift+M',
      'open-dashboard': 'Alt+Shift+D',
      'pause-site': 'Alt+Shift+O',
      'start-picker': 'Alt+Shift+E',
      'open-logger': '',
      'toggle-protection': '',
    });
  });
});

test.describe('Notifications', () => {
  test('Settings asks for the permission when it is missing', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#settings');
    await expect(ui.getByTestId('notification-settings')).toContainText(
      'The browser does not let NoAd show notifications yet.',
    );
    await expect(ui.getByRole('button', { name: 'Allow notifications' })).toBeVisible();
  });

  test.describe('with the permission', () => {
    test.use({ grant: ['notifications'] });

    test('a failed list update is logged and notified once; the preference turns it off', async ({
      context,
      openExtensionPage,
    }) => {
      await context.route(EASYLIST_URL, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><p>not a list' }),
      );
      const ui = await openExtensionPage('dashboard.html#settings');
      await waitReady(ui);
      await expect(ui.getByTestId('notification-settings')).toContainText('Allowed.');
      await rpc(ui, 'lists.update', { ids: ['easylist'] });
      await expect
        .poll(async () => ((await rpc(ui, 'activity.read')) as { title: string }[]).map((e) => e.title))
        .toEqual(['List update failed: EasyList']);
      const ids = () => ui.evaluate(async () => Object.keys(await chrome.notifications.getAll()).sort());
      await expect.poll(ids).toHaveLength(1);
      expect((await ids())[0]).toMatch(/^noad-activity-\d+$/);

      // Quiet period: a second failure is logged, not notified.
      await rpc(ui, 'lists.update', { ids: ['easylist'] });
      await expect.poll(async () => ((await rpc(ui, 'activity.read')) as unknown[]).length).toBe(2);
      expect(await ids()).toHaveLength(1);

      await ui.getByRole('switch', { name: 'Notify about list problems' }).click();
      await expect
        .poll(
          async () =>
            ((await rpc(ui, 'config.get')) as { config: { notifications: unknown } }).config.notifications,
        )
        .toEqual({ security: true, listFailures: false, popups: true, messages: true, openPopup: true });
      expect(pageErrors(ui)).toEqual([]);
    });
  });
});
