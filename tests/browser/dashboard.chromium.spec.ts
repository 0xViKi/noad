import { readFile } from 'node:fs/promises';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Dashboard shell (Phase 8): every section opens (each is a lazily loaded
 * chunk), Simple/Advanced, Settings, Rules, Import/Export, Diagnostics and
 * Performance.
 */
const ALL = [
  ['overview', /Overview/],
  ['statistics', /Statistics/],
  ['privacy', /Privacy/],
  ['logger', /Logger/],
  ['lists', /Filter lists/],
  ['domains', /Blocked domains/],
  ['hiding', /Hiding/],
  ['rules', /Rules/],
  ['sites', /Sites/],
  ['profiles', /Profiles/],
  ['security', /Security/],
  ['dns', /DNS/],
  ['reader', /Reader/],
  ['performance', /Performance/],
  ['activity', /Activity/],
  ['import-export', /Import\/Export/],
  ['appearance', /Appearance/],
  ['settings', /Settings/],
  ['diagnostics', /Diagnostics/],
  ['about', /About/],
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
    const sections = nav.getByRole('list').getByRole('link'); // not the version link under the logo
    await expect(sections).toHaveCount(ALL.length);
    // Most-used sections first, then groups with a label each.
    await expect(nav.getByTestId('nav-group')).toHaveText(['Protection', 'Customize', 'Tools', 'Help']);
    await expect(sections.first()).toHaveText(/Overview/);
    // The selected item's fade follows the accent colour, not a fixed yellow.
    const fade = await nav
      .locator('[aria-current="page"]')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(fade).toContain('gradient');
    expect(fade).not.toContain('245, 230, 10');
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

  test('Appearance and Settings: theme, styles, statistics retention and per-site data', async ({
    openExtensionPage,
  }) => {
    test.setTimeout(60_000);
    const ui = await openExtensionPage('dashboard.html#appearance');
    const theme = ui.getByRole('radiogroup', { name: 'Theme', exact: true });
    await theme.getByRole('radio', { name: 'Light' }).click();
    await expect(ui.locator('html')).toHaveAttribute('data-theme', 'light');
    await theme.getByRole('radio', { name: 'Dark' }).click();
    await expect(ui.locator('html')).toHaveAttribute('data-theme', 'dark');
    // Live previews of the popup, the dashboard and Reader view beside the choices.
    for (const id of ['look-preview', 'dashboard-preview', 'reader-preview'])
      await expect(ui.getByTestId(id)).toBeVisible();
    // The Reader theme is the same setting as in the Reader view section.
    await ui.getByTestId('appearance-toggle-reader').click();
    await ui.getByTestId('appearance-reader-theme').getByRole('radio', { name: 'Sepia' }).click();
    await expect(ui.getByTestId('reader-preview')).toHaveAttribute('data-theme-shown', 'sepia');
    await expect(ui.getByTestId('appearance-summary-reader')).toHaveText('Sepia');
    const readerTheme = async () =>
      ((await rpc(ui, 'config.get')) as { config: { reader: { defaults: { theme: string } } } }).config.reader
        .defaults.theme;
    await expect.poll(readerTheme).toBe('sepia');
    // Reset covers it too, and Undo brings it back.
    await ui.getByRole('button', { name: 'Reset to defaults' }).click();
    await expect.poll(readerTheme).toBe('auto');
    await ui.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(readerTheme).toBe('sepia');
    await ui.getByTestId('appearance-toggle-popup').click();
    await expect(ui.getByTestId('appearance-size')).toContainText('460 × 480 px');
    // Appearance → Popup: where it opens, and the mode picker style, with a live preview.
    const look = ui.getByTestId('appearance-look');
    await look
      .getByRole('radiogroup', { name: 'Popup opens in' })
      .getByRole('radio', { name: 'Always Advanced' })
      .click();
    await look
      .getByRole('radiogroup', { name: 'Mode picker style' })
      .getByRole('radio', { name: 'Shield cards' })
      .click();
    await expect(ui.getByTestId('look-preview').locator('[data-look]')).toHaveAttribute('data-look', 'cards');
    await look
      .getByRole('radiogroup', { name: 'Advanced popup opens on' })
      .getByRole('radio', { name: 'Last used' })
      .click();
    await expect
      .poll(async () => ((await rpc(ui, 'config.get')) as { config: { ui: unknown } }).config.ui)
      .toMatchObject({ modePicker: 'cards', popupOpens: 'advanced', popupStart: 'last' });
    // Always Simple: the preview shows the three switches, no mode picker.
    await look
      .getByRole('radiogroup', { name: 'Popup opens in' })
      .getByRole('radio', { name: 'Always Simple' })
      .click();
    await expect(ui.getByTestId('look-preview')).toContainText('Protect this site');
    await expect(ui.getByTestId('look-preview').locator('[data-look]')).toHaveCount(0);
    // Overview uses the chosen style.
    await ui.goto(ui.url().replace(/#.*$/, '#overview'));
    await expect(ui.getByRole('radiogroup', { name: 'Protection mode' })).toHaveAttribute(
      'data-look',
      'cards',
    );
    await rpc(ui, 'config.update', { ui: { modePicker: 'chip', popupOpens: 'last', popupStart: 'site' } });

    // Settings links to Appearance and keeps the rest.
    await ui.goto(ui.url().replace(/#.*$/, '#settings'));
    await ui.getByTestId('settings-appearance-link').getByRole('link', { name: 'Appearance' }).click();
    await expect(ui.locator('main h1').first()).toHaveText('Appearance');
    await ui.goto(ui.url().replace(/#.*$/, '#settings'));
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

  test('the version and codename are under the logo and in the setup header', async ({
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#overview');
    const link = ui.getByTestId('release-link');
    await expect(link).toHaveText(/^v\d+\.\d+\.\d+ · ZENITH$/);
    await link.click();
    await expect(ui.getByTestId('about-version')).toBeVisible();
    await ui.goto(ui.url().replace(/dashboard.*$/, 'onboarding.html'));
    await expect(ui.getByTestId('setup-release')).toHaveText(/^Setup · v\d+\.\d+\.\d+ · ZENITH$/);
  });

  test('About: the author, this build, and credits; nothing loads from the internet', async ({
    openExtensionPage,
  }) => {
    const external: string[] = [];
    const ui = await openExtensionPage('dashboard.html#about');
    ui.on('request', (r) => !r.url().startsWith('chrome-extension://') && external.push(r.url()));
    await ui.reload();
    await expect(ui.getByTestId('about-handle')).toHaveText('0xViKi');
    await expect(ui.getByTestId('about-version')).toHaveText(/^\d+\.\d+\.\d+ · ZENITH$/);
    await expect(ui.getByTestId('about-github')).toHaveAttribute('href', 'https://github.com/0xViKi');
    await expect(ui.getByTestId('about-github')).toHaveAttribute('rel', 'noopener noreferrer');
    const picture = ui.getByTestId('about-author').locator('image');
    await expect(picture).toHaveAttribute('href', '/author/0xviki.png');
    const loaded = await ui.evaluate(() => fetch('/author/0xviki.png').then((r) => r.ok));
    expect(loaded).toBe(true);
    const credits = ui.getByTestId('about-credits');
    for (const name of ['EasyList', 'uBlock Origin 1.77.4', 'Readability', 'Unified hosts', 'OFL-1.1'])
      await expect(credits).toContainText(name);
    expect(external).toEqual([]);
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

    // One part as text: My filters.
    await ui.getByLabel('What to export').selectOption('rules');
    await expect(ui.getByLabel('Format', { exact: true })).toHaveValue('text');
    const [rulesDownload] = await Promise.all([
      ui.waitForEvent('download'),
      ui.getByRole('button', { name: 'Export to a file' }).click(),
    ]);
    expect(rulesDownload.suggestedFilename()).toMatch(/^noad-rules-\d{4}-\d{2}-\d{2}\.txt$/);
    expect(await readFile(await rulesDownload.path(), 'utf8')).toContain('\n||kept.example^\n');

    await rpc(ui, 'myFilters.remove', { filter: '||kept.example^' });
    await rpc(ui, 'protection.update', { mode: 'light' });

    await ui.getByTestId('noad-backup-file').setInputFiles(path);
    await expect(ui.getByTestId('noad-backup-preview')).toContainText('with 1 list from files');
    // The report before anything changes.
    const report = ui.getByTestId('noad-backup-report');
    await expect(report).toContainText('Protection: Mode: light → strong');
    await expect(report).toContainText('My filters: 1 rule');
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
