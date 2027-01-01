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

/**
 * Blank frames, as ad scripts make them: written with document.write, filled
 * with DOM calls, srcdoc, sandboxed srcdoc, and one inside another.
 */
const AD =
  '<div class="spec-ad">ad</div><div class="noad-low-ad">low</div><div class="card">Sponsored</div><b>text</b>';
const BLANK = `<!doctype html><title>blank</title><body>
<iframe id="written"></iframe><iframe id="filled"></iframe>
<iframe id="srcdoc" srcdoc='${AD}'></iframe><iframe id="sandboxed" sandbox srcdoc='${AD}'></iframe>
<iframe id="nested"></iframe>
<script>
const ad = ${JSON.stringify(AD)};
const d = written.contentDocument;
d.open(); d.write('<!doctype html><body>' + ad); d.close();
setTimeout(() => { filled.contentDocument.body.innerHTML = ad; }, 300);
const inner = nested.contentDocument.createElement('iframe');
nested.contentDocument.body.append(inner);
inner.contentDocument.open(); inner.contentDocument.write(ad); inner.contentDocument.close();
</script></body>`;

let server: Server;
let port = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const body = req.url === '/frame' ? FRAME : req.url === '/blank' ? BLANK : PAGE;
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

test('R-0013: hides elements in blank, written and srcdoc frames, with the rules of their page', async ({
  context,
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('popup.html');
  await waitReady(ui);
  await rpc(ui, 'lists.importCustom', { title: 'Cosmetic test', text: RULES });
  const page = await context.newPage();
  await page.goto(`http://cosmetic.test:${port}/blank`);
  await page.bringToFront();
  const inFrame = (id: string, sel: string) => {
    const f = page.frameLocator(`#${id}`);
    return (id === 'nested' ? f.frameLocator('iframe') : f).locator(sel);
  };
  const ids = ['written', 'filled', 'srcdoc', 'sandboxed', 'nested'];
  for (const id of ids) {
    for (const sel of ['.spec-ad', '.noad-low-ad', '.card'])
      await expect(inFrame(id, sel), `${id} ${sel}`).toBeHidden();
    await expect(inFrame(id, 'b'), id).toBeVisible();
  }
  // Paused site: its blank frames too.
  await rpc(ui, 'protection.pauseSite', { hostname: 'cosmetic.test', paused: true });
  await page.reload();
  await page.waitForTimeout(600);
  for (const id of ids) await expect(inFrame(id, '.spec-ad'), id).toBeVisible();
});
