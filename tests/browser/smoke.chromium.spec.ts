import { expect, pageErrors, test } from './fixtures.ts';

test.describe('Chromium build: foundation smoke test', () => {
  test('background starts and opens onboarding on first install', async ({ context, extensionId }) => {
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    const onboarding =
      context.pages().find((p) => p.url().endsWith('/onboarding.html')) ??
      (await context.waitForEvent('page', { predicate: (p) => p.url().endsWith('/onboarding.html') }));
    await expect(onboarding.getByRole('heading', { name: /setup & capabilities/i })).toBeVisible();
  });

  test('popup shows honest status and live capability data', async ({ openExtensionPage }) => {
    const popup = await openExtensionPage('popup.html');
    await expect(popup.getByTestId('protection-status')).toContainText('Filtering is not active yet');
    await expect(popup.getByTestId('site-access')).toContainText('Not granted');
    await expect(popup.getByTestId('capability-summary')).toBeVisible();
    expect(pageErrors(popup)).toEqual([]);
  });

  test('capability report reflects the real browser', async ({ openExtensionPage }) => {
    const page = await openExtensionPage('onboarding.html');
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
    const page = await openExtensionPage('onboarding.html');
    await page.getByRole('radio', { name: 'dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('radio', { name: 'light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('radio', { name: 'light' })).toHaveAttribute('aria-checked', 'true');
  });

  test('finishing onboarding persists', async ({ openExtensionPage }) => {
    const page = await openExtensionPage('onboarding.html');
    await page.getByTestId('finish').click();
    await expect(page.getByTestId('finish')).toHaveText(/setup complete/i);
    await page.reload();
    await expect(page.getByTestId('finish')).toBeDisabled();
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
