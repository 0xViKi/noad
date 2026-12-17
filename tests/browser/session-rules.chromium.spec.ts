import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from './fixtures.ts';
import { loadScript, rpc, waitReady } from './helpers.ts';

/**
 * Phase 9: temporary rules (DNR session rules, tier 1) win over the lists and
 * go away when removed; the simulator names them; developer diagnostics show
 * them and the debug log records a failed call.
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

  test('temporary allow/block, logger panel, simulator and diagnostics', async ({
    context,
    openExtensionPage,
  }) => {
    test.setTimeout(60_000);
    const ui = await openExtensionPage('dashboard.html#logger');
    await waitReady(ui);
    const page = await context.newPage();
    await page.goto(`http://news.test:${port}/`);
    const ad = `http://adserver.test:${port}/adserver.js`;
    const lib = `http://cdn.thirdparty.test:${port}/lib.js`;
    expect(await loadScript(page, ad)).toBe('blocked');
    expect(await loadScript(page, lib)).toBe('loaded');

    await rpc(ui, 'sessionRules.add', { filter: '@@||adserver.test^' });
    await rpc(ui, 'sessionRules.add', { filter: '||cdn.thirdparty.test^' });
    await expect.poll(() => loadScript(page, ad)).toBe('loaded');
    await expect.poll(() => loadScript(page, lib)).toBe('blocked');

    const sim = (await rpc(ui, 'rules.simulate', {
      request: { url: ad, type: 'script', initiator: `http://news.test:${port}/` },
    })) as { before: { kind: string; text: string } | null };
    expect(sim.before).toEqual({
      kind: 'temporary',
      text: 'Temporary rule @@||adserver.test^ (until the browser closes): the request is allowed.',
    });

    await ui.getByTestId('logger-allow').click();
    const panel = ui.getByTestId('temp-rules');
    await expect(panel.locator('li')).toHaveCount(2);
    await panel.getByRole('button', { name: 'Remove ||cdn.thirdparty.test^' }).click();
    await expect(panel.locator('li')).toHaveCount(1);
    await expect.poll(() => loadScript(page, lib)).toBe('loaded');
    expect(await loadScript(page, ad)).toBe('loaded');

    // A refused rule is an error the debug log keeps.
    await expect(rpc(ui, 'sessionRules.add', { filter: 'example.com##.ad' })).rejects.toThrow(
      'Temporary rules are network rules',
    );
    await ui.goto(ui.url().replace(/#.*$/, '#diagnostics'));
    await waitReady(ui);
    await expect(ui.getByTestId('dev-engine')).toContainText('Temporary rules1');
    await expect(ui.getByTestId('dev-engine')).toContainText('1 session rules');
    await expect(ui.getByTestId('dev-log')).toContainText('rpc:sessionRules.add');
    await ui.getByText('Show the stored settings').click();
    await expect(ui.getByTestId('config-inspector')).toContainText('"schemaVersion"');

    await rpc(ui, 'sessionRules.clear');
    await expect.poll(() => loadScript(page, ad)).toBe('blocked');
  });
});
