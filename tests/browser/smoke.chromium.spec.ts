import { expect, pageErrors, test } from './fixtures.ts';

test.describe('Chromium build: foundation smoke test', () => {
  test('background starts and opens onboarding on first install', async ({ context, extensionId }) => {
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    const onboarding =
      context.pages().find((p) => p.url().endsWith('/onboarding.html')) ??
      (await context.waitForEvent('page', { predicate: (p) => p.url().endsWith('/onboarding.html') }));
    await expect(onboarding.getByRole('heading', { name: 'Choose your protection' })).toBeVisible();
  });

  test('popup controls protection', async ({ openExtensionPage }) => {
    const popup = await openExtensionPage('popup.html');
    // New installs open in Simple; the mode is in Advanced → Site.
    await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'simple');
    await popup.getByTestId('view-toggle').click();
    await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'advanced');
    await expect(popup.getByTestId('protection-status')).toHaveText('Protected');
    // Opened as a tab, the popup's "active tab" is itself: an extension page NoAd does not filter.
    await expect(popup.getByText('NoAd does not filter this page.')).toBeVisible();
    await expect(popup.getByRole('radio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true');
    await popup.getByRole('radio', { name: 'Strong' }).click();
    await expect(popup.getByRole('radio', { name: 'Strong' })).toHaveAttribute('aria-checked', 'true');
    // The global switch lives in the dashboard; the popup offers Turn on while NoAd is off.
    await expect(popup.getByRole('switch', { name: /everywhere|all sites/ })).toHaveCount(0);
    const dash = await openExtensionPage('dashboard.html');
    await dash.getByRole('switch', { name: 'NoAd on all sites' }).click();
    await expect(dash.getByTestId('dashboard-status')).toContainText('Off everywhere');
    await popup.reload();
    await expect(popup.getByTestId('protection-status')).toHaveText('Off everywhere');
    await popup.getByTestId('turn-on').click();
    await expect(popup.getByTestId('protection-status')).toHaveText('Protected');
    await dash.reload();
    await expect(dash.getByRole('switch', { name: 'NoAd on all sites' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await popup.reload();
    await expect(popup.getByRole('radio', { name: 'Strong' })).toHaveAttribute('aria-checked', 'true');
    await expect(popup.getByTestId('page-blocked')).toHaveText('0');
    expect(pageErrors(popup)).toEqual([]);
  });

  test('dashboard overview renders from live data', async ({ openExtensionPage }) => {
    const dash = await openExtensionPage('dashboard.html');
    await expect(dash.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(dash.getByTestId('dashboard-status')).toContainText('Active');
    await expect(dash.getByTestId('dash-total')).toHaveText('0');
    await dash.getByRole('button', { name: 'Show table' }).click();
    await expect(dash.getByRole('table')).toBeVisible();
    expect(pageErrors(dash)).toEqual([]);
  });

  test('capability report reflects the real browser', async ({ openExtensionPage }) => {
    const page = await openExtensionPage('onboarding.html#step-5');
    await page.getByTestId('capability-toggle').click();
    const list = page.getByTestId('capability-list');
    await expect(list.locator('[data-capability="dnr"]')).toHaveAttribute('data-level', 'full');
    await expect(list.locator('[data-capability="webRequest.blocking"]')).toHaveAttribute(
      'data-level',
      'unsupported',
    );
    await expect(list.locator('[data-capability="dns.resolve"]')).toHaveAttribute(
      'data-level',
      'unsupported',
    );
    await expect(list.locator('[data-capability="hostAccess"]')).toHaveAttribute(
      'data-level',
      'needs-permission',
    );
    // DNR limits are read from the browser, not hard-coded.
    const limits = page.getByTestId('dnr-limits');
    await expect(limits).toContainText('Dynamic rules');
    await expect(limits.locator('tr', { hasText: /^Regex rules/ })).toContainText(/\d/);
    expect(pageErrors(page)).toEqual([]);
  });

  test('theme preference persists through the background', async ({ openExtensionPage }) => {
    const page = await openExtensionPage('onboarding.html#step-3');
    const theme = page.getByRole('radiogroup', { name: 'Theme', exact: true });
    await theme.getByRole('radio', { name: 'dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await theme.getByRole('radio', { name: 'light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(theme.getByRole('radio', { name: 'light' })).toHaveAttribute('aria-checked', 'true');
  });

  test('finishing onboarding persists', async ({ openExtensionPage }) => {
    const page = await openExtensionPage('onboarding.html#step-5');
    await page.getByTestId('finish').click();
    await expect(page).toHaveURL(/dashboard\.html#overview$/);
    // Opened again, there is no "Skip": it would replace the user's settings.
    await page.goto(page.url().replace(/dashboard.*$/, 'onboarding.html'));
    await expect(page.getByTestId('setup-step-1').locator('h1')).toBeVisible();
    await expect(page.getByTestId('setup-skip')).toHaveCount(0);
  });

  test('a web page cannot talk to the extension', async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.goto('data:text/html,<p>web page</p>');
    const reachable = await page.evaluate((id) => {
      const rt = (globalThis as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome?.runtime;
      if (typeof rt?.sendMessage !== 'function') return false;
      try {
        (rt.sendMessage as (id: string, m: unknown) => void)(id, { noad: 1, method: 'system.ping' });
        return true;
      } catch {
        return false;
      }
    }, extensionId);
    // No externally_connectable is declared, so web pages have no channel to the extension.
    expect(reachable).toBe(false);
  });
});
