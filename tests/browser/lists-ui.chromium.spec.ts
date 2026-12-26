import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ListsOverview, ProtectionState } from '../../packages/shared-types/src/index.ts';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * The dashboard's Lists section, driven through its UI (Chromium Standard).
 * List servers are Playwright's router; nothing leaves the machine.
 */
const EASYLIST_URL = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt';
const STEVENBLACK_URL = 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts';
const root = fileURLToPath(new URL('../../', import.meta.url));
const BUNDLED_EASYLIST = readFileSync(`${root}apps/extension/lists/easylist.txt`, 'utf8');
const UBO_BACKUP = `${root}tests/fixtures/backups/ublock-origin.json`;

test.describe('Dashboard: filter lists', () => {
  test('turn a list off, update, roll back, import a file, analyse', async ({
    context,
    openExtensionPage,
  }) => {
    // It builds the engine several times; a busy CI machine needs more than 30 s.
    test.setTimeout(90_000);
    await context.route(EASYLIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: `${BUNDLED_EASYLIST}||freshads.test^\n`,
      }),
    );
    const page = await openExtensionPage('dashboard.html#lists');
    await waitReady(page);
    const easylist = page.getByTestId('list-easylist');
    await expect(easylist.getByTestId('list-status')).toHaveText('In use');

    // Turning a list off reaches enforcement.
    await easylist.getByRole('switch').click();
    await expect(easylist.getByTestId('list-status')).toHaveText('Off');
    const state = (await rpc(page, 'protection.get')) as ProtectionState;
    expect(state.backend.active).not.toContain('easylist');
    await easylist.getByRole('switch').click();
    await expect(easylist.getByTestId('list-status')).toHaveText('In use');

    // The optional HaGeZi Multi PRO is off until turned on, says what it costs, then works in Medium.
    const pro = page.getByTestId('list-hagezi-pro');
    await expect(pro.getByTestId('list-status')).toHaveText('Off (optional)');
    await expect(pro.getByTestId('list-optional')).toContainText('240,000 domains');
    expect(((await rpc(page, 'protection.get')) as ProtectionState).backend.active).not.toContain(
      'hagezi-pro',
    );
    await pro.getByRole('switch').click();
    await expect(pro.getByTestId('list-status')).toHaveText('In use');
    expect(((await rpc(page, 'protection.get')) as ProtectionState).backend.active).toContain('hagezi-pro');
    await pro.getByRole('switch').click();
    await expect(pro.getByTestId('list-status')).toHaveText('Off (optional)');

    // Update one list, then roll it back.
    await easylist.getByRole('button', { name: 'Update' }).click();
    await expect(page.getByTestId('update-report')).toContainText('EasyList: updated');
    await expect(easylist.getByTestId('list-version')).toContainText('Downloaded');
    await expect(page.getByTestId('rule-budget')).toContainText('Rules added by updates');
    await easylist.getByRole('button', { name: 'Roll back' }).click();
    await expect(easylist.getByTestId('list-version')).toContainText('Bundled snapshot');

    // Import a list from a file.
    await page.getByTestId('import-list-file').setInputFiles({
      name: 'my-rules.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('! Title: My rules\n||customads.test^\n||more.test^\n'),
    });
    await expect(page.getByTestId('custom-lists')).toContainText('my-rules');
    await expect(page.getByTestId('custom-lists').getByTestId('list-status')).toHaveText('In use');

    // Analysis: the imported list has text here; bundled lists are compiled-only on this build.
    await page.getByRole('button', { name: 'Analyse lists' }).click();
    const analysis = page.getByTestId('list-analysis');
    await expect(analysis.locator('table')).toContainText('my-rules');
    await expect(analysis.getByTestId('not-analysed')).toContainText('EasyList');
    expect(pageErrors(page)).toEqual([]);
  });

  test('import a uBlock Origin backup with a preview, then undo it', async ({
    context,
    openExtensionPage,
  }) => {
    await context.route(STEVENBLACK_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: `# Title: StevenBlack/hosts\n${Array.from({ length: 200 }, (_, i) => `0.0.0.0 ad${i}.test`).join('\n')}\n`,
      }),
    );
    const page = await openExtensionPage('dashboard.html#import-export');
    await waitReady(page);
    await page.getByTestId('backup-file').setInputFiles(UBO_BACKUP);
    const preview = page.getByTestId('import-preview');
    await expect(preview).toContainText('uBlock Origin backup (version 1.67.0)');
    await expect(page.getByTestId('import-counts')).toContainText('7 not supported');
    // Keep only the address NoAd may already use (the others would need a host prompt).
    // URLhaus is a bundled list now, so it is no longer offered as an address.
    for (const name of ['Peter Lowe', 'example.org']) {
      await preview.getByRole('checkbox', { name: new RegExp(name) }).uncheck();
    }
    await page.getByTestId('apply-import').click();
    await expect(page.getByTestId('import-result')).toContainText('Imported. Your previous setup was saved.');

    const state = (await rpc(page, 'protection.get')) as ProtectionState;
    expect(state.settings.mode).toBe('strong');
    expect(state.settings.pausedSites).toEqual(['bank.example', 'news.example', 'shop.example']);
    const lists = (await rpc(page, 'lists.get')) as ListsOverview;
    const custom = lists.lists.filter((l) => l.kind === 'custom');
    expect(custom.map((l) => [l.title, l.active?.source])).toEqual([
      ['StevenBlack unified hosts', 'download'],
      ['uBlock Origin – My filters', 'file'],
    ]);
    expect(lists.lists.find((l) => l.id === 'ubo-cookies')?.enabled).toBe(false);

    await page.getByRole('button', { name: 'Undo import' }).click();
    await expect(page.getByTestId('import-result')).toContainText('Import undone');
    const after = (await rpc(page, 'protection.get')) as ProtectionState;
    expect(after.settings).toMatchObject({ mode: 'medium', pausedSites: [] });
    expect(
      ((await rpc(page, 'lists.get')) as ListsOverview).lists.filter((l) => l.kind === 'custom'),
    ).toEqual([]);
    expect(pageErrors(page)).toEqual([]);
  });
});
