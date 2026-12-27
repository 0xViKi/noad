import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 8 exit: axe accessibility checks (WCAG 2.x A/AA rules) on the popup,
 * onboarding, the blocked page and every dashboard section, in the dark,
 * light and high-contrast themes. No serious or critical violations are allowed.
 */
const SECTIONS = [
  'overview',
  'statistics',
  'privacy',
  'logger',
  'lists',
  'domains',
  'hiding',
  'rules',
  'sites',
  'profiles',
  'security',
  'dns',
  'reader',
  'performance',
  'activity',
  'import-export',
  'appearance',
  'settings',
  'diagnostics',
  'about',
] as const;

const message = (id: number, host: string, fresh: boolean, detail: object) => ({
  id,
  at: Date.now() - id * 200_000,
  tabId: 1,
  host,
  private: id === 1,
  fresh,
  count: 1,
  waiting: id === 1,
  detail,
});
const SAMPLE_MESSAGES = [
  message(1, 'login-pay.example', true, {
    kind: 'page',
    danger: true,
    url: 'http://login-pay.example/verify/account?id=1234567890&next=/a/long/path/to/a/page',
    reason: { kind: 'filter', text: '||login-pay.example^', listId: 'urlhaus', line: 12, inferred: false },
  }),
  message(2, 'popads.example', true, {
    kind: 'popup',
    url: 'https://popads.example/x',
    why: 'EasyList: ||popads.example^$popup',
    opener: 'video.example',
  }),
  message(3, 'paypa1.example', false, {
    kind: 'password',
    check: 'lookalike',
    site: 'paypa1.example',
    imitates: 'paypal.com',
  }),
  message(4, 'shop.example', false, { kind: 'password', check: 'new', site: 'shop.example', imitates: null }),
];

type Finding = { page: string; id: string; impact: string; help: string; targets: string[] };

async function scan(page: Page, name: string): Promise<Finding[]> {
  // No colour transitions mid-scan (a theme or selection change would read as low contrast).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return r.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      page: name,
      id: v.id,
      impact: v.impact ?? '',
      help: v.help,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
    }));
}

for (const theme of ['dark', 'light', 'contrast'] as const) {
  test(`no serious accessibility violations (${theme} theme)`, async ({ openExtensionPage }) => {
    test.setTimeout(180_000);
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    await rpc(ui, 'config.update', { ui: { theme, mode: 'advanced' } });
    const findings: Finding[] = [];

    for (const id of SECTIONS) {
      await ui.goto(ui.url().replace(/#.*$/, '') + `#${id}`);
      await expect(ui.locator(`main#${id}`)).toBeVisible();
      // Lazy sections: wait for their content (a heading) before scanning.
      await expect(ui.locator('main h1, main h2').first()).toBeVisible();
      await ui.waitForTimeout(300);
      findings.push(...(await scan(ui, `dashboard#${id}`)));
    }
    // The command palette, open.
    await ui.keyboard.press('Control+k');
    await expect(ui.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
    await ui.getByRole('option').first().waitFor();
    findings.push(...(await scan(ui, 'command palette')));

    const popup = await openExtensionPage('popup.html');
    await expect(popup.getByTestId('protection-status')).toBeVisible();
    findings.push(...(await scan(popup, 'popup')));
    await popup.getByTestId('popup-bell').or(popup.getByTestId('popup-tab-messages')).click();
    await expect(popup.getByTestId('messages-none')).toBeVisible();
    findings.push(...(await scan(popup, 'popup messages, none')));
    // Every kind of message, the first one open.
    await popup.addInitScript((list) => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = ((m: { method?: string }) =>
        m.method === 'messages.list'
          ? Promise.resolve({ ok: true, result: list })
          : send<unknown, unknown>(m)) as never;
    }, SAMPLE_MESSAGES);
    await popup.reload();
    await popup.getByTestId('popup-bell').or(popup.getByTestId('popup-tab-messages')).click();
    await popup.getByTestId('message').first().getByRole('button').first().click();
    await expect(popup.getByTestId('message-more')).toBeVisible();
    findings.push(...(await scan(popup, 'popup messages')));

    const onboarding = await openExtensionPage('onboarding.html');
    for (const step of [1, 2, 3, 4, 5]) {
      await onboarding
        .getByTestId('setup-steps')
        .getByRole('button')
        .nth(step - 1)
        .click();
      await expect(onboarding.getByTestId(`setup-step-${step}`).locator('h1')).toBeVisible();
      findings.push(...(await scan(onboarding, `setup step ${step}`)));
    }
    await onboarding.getByTestId('finish').click();
    await expect(onboarding.getByTestId('tour')).toBeVisible();
    await onboarding.waitForTimeout(300);
    findings.push(...(await scan(onboarding, 'tour')));
    await onboarding.keyboard.press('Escape');

    const blocked = await openExtensionPage('blocked.html');
    await expect(blocked.locator('h1').first()).toBeVisible();
    findings.push(...(await scan(blocked, 'blocked page')));

    if (findings.length > 0) console.log(JSON.stringify(findings, null, 1));
    expect(findings).toEqual([]);
  });
}
