import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * Request logger on Chromium Standard: the optional webRequest permission is
 * granted from the Logger section, then requests appear with what NoAd did:
 * a block by a bundled list (EasyList `/adserver.`, a static DNR rule), an
 * exception from a custom list (a dynamic rule) and a request no rule
 * matched. A rule is made from an entry, and the log exports to JSON and CSV.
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

  test('shows requests with their rules, makes a rule and exports', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html#logger');
    await waitReady(ui);
    await rpc(ui, 'lists.importCustom', {
      title: 'Logger test',
      text: '! Title: Logger test\n@@/adserver.ok.js$script\n',
    });
    // Chromium Standard asks for the (optional, warning-free) webRequest permission.
    await ui.getByTestId('logger-allow').click();
    await expect(ui.getByTestId('logger-allow')).toHaveCount(0);

    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    expect(await loadScript(page, `http://adserver.test:${port}/adserver.js`)).toBe('blocked');
    await expect.poll(() => loadScript(page, `http://adserver.test:${port}/adserver.ok.js`)).toBe('loaded');
    expect(await loadScript(page, `http://cdn.thirdparty.test:${port}/lib.js`)).toBe('loaded');

    const row = (url: string) => ui.locator('[data-testid="logger-table"] tr', { hasText: url });
    await expect(row('/adserver.js')).toHaveAttribute('data-outcome', 'blocked');
    await expect(row('/adserver.js')).toContainText('block:');
    await expect(row('/adserver.ok.js')).toHaveAttribute('data-outcome', 'allowed');
    await expect(row('/lib.js')).toHaveAttribute('data-outcome', 'passed');
    await expect(row(`news.test:${port}/`).filter({ hasText: 'main_frame' })).toHaveCount(1);

    await row('/adserver.js').click();
    const details = ui.getByTestId('logger-details');
    await expect(details.getByTestId('logger-detail-attribution')).toContainText('Observed');
    await expect(details).toContainText('easylist');

    // Make a rule from the third-party script and see it block.
    await row('/lib.js').click();
    await expect(ui.getByTestId('logger-rule')).toHaveValue('||cdn.thirdparty.test^');
    await ui.getByTestId('logger-save-rule').click();
    await expect(ui.getByText('Saved to My filters')).toBeVisible();
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['||cdn.thirdparty.test^'] });
    await expect.poll(() => loadScript(page, `http://cdn.thirdparty.test:${port}/lib.js?2`)).toBe('blocked');
    await expect(row('/lib.js?2')).toHaveAttribute('data-outcome', 'blocked');
    await expect(row('/lib.js?2')).toContainText('cdn.thirdparty.test');

    // Filter, then export what is shown.
    await ui.getByTestId('logger-outcome').selectOption('blocked');
    await expect(ui.locator('[data-testid="logger-table"] tbody tr[data-outcome="passed"]')).toHaveCount(0);
    const [csv] = await Promise.all([
      ui.waitForEvent('download'),
      ui.getByTestId('logger-export-csv').click(),
    ]);
    const text = readFileSync(await csv.path(), 'utf8');
    expect(text.split('\r\n')[0]).toBe(
      'time,tab,page,outcome,type,method,url,third_party,rule,list,line,attribution,note',
    );
    expect(text).toContain('/adserver.js');
    expect(text).not.toContain('/lib.js,'); // the passed request is filtered out
    const [json] = await Promise.all([
      ui.waitForEvent('download'),
      ui.getByTestId('logger-export-json').click(),
    ]);
    const doc = JSON.parse(readFileSync(await json.path(), 'utf8')) as {
      format: string;
      requests: { outcome: string }[];
    };
    expect(doc.format).toBe('noad-request-log');
    expect(doc.requests.every((r) => r.outcome === 'blocked')).toBe(true);
  });
});
