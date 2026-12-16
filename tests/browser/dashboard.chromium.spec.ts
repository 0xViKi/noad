import { readFile } from 'node:fs/promises';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Dashboard shell (Phase 8): every section opens (each is a lazily loaded
 * chunk), Simple/Advanced, Settings, Rules, Import/Export, Diagnostics and
 * Performance.
 */
const ALL = [
  ['overview', /./],
  ['statistics', /Statistics/],
  ['privacy', /Privacy/],
  ['logger', /Logger/],
  ['lists', /Filter lists/],
  ['rules', /Rules/],
  ['sites', /Sites/],
  ['profiles', /Profiles/],
  ['security', /Security/],
  ['dns', /DNS/],
  ['reader', /Reader/],
  ['performance', /Performance/],
  ['activity', /Activity/],
  ['import-export', /Import\/Export/],
  ['settings', /Settings/],
  ['diagnostics', /Diagnostics/],
] as const;

test.describe('Dashboard', () => {
  test('every section opens; Simple hides the advanced ones until Advanced is on', async ({
    openExtensionPage,
  }) => {
    test.setTimeout(90_000);
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const nav = ui.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Statistics' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Logger' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Diagnostics' })).toHaveCount(0);

    await nav.getByRole('switch', { name: 'Show all sections (Advanced)' }).click();
    await expect(nav.getByRole('link')).toHaveCount(ALL.length);
    await expect
      .poll(
        async () => ((await rpc(ui, 'config.get')) as { config: { ui: { mode: string } } }).config.ui.mode,
      )
      .toBe('advanced');

    const chunks: string[] = [];
    ui.on('request', (r) => r.url().endsWith('.js') && chunks.push(r.url()));
    for (const [id, heading] of ALL) {
      await nav
        .getByRole('link', { name: new RegExp(`^${heading.source}`) })
        .first()
        .click();
      await expect(ui.locator(`main#${id}`)).toBeVisible();
      if (id !== 'overview') await expect(ui.locator('main h1').first()).toHaveText(heading);
    }
    // Sections came as separate chunks, after the first render.
    expect(chunks.length).toBeGreaterThan(5);
    expect(pageErrors(ui)).toEqual([]);

    // Back to Simple: an advanced section opened by link stays listed while open.
    await ui.goto(ui.url().replace(/#.*$/, '#diagnostics'));
    await nav.getByRole('switch', { name: 'Show fewer sections (Simple)' }).click();
    await expect(nav.getByRole('link', { name: 'Diagnostics' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Logger' })).toHaveCount(0);
  });

  test('Settings: theme, statistics retention and per-site data', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#settings');
    await ui.getByLabel('Theme').selectOption('light');
    await expect(ui.locator('html')).toHaveAttribute('data-theme', 'light');
    await ui.getByLabel('Theme').selectOption('dark');
    await expect(ui.locator('html')).toHaveAttribute('data-theme', 'dark');
    await ui.getByLabel('Keep statistics for').selectOption('90');
    await ui.getByRole('switch', { name: 'Per-site data for the tracker graph' }).click();
    await expect
      .poll(async () => ((await rpc(ui, 'config.get')) as { config: { stats: unknown } }).config.stats)
      .toEqual({ retentionDays: 90, perSiteBreakdown: true });
    await expect
      .poll(async () => ((await rpc(ui, 'stats.overview')) as { retentionDays: number }).retentionDays)
      .toBe(90);
    // The dashboard selector follows Settings.
    await ui.getByLabel('Dashboard sections').selectOption('advanced');
    await expect(ui.getByRole('navigation').getByRole('link', { name: 'Logger' })).toBeVisible();
    expect(pageErrors(ui)).toEqual([]);
  });

  test('Rules: add, refuse and remove rules in My filters', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#rules');
    await waitReady(ui);
    const input = ui.getByLabel(/One rule in Adblock Plus/);
    await input.fill('example.com##+js(set-constant, a, 1)');
    await ui.getByRole('button', { name: 'Add' }).click();
    await expect(ui.getByRole('alert')).toHaveText(
      'Scriptlet rules run only from trusted lists, not from My filters.',
    );
    await input.fill('||ads.example^');
    await ui.getByRole('button', { name: 'Add' }).click();
    await expect(ui.getByTestId('my-filters').locator('li')).toHaveCount(1);
    await expect(input).toHaveValue('');
    await input.fill('example.com##.banner');
    await ui.getByRole('button', { name: 'Add' }).click();
    await expect(ui.getByTestId('my-filters').locator('li')).toHaveCount(2);
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['||ads.example^', 'example.com##.banner'] });
    await ui.getByRole('button', { name: 'Remove ||ads.example^' }).click();
    await expect(ui.getByTestId('my-filters').locator('li')).toHaveCount(1);
    expect(pageErrors(ui)).toEqual([]);
  });

  test('Import/Export: a NoAd backup round trip, undo and restore points', async ({ openExtensionPage }) => {
    const ui = await openExtensionPage('dashboard.html#import-export');
    await waitReady(ui);
    await rpc(ui, 'myFilters.addRule', { filter: '||kept.example^' });
    await rpc(ui, 'protection.update', { mode: 'strong' });

    const [download] = await Promise.all([
      ui.waitForEvent('download'),
      ui.getByRole('button', { name: 'Export to a file' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^noad-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const path = await download.path();
    const file = JSON.parse(await readFile(path, 'utf8')) as { format: string; localLists: unknown[] };
    expect(file.format).toBe('noad-backup');
    expect(file.localLists).toHaveLength(1);

    await rpc(ui, 'myFilters.remove', { filter: '||kept.example^' });
    await rpc(ui, 'protection.update', { mode: 'light' });

    await ui.getByTestId('noad-backup-file').setInputFiles(path);
    await expect(ui.getByTestId('noad-backup-preview')).toContainText('with 1 list from files');
    await ui.getByTestId('noad-backup-apply').click();
    await expect(ui.getByTestId('noad-backup-result')).toContainText('Imported.');
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['||kept.example^'] });
    type State = { settings: { mode: string } };
    expect(((await rpc(ui, 'protection.get')) as State).settings.mode).toBe('strong');
    await expect(ui.getByTestId('restore-points').locator('li')).not.toHaveCount(0);

    await ui.getByRole('button', { name: 'Undo import' }).click();
    await expect(ui.getByTestId('noad-backup-result')).toContainText('Import undone');
    expect(((await rpc(ui, 'protection.get')) as State).settings.mode).toBe('light');

    // Not a NoAd file: refused before anything changes.
    await ui.getByTestId('noad-backup-file').setInputFiles({
      name: 'x.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"hello":1}'),
    });
    await expect(ui.getByRole('alert')).toContainText('not a NoAd backup');
    expect(pageErrors(ui)).toEqual([]);
  });

  test('Diagnostics and Performance show measured values; the debug report has no site names', async ({
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#diagnostics');
    await waitReady(ui);
    await rpc(ui, 'protection.pauseSite', { hostname: 'secret-site.example', paused: true });
    await rpc(ui, 'myFilters.addRule', { filter: '||private-rule.example^' });
    await ui.reload();
    await expect(ui.getByTestId('health')).toContainText('Filtering ready');
    await expect(ui.getByTestId('capability-list')).toBeVisible();
    const report = await ui.getByTestId('debug-report').inputValue();
    const parsed = JSON.parse(report) as { config: { pausedSites: number; customLists: number } };
    expect(parsed.config).toMatchObject({ pausedSites: 1, customLists: 1 });
    expect(report).not.toContain('secret-site');
    expect(report).not.toContain('private-rule');

    const perf = await openExtensionPage('dashboard.html#performance');
    await expect(perf.getByTestId('perf-startup')).toHaveText(/\d+(\.\d+)? ms/);
    // Chromium Standard: the browser matches requests and builds its own rules.
    await expect(perf.getByTestId('perf-build')).toHaveText('Browser engine');
    await expect(perf.getByText(/does not report the cost/)).toBeVisible();
    await expect(perf.getByTestId('dnr-budget')).toBeVisible();
    expect(pageErrors(ui)).toEqual([]);
    expect(pageErrors(perf)).toEqual([]);
  });
});
