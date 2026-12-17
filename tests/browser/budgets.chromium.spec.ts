import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { waitReady } from './helpers.ts';

/**
 * Phase 8 exit: UI budgets, from navigation start to the page's first
 * meaningful render (`noad-ready` mark: state and data on screen).
 * Popup < 150 ms, dashboard < 600 ms; median of 5 loads after one warm-up.
 */
const ready = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const check = () => {
          const m = performance.getEntriesByName('noad-ready')[0];
          if (m) resolve(m.startTime);
          else setTimeout(check, 10);
        };
        check();
      }),
  );

async function measure(page: Page, url: string, runs = 5): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i <= runs; i++) {
    await page.goto(url);
    const ms = await ready(page);
    if (i > 0) out.push(Math.round(ms));
  }
  return out.sort((a, b) => a - b);
}

test('popup and dashboard first meaningful render within budget', async ({ openExtensionPage }) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const base = ui.url().replace(/#.*$/, '');

  const popup = await measure(ui, base.replace('dashboard.html', 'popup.html'));
  const dashboard = await measure(ui, base);
  console.log(`popup first meaningful render (ms): ${popup.join(', ')}`);
  console.log(`dashboard first meaningful render (ms): ${dashboard.join(', ')}`);

  // Lazily loaded sections: time to the section's content, reported (Statistics is the heaviest).
  const stats: number[] = [];
  for (let i = 0; i < 3; i++) {
    await ui.goto(`${base}#statistics`);
    await expect(ui.getByTestId('stats-share')).toBeVisible();
    stats.push(Math.round(await ui.evaluate(() => performance.now())));
  }
  console.log(`dashboard#statistics content shown (ms, upper bound): ${stats.join(', ')}`);

  expect(popup[2]).toBeLessThan(150);
  expect(dashboard[2]).toBeLessThan(600);
});
