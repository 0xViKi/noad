import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

type Ui = Record<string, unknown> & { motionFx: Record<string, string> };
const uiOf = async (page: Parameters<typeof rpc>[0]) =>
  ((await rpc(page, 'config.get')) as { config: { ui: Ui } }).config.ui;

/** 3.0.0 CHAMELEON: the Power panel with a time to stay off, the off banner, Appearance and the popup settings. */
test('Power: off for 15 minutes, the banner on every section, the popup note and Turn on', async ({
  openExtensionPage,
}) => {
  const dash = await openExtensionPage('dashboard.html');
  await waitReady(dash);
  const power = dash.getByTestId('noad-all-sites');
  await expect(power.getByRole('switch', { name: 'NoAd on all sites' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(dash.getByTestId('power-shortcut')).toContainText(/No keyboard shortcut is set|Shortcut:/);
  const offFor = power.getByRole('radiogroup', { name: 'When turned off, stay off' });
  await expect(offFor.getByRole('radio', { name: 'Until I turn it on' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await offFor.getByRole('radio', { name: '15 min' }).click();
  await power.getByRole('switch', { name: 'NoAd on all sites' }).click();
  await expect(power.getByRole('switch', { name: 'NoAd on all sites' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(dash.getByTestId('power-status')).toContainText(/Turns on again at .+ \(in 1[45] min\)/);
  const settings = ((await rpc(dash, 'protection.get')) as { settings: { offUntil?: number } }).settings;
  expect(settings.offUntil! - Date.now()).toBeGreaterThan(13 * 60_000);
  // The background set an alarm for that time.
  const alarm = () =>
    dash.evaluate(async () => (await chrome.alarms.get('noad.off-resume'))?.scheduledTime ?? null);
  await expect.poll(alarm).toBe(settings.offUntil);

  // Every other section shows the banner; Overview has the Power panel instead.
  await dash.goto(dash.url().replace(/#.*$/, '') + '#lists');
  const banner = dash.getByTestId('off-banner');
  await expect(banner).toContainText('NoAd is off on all sites.');
  await expect(banner).toContainText('Turns on again at');

  // The popup says when NoAd turns on again.
  const popup = await openExtensionPage('popup.html');
  await expect(popup.getByTestId('off-note')).toContainText('Turns on again at');

  // Turn on from the banner: the time is cleared.
  await banner.getByRole('button', { name: 'Turn on' }).click();
  await expect(banner).toHaveCount(0);
  const after = ((await rpc(dash, 'protection.get')) as { settings: { enabled: boolean; offUntil?: number } })
    .settings;
  expect(after).toMatchObject({ enabled: true });
  expect(after.offUntil).toBeUndefined();
  await expect.poll(alarm).toBeNull();

  // Off "until restart" says so.
  await rpc(dash, 'protection.update', { enabled: false, resumeAfter: 'restart' });
  await dash.goto(dash.url().replace(/#.*$/, '') + '#overview');
  await expect(dash.getByTestId('power-status')).toHaveText('Turns on again when the browser restarts.');
  await rpc(dash, 'protection.update', { enabled: true });
  expect(pageErrors(dash)).toEqual([]);
});

test('Appearance: accent, shape, power button, motion choice, Reset to defaults and Undo', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#appearance');
  const html = ui.locator('html');
  // Defaults for 3.1.0: Lime accent with Neon panels.
  await expect(html).toHaveAttribute('data-shape', 'neon');
  expect(await uiOf(ui)).toMatchObject({
    accent: 'lime',
    font: 'grotesk',
    powerStyle: 'hex',
    motion: 'full',
  });

  await ui.getByRole('radiogroup', { name: 'Accent colour' }).getByRole('radio', { name: 'Violet' }).click();
  await expect
    .poll(() =>
      ui.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--noad-volt').trim()),
    )
    .toBe('#b48cff');
  // Groups fold: Colour is open the first time; a closed group shows its values in one line.
  await expect(ui.getByTestId('appearance-toggle-colour')).toHaveAttribute('aria-expanded', 'true');
  await expect(ui.getByTestId('appearance-summary-style')).toContainText('Neon glow');
  for (const g of ['style', 'dashboard', 'motion']) await ui.getByTestId(`appearance-toggle-${g}`).click();
  await ui
    .getByRole('radiogroup', { name: 'Panel shape' })
    .getByRole('radio', { name: 'HUD brackets' })
    .click();
  await expect(html).toHaveAttribute('data-shape', 'hud');
  await ui.getByRole('radiogroup', { name: 'Heading font' }).getByRole('radio', { name: 'Orbitron' }).click();
  await expect
    .poll(() =>
      ui.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--noad-font-display')),
    )
    .toContain('Orbitron');
  await ui.getByRole('radiogroup', { name: 'Power button' }).getByRole('radio', { name: 'Keycap' }).click();
  await ui.getByRole('radiogroup', { name: 'Numbers' }).getByRole('radio', { name: 'Roll' }).click();
  await expect(html).toHaveAttribute('data-fx-numbers', 'roll');
  await ui
    .getByRole('radiogroup', { name: 'Theme', exact: true })
    .getByRole('radio', { name: 'High contrast' })
    .click();
  await expect(html).toHaveAttribute('data-theme', 'contrast');
  expect(await uiOf(ui)).toMatchObject({
    accent: 'violet',
    shape: 'hud',
    font: 'orbitron',
    powerStyle: 'keycap',
    theme: 'contrast',
  });
  expect((await uiOf(ui)).motionFx).toMatchObject({ numbers: 'roll', section: 'rise' });

  // The toolbar group shows the paused colour: the opposite of violet is volt.
  await expect(ui.getByTestId('appearance-toolbar')).toContainText(
    'a pause sign in volt, the opposite of violet',
  );

  // Overview uses the chosen power button.
  await ui.goto(ui.url().replace(/#.*$/, '#overview'));
  await expect(ui.getByTestId('power-button')).toHaveAttribute('data-look', 'keycap');

  // Reset to defaults, then Undo.
  await ui.goto(ui.url().replace(/#.*$/, '#appearance'));
  await ui.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect.poll(async () => (await uiOf(ui)).accent).toBe('lime');
  expect(await uiOf(ui)).toMatchObject({ shape: 'neon', theme: 'dark', powerStyle: 'hex' });
  await ui.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await uiOf(ui)).accent).toBe('violet');
  expect(await uiOf(ui)).toMatchObject({ shape: 'hud', theme: 'contrast', powerStyle: 'keycap' });
  await rpc(ui, 'config.update', {
    ui: {
      accent: 'lime',
      shape: 'neon',
      theme: 'dark',
      font: 'grotesk',
      powerStyle: 'hex',
      motionFx: { numbers: 'count' },
    },
  });
  expect(pageErrors(ui)).toEqual([]);
});

test('Popup: width, text size and the tab it opens on; dashboard opens on the last section', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#appearance');
  await rpc(ui, 'config.update', { ui: { popupWidth: 460, popupStart: 'stats', popupText: 'large' } });
  // The stored start tab `stats` is the Page tab since 3.1.1.
  const popup = await openExtensionPage('popup.html');
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');
  const box = await popup.getByTestId('popup-main').boundingBox();
  expect(Math.round(box!.width)).toBe(460);
  await rpc(ui, 'config.update', { ui: { popupWidth: 380, popupStart: 'site', popupText: 'medium' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-tab-site')).toHaveAttribute('aria-selected', 'true');
  expect(Math.round((await popup.getByTestId('popup-main').boundingBox())!.width)).toBe(380);

  // Dashboard → opens on the last section.
  await rpc(ui, 'config.update', { ui: { dashboardStart: 'last' } });
  await ui.goto(ui.url().replace(/#.*$/, '#activity'));
  await expect(ui.locator('main#activity')).toBeVisible();
  const dash = await openExtensionPage('dashboard.html');
  await expect(dash.locator('main#activity')).toBeVisible();
  await rpc(ui, 'config.update', { ui: { dashboardStart: 'overview' } });
  const again = await openExtensionPage('dashboard.html');
  await expect(again.locator('main#overview')).toBeVisible();
});

test('Popup: the window can shrink again and stays under the 520 px cap', async ({ openExtensionPage }) => {
  // 3.1.1: the dark theme's `min-height: 100vh` held the popup window at its tallest
  // (100vh is the popup window's own height), so it never shrank after a long tab.
  const ui = await openExtensionPage('dashboard.html');
  await rpc(ui, 'config.update', { ui: { theme: 'dark', popupText: 'medium' } });
  const popup = await openExtensionPage('popup.html');
  await popup.setViewportSize({ width: 380, height: 600 });
  await expect(popup.getByTestId('popup-main')).toBeVisible();
  const sizes = () =>
    popup.evaluate(() => ({
      minHeight: getComputedStyle(document.body).minHeight,
      body: document.body.getBoundingClientRect().height,
      cap: getComputedStyle(document.querySelector('[data-testid="popup-main"]')!).maxHeight,
    }));
  const dark = await sizes();
  expect(dark.minHeight).toBe('0px');
  expect(dark.body).toBeLessThan(600);
  expect(dark.cap).toBe('520px');
  const main = (await popup.getByTestId('popup-main').boundingBox())!;
  expect(main.height).toBeLessThanOrEqual(520);
  // Large text scales the cap with the rest of the popup and stays under the browsers' 600 px.
  await rpc(ui, 'config.update', { ui: { popupText: 'large' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-main')).toBeVisible();
  expect((await popup.getByTestId('popup-main').boundingBox())!.height).toBeLessThanOrEqual(600);
  await rpc(ui, 'config.update', { ui: { popupText: 'medium' } });
  expect(pageErrors(popup)).toEqual([]);
});

test('Motion: Sweep keeps the panel fill, Drift moves a layer, Power effects and the off look', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#overview');
  await ui.emulateMedia({ reducedMotion: 'no-preference' });
  await rpc(ui, 'config.update', {
    ui: { motion: 'full', shape: 'neon', motionFx: { hover: 'sweep', ambient: 'drift', power: 'surge' } },
  });
  await ui.reload();
  const panel = ui.locator('main .noad-shape-in').first();
  await expect(panel).toBeVisible();
  // Sweep: the panel keeps its own fill (3.1.1 replaced it, so the Neon outline showed through);
  // the band is a layer that moves with transform.
  const fill = await panel.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(fill).toContain('gradient');
  expect(fill).not.toContain('100deg');
  expect(await panel.evaluate((el) => getComputedStyle(el, '::after').transform)).not.toBe('none');
  // Drift: the grid is a fixed layer that moves with transform; the page background does not animate.
  const ambient = ui.locator('.noad-ambient');
  expect(await ambient.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  expect(await ambient.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('noad-drift');

  // Power: the effect plays over the whole dashboard; while off, the other panels are dimmed.
  const html = ui.locator('html');
  await ui.getByTestId('power-button').click();
  await expect(html).toHaveAttribute('data-power-run', 'off');
  await expect(html).toHaveAttribute('data-noad-off', '');
  expect(
    await ui.locator('.noad-power-fx').evaluate((el) => getComputedStyle(el, '::before').animationName),
  ).toBe('noad-surge');
  const dimmed = ui.locator('main .noad-shape:not(.noad-power-panel)').first();
  expect(await dimmed.evaluate((el) => getComputedStyle(el).filter)).toContain('brightness(0.6)');
  expect(await ui.locator('.noad-power-panel').evaluate((el) => getComputedStyle(el).filter)).toBe('none');
  await expect(html).not.toHaveAttribute('data-power-run', /./, { timeout: 3000 });
  await ui.getByTestId('power-button').click();
  await expect(html).toHaveAttribute('data-power-run', 'on');
  await expect(html).not.toHaveAttribute('data-noad-off', /.*/);
  expect(await dimmed.evaluate((el) => getComputedStyle(el).filter)).toBe('none');

  // Appearance remembers which groups are open.
  await ui.goto(ui.url().replace(/#.*$/, '#appearance'));
  await ui.getByTestId('appearance-toggle-motion').click();
  await expect(ui.getByTestId('fx-power')).toBeVisible();
  await ui.reload();
  await expect(ui.getByTestId('appearance-toggle-motion')).toHaveAttribute('aria-expanded', 'true');
  await expect(ui.getByTestId('appearance-summary-motion')).toContainText('power Surge');
  await rpc(ui, 'config.update', {
    ui: { shape: 'neon', motionFx: { hover: 'glow', ambient: 'still', power: 'fade' } },
  });
  expect(pageErrors(ui)).toEqual([]);
});
