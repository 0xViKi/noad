import type { Locator } from '@playwright/test';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

type Ui = Record<string, unknown>;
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

test('Appearance: accent, shape, switch style, font, power button, Reset to defaults and Undo', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#appearance');
  const html = ui.locator('html');
  // Defaults: Lime accent with Neon panels and Segmented switches.
  await expect(html).toHaveAttribute('data-shape', 'neon');
  await expect(html).toHaveAttribute('data-switch', 'segmented');
  expect(await uiOf(ui)).toMatchObject({
    accent: 'lime',
    font: 'grotesk',
    powerStyle: 'hex',
    motion: 'full',
    switchStyle: 'segmented',
  });

  await ui.getByRole('radiogroup', { name: 'Accent colour' }).getByRole('radio', { name: 'Violet' }).click();
  await expect
    .poll(() =>
      ui.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--noad-volt').trim()),
    )
    .toBe('#b48cff');
  // Groups fold: Colour is open the first time; a closed group shows its values in one line.
  await expect(ui.getByTestId('appearance-toggle-colour')).toHaveAttribute('aria-expanded', 'true');
  await expect(ui.getByTestId('appearance-summary-style')).toContainText('Neon');
  for (const g of ['style', 'dashboard', 'motion']) await ui.getByTestId(`appearance-toggle-${g}`).click();
  await ui.getByRole('radiogroup', { name: 'Panel shape' }).getByRole('radio', { name: 'Frame' }).click();
  await expect(html).toHaveAttribute('data-shape', 'frame');
  // Frame: glowing corner brackets on the panels.
  expect(
    await ui
      .locator('main .noad-shape')
      .first()
      .evaluate((el) => getComputedStyle(el, '::after').content),
  ).not.toBe('none');
  await ui
    .getByRole('radiogroup', { name: 'Switch style' })
    .getByRole('radio', { name: 'Rocker I/O' })
    .click();
  await expect(html).toHaveAttribute('data-switch', 'rocker');
  await ui.getByRole('radiogroup', { name: 'Heading font' }).getByRole('radio', { name: 'Rajdhani' }).click();
  await expect
    .poll(() =>
      ui.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--noad-font-display')),
    )
    .toContain('Rajdhani');
  // The bundled font file loads (no remote fonts).
  await expect.poll(() => ui.evaluate(() => document.fonts.check('700 16px Rajdhani'))).toBe(true);
  await ui
    .getByRole('radiogroup', { name: 'Power button' })
    .getByRole('radio', { name: 'Shield lock' })
    .click();
  // Motion is one choice now.
  await expect(ui.getByTestId('appearance-fx').getByRole('radiogroup')).toHaveCount(1);
  await ui
    .getByRole('radiogroup', { name: 'Theme', exact: true })
    .getByRole('radio', { name: 'Light' })
    .click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await uiOf(ui)).toMatchObject({
    accent: 'violet',
    shape: 'frame',
    font: 'rajdhani',
    switchStyle: 'rocker',
    powerStyle: 'shield',
    theme: 'light',
  });
  expect(await uiOf(ui)).not.toHaveProperty('motionFx');

  // The toolbar group shows the paused icon: the opposite of violet is solar.
  // The samples use the accent's icon and are not squeezed.
  for (const name of ['32', 'paused-32']) {
    const box = await ui
      .getByTestId('appearance-toolbar')
      .locator(`img[src="/icons/violet/light-${name}.png"]`)
      .boundingBox();
    expect([box?.width, box?.height]).toEqual([32, 32]);
  }
  await expect(ui.getByTestId('appearance-toolbar')).toContainText(
    'a pause dot in solar, the opposite of violet',
  );
  await expect(
    ui.getByTestId('appearance-toolbar').locator('img[src="/icons/violet/light-paused-32.png"]'),
  ).toHaveCount(1);

  // Overview uses the chosen power button.
  await ui.goto(ui.url().replace(/#.*$/, '#overview'));
  await expect(ui.getByTestId('power-button')).toHaveAttribute('data-look', 'shield');

  // Reset to defaults, then Undo.
  await ui.goto(ui.url().replace(/#.*$/, '#appearance'));
  await ui.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect.poll(async () => (await uiOf(ui)).accent).toBe('lime');
  expect(await uiOf(ui)).toMatchObject({
    shape: 'neon',
    theme: 'dark',
    powerStyle: 'hex',
    switchStyle: 'segmented',
  });
  await ui.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await uiOf(ui)).accent).toBe('violet');
  expect(await uiOf(ui)).toMatchObject({
    shape: 'frame',
    theme: 'light',
    powerStyle: 'shield',
    switchStyle: 'rocker',
  });
  await rpc(ui, 'config.update', {
    ui: {
      accent: 'lime',
      shape: 'neon',
      theme: 'dark',
      font: 'grotesk',
      powerStyle: 'hex',
      switchStyle: 'segmented',
    },
  });
  expect(pageErrors(ui)).toEqual([]);
});

