import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * Profiles on Chromium Standard: a protection profile saves and restores the
 * mode and Allowlist-only; Allowlist-only blocks third-party requests except
 * to trusted hosts; a site profile given to a site blocks what it says, and
 * changing the profile changes the site. Export and import round-trip.
 */
let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (new URL(req.url ?? '/', 'http://x').pathname.endsWith('.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* ok */');
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>news</title><p>news');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('protection profiles, Allowlist-only and site profiles', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#profiles');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, `http://cdn.other.test:${port}/lib.js`)).toBe('loaded');

    // Save the default setup as "Normal".
    await ui.getByTestId('new-protection-profile').fill('Normal');
    await ui.getByTestId('new-protection-profile-save').click();
    await expect(ui.getByTestId('active-profile')).toContainText('Normal');

    // Allowlist-only with one trusted host, then save that as "Strict".
    await ui.getByTestId('trusted-hosts').fill('trusted.test\nnot a host');
    await expect(ui.getByText('Not site names: not a host')).toBeVisible();
    await ui.getByTestId('trusted-hosts').fill('trusted.test');
    await ui.getByTestId('trusted-hosts-save').click();
    await ui.getByRole('switch', { name: 'Turn Allowlist-only on' }).click();
    await expect(ui.getByTestId('active-profile')).toContainText('changed since applied');
    await ui.getByTestId('new-protection-profile').fill('Strict');
    await ui.getByTestId('new-protection-profile-save').click();
    await expect(ui.getByTestId('active-profile')).toContainText('Strict');

    await expect.poll(() => loadScript(page, `http://cdn.other.test:${port}/lib.js?1`)).toBe('blocked');
    expect(await loadScript(page, `http://cdn.trusted.test:${port}/lib.js`)).toBe('loaded');
    expect(await loadScript(page, `http://news.test:${port}/own.js`)).toBe('loaded');

    // Apply "Normal": Allowlist-only goes off.
    await ui
      .getByTestId('protection-profile')
      .filter({ hasText: 'Normal' })
      .getByTestId('apply-profile')
      .click();
    await expect(ui.getByRole('status')).toContainText('Applied "Normal"');
    await expect.poll(() => loadScript(page, `http://cdn.other.test:${port}/lib.js?2`)).toBe('loaded');

    // A site profile that blocks third-party requests, given to news.test in the Sites section.
    await ui.getByTestId('new-site-profile').fill('No third parties');
    await ui.getByTestId('new-site-profile-save').click();
    await expect(ui.getByTestId('site-profile')).toContainText('No sites use it');
    const sites = await openExtensionPage('dashboard.html#sites');
    await sites.getByTestId('site-input').fill('news.test');
    await sites.getByTestId('site-add-edit').click();
    await sites.getByTestId('dash-site-profile').selectOption({ label: 'No third parties' });
    await expect(sites.getByTestId('site-policy')).toContainText('Site profile: No third parties');
    await expect(sites.getByTestId('dash-site-thirdParty').getByRole('switch')).toBeDisabled();
    await expect.poll(() => loadScript(page, `http://cdn.other.test:${port}/lib.js?3`)).toBe('blocked');

    // Change the profile: third parties allowed, scripts blocked. The site follows.
    await ui.reload();
    await ui.getByTestId('site-profile').getByRole('button', { name: 'Edit' }).click();
    await ui.getByTestId('profile-thirdParty').getByRole('switch').click();
    await ui.getByTestId('profile-scripts').getByRole('switch').click();
    await expect(ui.getByTestId('site-profile')).toContainText('Used by news.test');
    await expect.poll(() => loadScript(page, `http://news.test:${port}/own.js?4`)).toBe('blocked');

    // Export, then import: copies with new names; nothing applied.
    const { text } = (await rpc(ui, 'profiles.export')) as { text: string };
    const imported = (await rpc(ui, 'profiles.import', { text })) as {
      imported: number;
      protection: { name: string }[];
      site: { name: string }[];
    };
    expect(imported.imported).toBe(3);
    expect(imported.protection.map((p) => p.name)).toEqual(['Normal', 'Strict', 'Normal (2)', 'Strict (2)']);
    expect(imported.site.map((p) => p.name)).toEqual(['No third parties', 'No third parties (2)']);
  });
});
