import { expect, test } from './fixtures.ts';
import { waitReady } from './helpers.ts';

/** Extension audit (S3): lists another extension with its access, and turns it off. */
test.use({
  grant: ['management'],
  extraExtensions: [
    {
      manifest_version: 3,
      name: 'Coupon Helper',
      version: '1.0',
      permissions: ['scripting', 'cookies'],
      host_permissions: ['<all_urls>'],
    },
  ],
});

test('audits the other installed extensions and turns one off', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#security');
  await waitReady(ui);
  const panel = ui.getByTestId('extensions-audit');
  await expect(ui.getByTestId('extensions-allow')).toHaveCount(0);
  const item = panel.getByTestId('extension-item');
  await expect(item).toHaveCount(1); // NoAd itself is left out
  await expect(item).toContainText('Coupon Helper');
  await expect(item).toContainText('Medium risk');
  await expect(item).toContainText('Can read and change all sites you visit.');
  await expect(item).toContainText('Permission "cookies"');
  await expect(item).toContainText('Loaded unpacked');
  await item.getByRole('button', { name: 'Turn off' }).click();
  await expect(item).toContainText('Off');
  await expect(item.getByRole('button', { name: 'Turn on' })).toBeVisible();
});
