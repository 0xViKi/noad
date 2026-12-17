import type { Page } from '@playwright/test';
import { expect, pageErrors, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 9 rule editor: checks while typing (the same checks as a save),
 * explanations, groups, save with normalization, versions, and the simulator
 * with unsaved rules.
 */
async function setText(ui: Page, text: string) {
  const content = ui.getByTestId('rules-editor').locator('.cm-content');
  await content.click();
  await ui.keyboard.press('ControlOrMeta+a');
  await ui.keyboard.insertText(text);
}

const editorText = (ui: Page) =>
  ui
    .getByTestId('rules-editor')
    .locator('.cm-line')
    .evaluateAll((lines) => lines.map((l) => l.textContent ?? '').join('\n'));

test.describe('Rules editor', () => {
  test('lint, explain, groups, save, versions and the simulator', async ({ openExtensionPage }) => {
    test.setTimeout(60_000);
    const ui = await openExtensionPage('dashboard.html#rules');
    await waitReady(ui);
    await rpc(ui, 'myFilters.addRule', { filter: '||seed.example^' });
    await ui.reload();
    await waitReady(ui);
    await expect(ui.getByTestId('editor-status')).toHaveText('Saved');
    expect(await editorText(ui)).toBe('||seed.example^');
    const save = ui.getByRole('button', { name: 'Save', exact: true });

    // A scriptlet rule is an error: Save is off, the problem names the line.
    await setText(ui, '! mine\nexample.com##+js(set-constant, a, 1)');
    await expect(ui.getByTestId('rule-problems')).toContainText(
      'Line 2: Scriptlet rules run only from trusted lists, not from My filters.',
    );
    await expect(ui.getByTestId('editor-status')).toContainText('1 error');
    await expect(save).toBeDisabled();

    // Warnings (duplicate, spaces) do not stop a save.
    await setText(ui, '!## Ads\n||ads.example^\n  example.com##.banner\n||ads.example^');
    await expect(ui.getByTestId('editor-status')).toContainText('Unsaved changes · 2 warnings');
    await expect(ui.getByTestId('rule-problems')).toContainText('Line 4: The same rule is on line 2.');
    await expect(ui.getByRole('navigation', { name: 'Groups' }).getByRole('button')).toHaveText(['Ads']);

    // The rule at the cursor in words.
    await ui
      .getByTestId('rule-problems')
      .getByRole('button', { name: /^Line 4/ })
      .click();
    await expect(ui.getByTestId('rule-explanation')).toContainText(
      'Blocks requests to ads.example and its subdomains.',
    );

    await setText(ui, '!## Ads\n||ads.example^\n  example.com##.banner');
    await save.click();
    await expect(ui.getByRole('status')).toHaveText('Saved 2 rules.');
    await expect(ui.getByTestId('editor-status')).toHaveText('Saved');
    expect(await editorText(ui)).toBe('!## Ads\n||ads.example^\nexample.com##.banner');
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['||ads.example^', 'example.com##.banner'] });
    await expect(ui.getByTestId('rule-versions').locator('li')).toHaveCount(1);

    // Simulator: the saved rule decides; an unsaved exception is tested without saving.
    await ui.getByLabel('Request address').fill('https://ads.example/x.js');
    await ui.getByLabel('Type', { exact: true }).selectOption('script');
    await ui.getByRole('button', { name: 'Test', exact: true }).click();
    const verdict = ui.getByTestId('verdict-chromium-standard');
    await expect(verdict).toContainText('Blocked');
    await expect(verdict).toContainText('in custom-myfilters, priority 5000');
    await expect(verdict).toContainText('answer from the browser');

    await ui.getByTestId('rules-editor').locator('.cm-content').click();
    await ui.keyboard.press('ControlOrMeta+End');
    await ui.keyboard.insertText('\n@@||ads.example^$script');
    await expect(ui.getByText('Include unsaved rules (1)')).toBeVisible();
    await ui.getByRole('button', { name: 'Test', exact: true }).click();
    await expect(verdict).toContainText('Allowed');
    await expect(verdict).toContainText('in your unsaved rules, priority 6000');
    await expect(verdict).toContainText('NoAd model of the browser');
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['||ads.example^', 'example.com##.banner'] });

    // Undo and redo, then an earlier version back into the editor.
    await ui.getByRole('button', { name: 'Undo' }).click();
    await expect(ui.getByTestId('editor-status')).toHaveText('Saved');
    await ui.getByRole('button', { name: 'Redo' }).click();
    await expect(ui.getByTestId('editor-status')).toHaveText('Unsaved changes');
    await ui.getByRole('button', { name: 'Open in editor' }).click();
    expect(await editorText(ui)).toBe('||seed.example^');
    await ui.getByRole('button', { name: 'Revert' }).click();
    expect(await editorText(ui)).toBe('!## Ads\n||ads.example^\nexample.com##.banner');
    await expect(ui.getByTestId('editor-status')).toHaveText('Saved');
    expect(pageErrors(ui)).toEqual([]);
  });
});