test('Popup: opens in, Advanced opens on, text size; dashboard opens on the last section', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#appearance');
  await rpc(ui, 'config.update', { ui: { popupOpens: 'advanced', popupStart: 'stats', popupText: 'large' } });
  // The stored start view `stats` is the Page view since 3.1.1.
  const popup = await openExtensionPage('popup.html');
  await expect(popup.getByTestId('popup-tab-stats')).toHaveAttribute('aria-selected', 'true');
  const box = await popup.getByTestId('popup-main').boundingBox();
  expect(Math.round(box!.width)).toBe(506);
  await rpc(ui, 'config.update', { ui: { popupOpens: 'last', popupStart: 'site', popupText: 'medium' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-main')).toHaveAttribute('data-view', 'simple');
  expect(Math.round((await popup.getByTestId('popup-main').boundingBox())!.width)).toBe(460);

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

test("Popup: the window keeps its size and stays under the browsers' 600 px", async ({
  openExtensionPage,
}) => {
  // 3.1.1: the dark theme's `min-height: 100vh` held the popup window at its tallest
  // (100vh is the popup window's own height). Since 3.5.0 the popup has one size.
  const ui = await openExtensionPage('dashboard.html');
  await rpc(ui, 'config.update', { ui: { theme: 'dark', popupText: 'medium' } });
  const popup = await openExtensionPage('popup.html');
  await popup.setViewportSize({ width: 600, height: 600 });
  await expect(popup.getByTestId('popup-main')).toBeVisible();
  const minHeight = await popup.evaluate(() => getComputedStyle(document.body).minHeight);
  expect(minHeight).toBe('0px');
  const main = (await popup.getByTestId('popup-main').boundingBox())!;
  expect([Math.round(main.width), Math.round(main.height)]).toEqual([460, 480]);
  // Large text scales the popup and stays under the browsers' 600 px.
  await rpc(ui, 'config.update', { ui: { popupText: 'large' } });
  await popup.reload();
  await expect(popup.getByTestId('popup-main')).toBeVisible();
  expect((await popup.getByTestId('popup-main').boundingBox())!.height).toBeLessThanOrEqual(600);
  await rpc(ui, 'config.update', { ui: { popupText: 'medium' } });
  expect(pageErrors(popup)).toEqual([]);
});

test('Motion: the endless pictures rest after a moment and wake again', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html#about');
  await ui.emulateMedia({ reducedMotion: 'no-preference' });
  await rpc(ui, 'config.update', { ui: { motion: 'full' } });
  const running = () =>
    ui.evaluate(
      () =>
        document.getAnimations().filter((a) => {
          const t = a.effect?.getComputedTiming();
          return a.playState === 'running' && t?.iterations === Infinity;
        }).length,
    );
  const html = ui.locator('html');
  await ui.evaluate(() => (location.hash = '#overview'));
  await expect(ui.getByTestId('power-button')).toBeVisible();
  await expect.poll(running).toBeGreaterThan(5);
  // Nothing happens for 6 s: the comet is gone, the button stays lit, and nothing runs.
  await expect(html).toHaveAttribute('data-rest', '', { timeout: 9000 });
  await expect(ui.locator('.noad-shield-comet').first()).toHaveCSS('opacity', '0');
  expect(await running()).toBe(0);
  // The pointer on the button wakes both.
  await ui.getByTestId('power-button').hover();
  await expect(html).not.toHaveAttribute('data-rest', /.*/);
  await expect.poll(running).toBeGreaterThan(5);
  expect(pageErrors(ui)).toEqual([]);
});

test('Neon in the light theme: a panel under the pointer keeps its dark edge and gets a bright halo', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#overview');
  await ui.emulateMedia({ reducedMotion: 'reduce' });
  await rpc(ui, 'config.update', { ui: { theme: 'light', shape: 'neon', accent: 'lime' } });
  await ui.reload();
  const panel = ui.locator('main .noad-shape.bg-line').first();
  await panel.hover();
  await expect(panel).toHaveCSS('background-color', 'rgb(0, 121, 65)'); // the accent on light, not paler
  await expect(panel).toHaveCSS('box-shadow', /rgb\(61, 255, 154\) 0px 0px 8px 2px/); // the bright accent
});

test('Notch and Frame: a panel, a tool and a paused tool light up in their own way under the pointer', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#overview');
  await ui.emulateMedia({ reducedMotion: 'reduce' }); // the end state shows at once
  const panel = ui.locator('main .noad-shape.bg-line').first();
  const pseudo = (el: Locator, which: '::before' | '::after', prop: string) =>
    el.evaluate((e, [w, p]) => getComputedStyle(e, w).getPropertyValue(p), [which, prop] as const);
  /** The popup's tools, without a page to open them on. */
  const tool = async (paused: boolean) => {
    await ui.evaluate((p) => {
      const b = document.createElement('button');
      b.className = `noad-tool ${p ? 'noad-paused-btn' : ''}`;
      b.textContent = 'Tool';
      b.id = p ? 'paused-tool' : 'tool';
      document.querySelector('main')!.prepend(b);
    }, paused);
    return ui.locator(paused ? '#paused-tool' : '#tool');
  };
  const lit = 'rgb(61, 255, 154)';

  await rpc(ui, 'config.update', { ui: { theme: 'light', shape: 'notch', accent: 'lime' } });
  await ui.reload();
  await ui.bringToFront(); // a page in the background draws only once a second
  await expect(panel).toHaveCSS('clip-path', 'none'); // or it would cut the halo off
  expect(await pseudo(panel, '::before', '--noad-cut')).toBe('12px');
  expect(await pseudo(panel, '::after', 'opacity')).toBe('0');
  await panel.hover();
  expect(await pseudo(panel, '::before', '--noad-cut')).toBe('27px');
  expect(await pseudo(panel, '::after', 'opacity')).toBe('1');
  expect(await pseudo(panel, '::after', '--noad-shard')).toBe(lit); // the white flash is over
  expect(await pseudo(panel, '::after', 'filter')).toContain(`drop-shadow(${lit} 0px 0px 3px)`);
  let button = await tool(false);
  await button.hover();
  expect(await pseudo(button, '::before', '--noad-cut')).toBe('16px');
  expect(await pseudo(button, '::after', '--noad-shard')).toBe(lit);

  await rpc(ui, 'config.update', { ui: { shape: 'frame' } });
  await ui.reload();
  expect(await pseudo(panel, '::after', 'background-size')).toMatch(/^14px 2px, 2px 14px,.* 2px 14px$/);
  await panel.hover();
  const closed = await pseudo(panel, '::after', 'background-size');
  expect(closed).toBe('100% 3px, 3px 100%, 100% 3px, 3px 100%, 0px 3px, 3px 0px, 0px 3px, 3px 0px');
  button = await tool(false);
  await button.hover();
  expect(await pseudo(button, '::after', 'background-size')).toMatch(/^100% 2px, 2px 100%/);
  expect(await pseudo(button, '::after', 'filter')).toContain(lit);
  // A paused tool keeps the paused colour.
  button = await tool(true);
  await button.hover();
  expect(await pseudo(button, '::after', 'filter')).not.toContain(lit);
});

test('Motion: Full plays the sweep, Reduced and Off play none; the off look', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html#overview');
  await ui.emulateMedia({ reducedMotion: 'no-preference' });
  await rpc(ui, 'config.update', { ui: { motion: 'full', shape: 'neon' } });
  await ui.reload();
  await expect(ui.locator('main .noad-shape-in').first()).toBeVisible();
  // The background sweep: a beam and lit grid lines that move with transform; the page background does not animate.
  const ambient = ui.locator('.noad-ambient');
  expect(await ambient.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await expect(ui.locator('.noad-sweep-beam')).toHaveCSS('animation-name', 'noad-sweep');
  const sweep = ui.locator('.noad-sweep-window');
  await expect(sweep).toHaveCSS('animation-name', 'noad-sweep');
  // Only `transform` moves (nothing is painted again), and the lines stay on the page's grid.
  const lines = await sweep.evaluate((el) =>
    [0, 2500, 6100].map((t) => {
      const span = el.firstElementChild as HTMLElement;
      const all = [...el.getAnimations(), ...span.getAnimations()];
      for (const a of all) {
        a.pause();
        a.currentTime = t;
      }
      const props = all.flatMap((a) =>
        (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)),
      );
      return {
        left: Math.abs(Math.round(span.getBoundingClientRect().left)),
        props: [...new Set(props)].filter((k) => !/offset|easing|composite/i.test(k)),
      };
    }),
  );
  expect(lines).toEqual(Array(3).fill({ left: 0, props: ['transform'] }));

  // While NoAd is off, the other panels are dimmed.
  const html = ui.locator('html');
  await ui.getByTestId('power-button').click();
  await expect(html).toHaveAttribute('data-noad-off', '');
  await expect(ui.locator('.noad-power-fx')).toHaveCount(0); // the surge plays in the popup only
  const dimmed = ui.locator('main .noad-shape:not(.noad-power-panel)').first();
  expect(await dimmed.evaluate((el) => getComputedStyle(el).filter)).toContain('brightness(0.6)');
  expect(await ui.locator('.noad-power-panel').evaluate((el) => getComputedStyle(el).filter)).toBe('none');
  await ui.getByTestId('power-button').click();
  await expect(html).not.toHaveAttribute('data-noad-off', /.*/);
  expect(await dimmed.evaluate((el) => getComputedStyle(el).filter)).toBe('none');

  // Reduced and Off: no sweep.
  for (const motion of ['reduced', 'off'] as const) {
    await rpc(ui, 'config.update', { ui: { motion } });
    await ui.reload();
    await expect(html).toHaveAttribute('data-motion', motion);
    await expect(ui.locator('.noad-sweep')).toHaveCSS('display', 'none');
  }

  // Appearance remembers which groups are open; Motion is one choice.
  await ui.goto(ui.url().replace(/#.*$/, '#appearance'));
  await ui.getByTestId('appearance-toggle-motion').click();
  await expect(ui.getByTestId('appearance-motion')).toBeVisible();
  await ui.reload();
  await expect(ui.getByTestId('appearance-toggle-motion')).toHaveAttribute('aria-expanded', 'true');
  await expect(ui.getByTestId('appearance-summary-motion')).toContainText('Off');
  await rpc(ui, 'config.update', { ui: { motion: 'full' } });
  expect(pageErrors(ui)).toEqual([]);
});

test('the six power buttons: state at once, a start and a power-down, safe with fast clicks', async ({
  openExtensionPage,
}) => {
  test.setTimeout(90_000);
  const ui = await openExtensionPage('dashboard.html#overview');
  await waitReady(ui);
  await ui.bringToFront();
  const button = ui.getByTestId('power-button');
  const face = button.locator('.noad-power-face');
  const running = () =>
    face.evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length,
    );
  for (const look of ['hex', 'reactor', 'swarm', 'shield', 'stargate', 'sunrise']) {
    await rpc(ui, 'config.update', { ui: { powerStyle: look } });
    await ui.reload();
    await expect(button).toHaveAttribute('data-look', look);
    await expect(face).toHaveClass(/\blit\b/);
    expect(await running(), look).toBeGreaterThan(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-checked', 'false');
    await expect(face).toHaveText('OFF');
    // The picture follows, then nothing moves.
    await expect(face).not.toHaveClass(/\blit\b|\bdn\b/);
    await expect.poll(running, look).toBe(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-checked', 'true');
    await expect(face).toHaveClass(/\blit\b/);
  }
  // Fast clicks: the picture ends in the state of the switch.
  await button.evaluate(async (el: HTMLButtonElement) => {
    for (let i = 0; i < 12; i++) {
      el.click();
      await new Promise((r) => setTimeout(r, 60 + i * 30));
    }
  });
  await ui.waitForTimeout(1200);
  const on = (await button.getAttribute('aria-checked')) === 'true';
  expect(await face.evaluate((el) => [el.classList.contains('lit'), el.classList.contains('dn')])).toEqual([
    on,
    false,
  ]);
  // Reduced motion: a still picture.
  await rpc(ui, 'protection.update', { enabled: true });
  await rpc(ui, 'config.update', { ui: { motion: 'reduced', powerStyle: 'hex' } });
  await ui.reload();
  await expect(face).toHaveClass(/\blit\b/);
  expect(await running()).toBe(0);
  await rpc(ui, 'config.update', { ui: { motion: 'full' } });
  expect(pageErrors(ui)).toEqual([]);
});
