import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * uBlock Origin's scriptlets and redirect resources in a real page: a
 * scriptlet changes what the page's own inline script sees, a `$redirect`
 * serves the bundled stand-in instead of the server's file, and without
 * site access the same redirect rule still blocks.
 */

const PAGE = `<!doctype html><title>scriptlets</title>
<script>
  window.seen = String(window.noadProbe);
  window.adEvent = 'none';
</script>
<script src="/ad.js" onload="window.adEvent = 'load'" onerror="window.adEvent = 'error'"></script>
<p id="ok">page</p>`;

const AD_JS = 'window.servedByServer = true;';

const RULES = [
  '! Title: Scriptlet test rules',
  'scriptlet.test##+js(set-constant, noadProbe, 42)',
  'scriptlet.test##+js(trusted-set-constant, noadTrusted, 1)',
  '/ad.js^$script,redirect=noop.js,domain=scriptlet.test',
].join('\n');

let server: Server;
let port = 0;
let adHits = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/ad.js') {
      adHits++;
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(AD_JS);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const read = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return {
      seen: w['seen'],
      trusted: w['noadTrusted'],
      adEvent: w['adEvent'],
      served: w['servedByServer'] === true,
      // The registry key is gone once every call has run.
      keys: Object.getOwnPropertyNames(window).filter((k) => k.startsWith('__noad_')),
    };
  });

const load = async (page: Page) => {
  await page.goto(`http://scriptlet.test:${port}/`);
  await expect.poll(async () => (await read(page)).adEvent).not.toBe('none');
  return read(page);
};

test.describe('with all-sites access and user scripts allowed', () => {
  test.use({ allSites: true, userScripts: true });

  test('runs scriptlets before page scripts and serves redirect resources', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    await rpc(ui, 'lists.importCustom', { title: 'Scriptlet test', text: RULES });

    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The new list's scripts are registered shortly after the import.
    await expect.poll(async () => (await load(page)).seen, { timeout: 20_000 }).toBe('42');
    adHits = 0;
    for (let i = 0; i < 5; i++) {
      const r = await load(page);
      // Before the page's first inline script, every time.
      expect(r.seen).toBe('42');
      // A custom list may not use trusted scriptlets.
      expect(r.trusted).toBeUndefined();
      // noop.js loaded in place of the server's file.
      expect(r.adEvent).toBe('load');
      expect(r.served).toBe(false);
      expect(r.keys).toEqual([]);
    }
    expect(adHits).toBe(0);
    expect(errors).toEqual([]);
    const worker = context.serviceWorkers()[0]!;
    const ids = await worker.evaluate(async () => (await chrome.userScripts.getScripts()).map((s) => s.id));
    expect(ids.some((id) => id.startsWith('noad-') && id.endsWith('-set-constant.js'))).toBe(true);
    // One pattern per domain: an exact `*://d/*` beside `*://*.d/*` made each update take 5 s, not 1 s.
    const exact = await worker.evaluate(async () =>
      (await chrome.userScripts.getScripts())
        .flatMap((s) => s.matches ?? [])
        .filter((m) => !m.startsWith('*://*.') && !/^\*:\/\/[\d.]+\//.test(m)),
    );
    expect(exact).toEqual([]);

    // Paused site: neither runs.
    await rpc(ui, 'protection.pauseSite', { hostname: 'scriptlet.test', paused: true });
    const t0 = Date.now();
    await expect.poll(async () => (await load(page)).served).toBe(true);
    // Page loads wait while Chromium re-registers the scriptlets (was about 5 s).
    expect(Date.now() - t0).toBeLessThan(3500);
    expect((await read(page)).seen).toBe('undefined');
    await rpc(ui, 'protection.pauseSite', { hostname: 'scriptlet.test', paused: false });

    // A mode change: each register call makes Chromium rebuild its index of
    // every pattern (seconds) while page loads wait, so NoAd makes one call,
    // for the changed registrations only, and never one call per script.
    await worker.evaluate(() => {
      const g = globalThis as unknown as { __noadCalls: string[][] };
      g.__noadCalls = [];
      const us = chrome.userScripts;
      const register = us.register.bind(us);
      us.register = (scripts: chrome.userScripts.RegisteredUserScript[]) => {
        g.__noadCalls.push(scripts.map((s) => s.id));
        return register(scripts);
      };
    });
    const before = new Set(
      await worker.evaluate(async () => (await chrome.userScripts.getScripts()).map((s) => s.id)),
    );
    for (const mode of ['aggressive', 'medium'] as const) {
      await rpc(ui, 'protection.update', { mode });
      const t1 = Date.now();
      await expect.poll(async () => (await load(page)).seen).toBe('42');
      expect(Date.now() - t1).toBeLessThan(3500);
    }
    const calls = await worker.evaluate(
      () => (globalThis as unknown as { __noadCalls: string[][] }).__noadCalls,
    );
    expect(calls.length).toBeLessThanOrEqual(2);
    // Registrations that did not change were not registered again.
    const after = await worker.evaluate(async () => (await chrome.userScripts.getScripts()).map((s) => s.id));
    const kept = after.filter((id) => before.has(id));
    expect(kept.length).toBeGreaterThan(0);
    expect(calls.flat().filter((id) => kept.includes(id)).length).toBeLessThan(after.length);
  });
});

test.describe('with all-sites access, user scripts not allowed', () => {
  test.use({ allSites: true });

  test('injects scriptlets when the frame commits', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    await rpc(ui, 'lists.importCustom', { title: 'Scriptlet test', text: RULES });
    const page = await context.newPage();
    // Too late for the inline script (hence user scripts), but it runs.
    await expect
      .poll(async () => {
        await load(page);
        return page.evaluate(() => (window as unknown as Record<string, unknown>)['noadProbe']);
      })
      .toBe(42);
    expect((await read(page)).keys).toEqual([]);
  });
});

test.describe('without site access', () => {
  test('a redirect rule still blocks the request', async ({ context, openExtensionPage }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    await rpc(ui, 'lists.importCustom', { title: 'Scriptlet test', text: RULES });
    // Only the block: the redirect needs all-sites access.
    const dynamic = await ui.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    expect(dynamic.filter((r) => r.condition.urlFilter === '/ad.js^').map((r) => r.action.type)).toEqual([
      'block',
    ]);

    const page = await context.newPage();
    adHits = 0;
    const r = await load(page);
    expect(r.adEvent).toBe('error');
    expect(r.served).toBe(false);
    expect(adHits).toBe(0);
    // No site access: no scriptlets.
    expect(r.seen).toBe('undefined');
  });
});
