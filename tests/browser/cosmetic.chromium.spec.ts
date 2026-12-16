import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Cosmetic filtering in a real page: stylesheets injected by the background,
 * low-generic rules found by the surveyor, procedural filters evaluated by
 * the content script (also on content added later and in frames), exceptions,
 * false positives and site pause. Rules come from a custom list plus the
 * bundled EasyList (`##.ad--300x250`).
 */
test.use({ allSites: true });

const PAGE = `<!doctype html><title>cosmetic</title>
<style>.red { color: rgb(255, 0, 0) } .stuck { position: fixed }</style>
<div id="specific" class="spec-ad">specific</div>
<div id="easylist" class="ad--300x250">easylist generic</div>
<div id="low" class="noad-low-ad">low generic</div>
<div id="high" data-noad-high="1">high generic</div>
<div id="kept" class="keep-ad">excepted</div>
<div class="card" id="sponsored">Sponsored post</div>
<div class="card" id="normal">Ordinary post</div>
<div class="wrapper" id="wrapper"><span><i class="inner-ad">x</i></span></div>
<div class="stuck" id="stuck">sticky</div>
<div class="gone" id="gone">removed</div>
<p class="red" id="red">red text</p>
<section data-x="1" id="xp">xpath</section>
<iframe id="frame" src="/frame"></iframe>`;

const FRAME = `<!doctype html><div id="in-frame" class="spec-ad">in frame</div>
<div id="frame-card" class="card">Sponsored in frame</div>`;

const RULES = [
  '! Title: Cosmetic test rules',
  'cosmetic.test##.spec-ad',
  '##.noad-low-ad',
  '##div[data-noad-high]',
  '##.keep-ad',
  'cosmetic.test#@#.keep-ad',
  'cosmetic.test##.card:has-text(Sponsored)',
  'cosmetic.test##.card:has-text(/promoted/i)',
  'cosmetic.test##.inner-ad:upward(.wrapper)',
  'cosmetic.test##.stuck:style(position: static !important)',
  'cosmetic.test##.gone:remove()',
  'cosmetic.test##p:matches-css(color: rgb(255, 0, 0))',
  'cosmetic.test##:xpath(//section[@data-x="1"])',
].join('\n');

let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const body = req.url === '/frame' ? FRAME : PAGE;
    res.writeHead(200, { 'content-type': 'text/html' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function display(page: Page, id: string, frame = false): Promise<string | null> {
  const target = frame ? page.frameLocator('#frame') : page;
  const loc = target.locator(`#${id}`);
  if ((await loc.count()) === 0) return null; // removed
  return loc.evaluate((el) => getComputedStyle(el).display);
}

test('hides elements with specific, generic and procedural rules', async ({ context, openExtensionPage }) => {
  const ui = await openExtensionPage('popup.html');
  await waitReady(ui);
  await rpc(ui, 'lists.importCustom', { title: 'Cosmetic test', text: RULES });

  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://cosmetic.test:${port}/`);

  for (const id of ['specific', 'easylist', 'low', 'high', 'sponsored', 'wrapper', 'red', 'xp']) {
    await expect.poll(() => display(page, id), { message: id }).toBe('none');
  }
  await expect.poll(() => display(page, 'gone')).toBeNull();
  await expect
    .poll(() => page.locator('#stuck').evaluate((el) => getComputedStyle(el).position))
    .toBe('static');
  // Exceptions and false positives stay visible.
  expect(await display(page, 'kept')).toBe('block');
  expect(await display(page, 'normal')).toBe('block');
  // Frames get the same rules.
  await expect.poll(() => display(page, 'in-frame', true)).toBe('none');
  await expect.poll(() => display(page, 'frame-card', true)).toBe('none');

  // Content added later: procedural filters and the surveyor follow the DOM.
  await page.evaluate(() => {
    const promo = document.createElement('div');
    promo.className = 'card';
    promo.id = 'late';
    promo.textContent = 'PROMOTED content';
    const low = document.createElement('div');
    low.id = 'late-low';
    low.className = 'noad-low-ad';
    document.body.append(promo, low);
    // An element that stops matching is shown again.
    document.getElementById('sponsored')!.textContent = 'Ordinary now';
  });
  await expect.poll(() => display(page, 'late')).toBe('none');
  await expect.poll(() => display(page, 'late-low')).toBe('none');
  await expect.poll(() => display(page, 'sponsored')).toBe('block');

  // The page cannot see the hiding stylesheet (user origin, not in the DOM).
  const sheets = await page.evaluate(() => document.styleSheets.length);
  expect(sheets).toBe(1);
  expect(errors).toEqual([]);

  // Paused site: nothing is hidden after a reload.
  await rpc(ui, 'protection.pauseSite', { hostname: 'cosmetic.test', paused: true });
  await page.reload();
  await page.waitForTimeout(300);
  for (const id of ['specific', 'easylist', 'sponsored']) expect(await display(page, id)).toBe('block');
  await rpc(ui, 'protection.pauseSite', { hostname: 'cosmetic.test', paused: false });
  await page.reload();
  await expect.poll(() => display(page, 'specific')).toBe('none');

  // Global switch off.
  await rpc(ui, 'protection.update', { enabled: false });
  await page.reload();
  await page.waitForTimeout(300);
  expect(await display(page, 'specific')).toBe('block');
});
