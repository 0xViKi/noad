import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { ListsOverview, ListUpdateSummary, RuleBudget } from '../../packages/shared-types/src/index.ts';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * List updates on Chromium Standard, through the real update pipeline and
 * real DNR: the downloaded version is enforced as a delta against the bundled
 * static ruleset (removed rules disabled, new rules added as dynamic rules).
 * The list server is Playwright's router, so nothing leaves the machine.
 */
const EASYLIST_URL = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt';
const BUNDLED = readFileSync(
  fileURLToPath(new URL('../../apps/extension/lists/easylist.txt', import.meta.url)),
  'utf8',
);
/** The only EasyList rule that blocks http://adserver.test/ads.js (checked below). */
const ADSERVER_RULE = '/adserver.$~stylesheet,~xmlhttprequest,domain=~konograma.com';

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

const AD = () => `http://adserver.test:${port}/ads.js`;
const FRESH = () => `http://freshads.test:${port}/x.js`;
const CUSTOM = () => `http://customads.test:${port}/x.js`;

test.describe('Chromium Standard: list updates', () => {
  test('update, failed update, rollback and the rule budget', async ({ context, openExtensionPage }) => {
    let served = BUNDLED.split('\n')
      .filter((l) => l !== ADSERVER_RULE)
      .concat('||freshads.test^', '')
      .join('\n');
    await context.route(EASYLIST_URL, (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: served }),
    );
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, AD())).toBe('blocked');
    expect(await loadScript(page, FRESH())).toBe('loaded');

    const before = (await rpc(ui, 'lists.get')) as ListsOverview;
    const bundled = before.lists.find((l) => l.id === 'easylist')!;
    expect(bundled.active?.source).toBe('bundled');

    // A good update: the removed rule stops blocking, the new one starts.
    const updated = (await rpc(ui, 'lists.update', { ids: ['easylist'] })) as ListUpdateSummary;
    expect(updated.results).toEqual([{ id: 'easylist', outcome: 'updated', problems: [] }]);
    const row = updated.overview.lists.find((l) => l.id === 'easylist')!;
    expect(row.active?.source).toBe('download');
    expect(row.canRollback).toBe(true);
    expect(await loadScript(page, `${AD()}?2`)).toBe('loaded');
    expect(await loadScript(page, `${FRESH()}?2`)).toBe('blocked');

    // The budget meter counts what the browser holds.
    const budget = (await rpc(ui, 'lists.budget')) as RuleBudget;
    const live = await ui.evaluate(async () => ({
      dynamic: (await chrome.declarativeNetRequest.getDynamicRules()).length,
      disabled: (await chrome.declarativeNetRequest.getDisabledRuleIds({ rulesetId: 'easylist' })).length,
    }));
    expect(budget.used.dynamic).toBe(live.dynamic);
    expect(budget.used.disabledStatic).toBe(live.disabled);
    expect(live.disabled).toBeGreaterThan(0);
    const report = budget.lists.find((l) => l.listId === 'easylist')!;
    expect(report.added).toBeGreaterThan(0);
    expect(report.dropped).toBe(0);
    expect(report.disabled).toBe(live.disabled);

    // A broken download (an HTML page) is refused; the current version stays.
    served = '<!doctype html><html><body>Not found</body></html>';
    const failed = (await rpc(ui, 'lists.update', { ids: ['easylist'] })) as ListUpdateSummary;
    expect(failed.results[0]?.outcome).toBe('failed');
    expect(failed.results[0]?.problems[0]?.code).toBe('not-a-list-html');
    expect(failed.overview.lists.find((l) => l.id === 'easylist')?.active?.sha256).toBe(row.active?.sha256);
    expect(await loadScript(page, `${FRESH()}?3`)).toBe('blocked');

    // Rollback returns to the bundled version and its static rules.
    const rolled = (await rpc(ui, 'lists.rollback', { id: 'easylist' })) as ListsOverview;
    expect(rolled.lists.find((l) => l.id === 'easylist')?.active?.source).toBe('bundled');
    expect(await loadScript(page, `${AD()}?4`)).toBe('blocked');
    expect(await loadScript(page, `${FRESH()}?4`)).toBe('loaded');
    const after = await ui.evaluate(async () => ({
      dynamic: (await chrome.declarativeNetRequest.getDynamicRules()).length,
      disabled: (await chrome.declarativeNetRequest.getDisabledRuleIds({ rulesetId: 'easylist' })).length,
    }));
    expect(after).toEqual({ dynamic: 0, disabled: 0 });
  });

  test('a custom list imported from a file is enforced and removable', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, CUSTOM())).toBe('loaded');

    const imported = (await rpc(ui, 'lists.importCustom', {
      title: 'My rules',
      text: '! Title: My rules\n||customads.test^\n',
    })) as ListUpdateSummary;
    expect(imported.results[0]?.outcome).toBe('updated');
    const custom = imported.overview.lists.find((l) => l.kind === 'custom')!;
    expect(custom).toMatchObject({ title: 'My rules', inUse: true });
    expect(await loadScript(page, `${CUSTOM()}?2`)).toBe('blocked');

    // Blocks by a list's added (dynamic) rules count like any other.
    await page.bringToFront();
    const tabId = await ui.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return tab!.id!;
    });
    await expect
      .poll(async () => {
        const s = (await rpc(ui, 'stats.summary', { tabId })) as { page: Record<string, number> };
        return Object.values(s.page).reduce((a, b) => a + b, 0);
      })
      .toBe(1);

    await rpc(ui, 'lists.removeCustom', { id: custom.id });
    expect(await loadScript(page, `${CUSTOM()}?3`)).toBe('loaded');
  });
});
