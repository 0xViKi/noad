import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, pageErrors, test } from './fixtures.ts';
import { clickTool, rpc, toolPart, waitReady } from './helpers.ts';

/**
 * Hiding elements: Snooze (`zapper`: until the page loads again, with
 * scroll unlock), Banish (`picker`): its Preview button and "All sites" scope, the popup Hide tab, the
 * Dashboard Hiding section, and per-site annoyance kinds.
 */

const STORY = `<article><h1>Story</h1>${'<p>Some real text for the story. '.repeat(60)}</p></article>`;
const PAGES: Record<string, string> = {
  '/': `<!doctype html><title>hide</title><body>
<div id="promo" class="promo" style="height:60px;background:#fc0">Promo</div>
<div id="side" style="height:40px;background:#0cf">Side box</div>${STORY}
<script src="/lib.js?from=cdn"></script></body>`,
  // Alike cards with no name of their own, and an element 11 levels deep with no names at all.
  '/alike': `<!doctype html><title>alike</title><body style="margin:0">
<div id="content">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="card" style="height:40px">Card ${n}</div>`).join('')}</div>
${'<div>'.repeat(11)}<p style="height:40px;margin:0">Deep 1</p><p style="height:40px;margin:0">Deep 2</p>${'</div>'.repeat(11)}
${STORY}</body>`,
  // Scroll locks that come back: a script locks the page again all the time.
  '/relock': `<!doctype html><title>relock</title><body style="overflow:hidden">${STORY}${STORY}
<script>setInterval(() => { document.body.style.overflow = 'hidden'; }, 50);
new MutationObserver(() => { document.documentElement.className = 'locked'; }).observe(document.documentElement, { attributes: true });
</script></body>`,
  // The page scrolls, but a script refuses the mouse wheel.
  '/wheel': `<!doctype html><title>wheel</title><body>${STORY}${STORY}
<script>addEventListener('wheel', (e) => e.preventDefault(), { passive: false });</script></body>`,
  // The lock is on the app's own box, not on the page.
  '/inner': `<!doctype html><title>inner</title><style>html,body{margin:0;height:100%}#app{height:100vh;overflow:hidden}</style>
<body><div id="app">${STORY}${STORY}</div></body>`,
  // A modal that locks scrolling with a full-window backdrop.
  '/locked': `<!doctype html><title>locked</title>
<body style="overflow:hidden">
<div id="backdrop" style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:10"></div>
<div id="modal" style="position:fixed;top:30%;left:30%;width:300px;height:120px;background:#fff;z-index:11">Subscribe now</div>
${STORY}</body>`,
  '/annoy': `<!doctype html><title>annoy</title><body style="margin:0">
<header id="bar" style="position:fixed;top:0;left:0;right:0;height:48px;background:#333;color:#fff">Site header</header>
<div id="intercom-container" style="position:fixed;right:10px;bottom:10px;width:60px;height:60px;background:#06f"></div>
<div id="news" style="position:fixed;top:20%;left:20%;width:400px;height:200px;background:#fff;border:1px solid">
  <p>Join our newsletter for 10% off</p><input type="email" name="email"><button>Sign up</button></div>
<div id="float" style="position:fixed;right:10px;bottom:100px;width:240px;height:135px"><video width="240" height="135"></video></div>
<div style="height:60px"></div>${STORY}</body>`,
  // An age-check cover like AgeVerif's: added late at the highest z-index, shown again
  // (inline !important) and added again by its script, the page blurred and locked under it,
  // and a click blocker on window registered before NoAd's tools start.
  '/agegate': `<!doctype html><title>age</title>
<body style="overflow:hidden;margin:0">
<div id="content" style="filter:blur(10px)">${STORY}</div>
<script>
window.blocked = 0;
for (const t of ['click', 'mousedown', 'pointerdown']) {
  window.addEventListener(t, (e) => { window.blocked++; e.stopImmediatePropagation(); e.preventDefault(); }, true);
}
function cover() {
  const o = document.createElement('div');
  o.id = 'overlay';
  o.style.cssText = 'display:flex;justify-content:center;align-items:center;position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.85);backdrop-filter:blur(10px)';
  o.innerHTML = '<div style="width:320px;background:#fff;border-radius:12px;padding:24px;text-align:center"><h1>Verify your age</h1><button>Start</button></div>';
  document.body.append(o);
}
setTimeout(() => {
  cover();
  setInterval(() => {
    const o = document.getElementById('overlay');
    if (!o) cover();
    else o.style.setProperty('display', 'flex', 'important');
  }, 100);
}, 150);
</script></body>`,
};

let server: Server;
let port = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/lib.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.libLoaded = true;');
      return;
    }
    const body = PAGES[req.url ?? '/'];
    if (body === undefined) res.writeHead(404).end();
    else res.writeHead(200, { 'content-type': 'text/html' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function tabIdOf(ui: Page, url: string): Promise<number> {
  return ui.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === u)!.id!;
  }, url);
}

async function clickAt(page: Page, selector: string) {
  // A reload can restore a scroll position with the element out of view.
  await page.locator(selector).scrollIntoViewIfNeeded();
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test.describe('with all-sites access', () => {
  test.use({ allSites: true });

  test('Snooze hides until the page loads again, undoes and keeps', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://zap.test:${port}/`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'zapper.start', { tabId });
    await expect(page.locator('noad-zapper')).toHaveCount(1);
    // The toolbar is in a closed shadow root.
    expect(await page.evaluate(() => document.querySelector('noad-zapper')?.shadowRoot ?? null)).toBeNull();

    // The page never sees the click that zaps.
    await page.evaluate(() => {
      (window as unknown as { clicks: number }).clicks = 0;
      document.addEventListener('click', () => (window as unknown as { clicks: number }).clicks++);
    });
    await clickAt(page, '#promo');
    await expect(page.locator('#promo')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(0);
    await expect
      .poll(() => rpc(ui, 'hiding.temp', { tabId }))
      .toEqual({
        host: 'zap.test',
        selectors: ['#promo'],
      });
    // Hidden by NoAd's stylesheet, not an inline style.
    await expect.poll(() => page.locator('#promo').getAttribute('style')).not.toContain('none');

    await clickAt(page, '#side');
    await expect(page.locator('#side')).toBeHidden();
    await page.keyboard.press('Control+z');
    await expect(page.locator('#side')).toBeVisible();
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#promo']);
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-zapper')).toHaveCount(0);

    // Not in another tab.
    const other = await context.newPage();
    await other.goto(url);
    await expect(other.locator('#promo')).toBeVisible();
    await other.close();

    // Keep it for good (all sites), then the temporary filter is gone.
    expect(await rpc(ui, 'hiding.tempKeep', { tabId, selector: '#promo', scope: 'all' })).toEqual({
      filter: '###promo',
    });
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['###promo'] });
    expect(((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors).toEqual([]);
    await rpc(ui, 'myFilters.remove', { filter: '###promo' });

    // A new page load brings the element back.
    await rpc(ui, 'zapper.start', { tabId });
    await clickAt(page, '#side');
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(1);
    await page.reload();
    await expect(page.locator('#side')).toBeVisible();
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(0);

    // Closing the tab forgets its filters.
    await rpc(ui, 'zapper.start', { tabId });
    await expect(page.locator('noad-zapper')).toHaveCount(1);
    await clickAt(page, '#side');
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(1);
    await page.close();
    await expect.poll(async () => ((await rpc(ui, 'hiding.tempAll')) as unknown[]).length).toBe(0);
  });

  test('R-0012: Snooze and Banish take only the clicked element, also without a name of its own', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://alike.test:${port}/alike`;
    await page.goto(url);
    await page.bringToFront();
    const tabId = await tabIdOf(ui, url);
    const shown = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.card, p')]
          .filter((e) => /^(Card|Deep)/.test(e.textContent ?? '') && e.offsetHeight > 0)
          .map((e) => e.textContent),
      );
    const temp = async () =>
      ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors.length;
    const click = async (text: string) => {
      const b = (await page.getByText(text, { exact: true }).boundingBox())!;
      await page.mouse.move(b.x + 20, b.y + 10);
      await page.mouse.click(b.x + 20, b.y + 10);
    };
    const all = ['Card 1', 'Card 2', 'Card 3', 'Card 4', 'Card 5', 'Card 6', 'Deep 1', 'Deep 2'];
    const without = (...gone: string[]) => all.filter((t) => !gone.includes(t));

    await rpc(ui, 'zapper.start', { tabId });
    await expect(page.locator('noad-zapper')).toHaveCount(1);
    // Hide: one card, then an element deep in the page.
    await click('Card 3');
    await expect.poll(temp).toBe(1);
    await expect.poll(shown).toEqual(without('Card 3'));
    await click('Deep 2');
    await expect.poll(temp).toBe(2);
    await expect.poll(shown).toEqual(without('Card 3', 'Deep 2'));
    // Remove: the other cards stay, and what was hidden before stays hidden.
    await clickTool(page, 'noad-zapper', 'remove');
    await click('Card 1');
    await expect.poll(temp).toBe(3);
    await page.evaluate(() => document.body.append(document.createElement('i'))); // the page changes
    await page.waitForTimeout(200);
    expect(await shown()).toEqual(without('Card 1', 'Card 3', 'Deep 2'));
    // Undo brings each back in its place.
    for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
    await expect.poll(temp).toBe(0);
    await expect.poll(shown).toEqual(all);
    await page.keyboard.press('Escape');

    // Banish: "Exact" is the clicked card alone; the next step is every card.
    await rpc(ui, 'picker.start', { tabId });
    const part = (k: string) => toolPart(page, 'noad-picker', k);
    await expect.poll(async () => (await part('hint'))?.text).toContain('Click an element');
    await click('Card 3');
    await expect.poll(async () => (await part('hint'))?.text).toBe('1 element selected');
    // A filter by position cannot remove: the next card would take the place, and go too.
    expect((await part('mode-remove'))?.disabled).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await part('hint'))?.text).toBe('6 elements selected');
    expect((await part('mode-remove'))?.disabled).toBe(false);
    await page.keyboard.press('ArrowLeft');
    await clickTool(page, 'noad-picker', 'save');
    await expect.poll(async () => (await part('saved'))?.hidden).toBe(false);
    expect(await shown()).toEqual(without('Card 3'));
    await page.reload();
    await expect.poll(shown).toEqual(without('Card 3'));
    expect(pageErrors(page)).toEqual([]);
  });

  test('zapper: a full-page cover at the top z-index, shown again by its script, is zapped; the page is unlocked', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://age.test:${port}/agegate`;
    await page.goto(url);
    await expect(page.locator('#overlay')).toBeVisible();
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'zapper.start', { tabId });
    await page.bringToFront();
    // In the top layer: above the cover, which has the same z-index and came later.
    expect(await page.evaluate(() => document.querySelector('noad-zapper')!.matches(':popover-open'))).toBe(
      true,
    );
    // The dark part of the cover, away from its card and from NoAd's bar.
    await page.mouse.move(40, 200);
    await page.mouse.click(40, 200);
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#overlay']);
    // The page's own click blocker never saw the click (NoAd's listener comes first).
    expect(await page.evaluate(() => (window as unknown as { blocked: number }).blocked)).toBe(0);
    // Hidden, although the script keeps setting display:flex !important and adds it again.
    await page.waitForTimeout(400);
    await expect(page.locator('#overlay')).toBeHidden();
    // Unlocked: scrolling back, blur off.
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('auto');
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('content')!).filter)).toBe(
      'none',
    );
    // ↑ bigger: from the card to the cover (Undo, then pick the card and go up).
    await page.keyboard.press('Control+z');
    await expect(page.locator('#overlay')).toBeVisible();
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual([]);
    const card = (await page.locator('#overlay h1').boundingBox())!;
    await page.mouse.move(card.x + 5, card.y + 5);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#overlay']);
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-zapper')).toHaveCount(0);
    // After the zapper ends, the script's re-adds stay hidden (NoAd's user stylesheet).
    await page.waitForTimeout(300);
    await expect(page.locator('#overlay')).toBeHidden();
    expect(pageErrors(page)).toEqual([]);
  });

  test('zapping a modal unlocks scrolling and removes the backdrop; Unlock scroll works alone', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://locked.test:${port}/locked`;
    await page.goto(url);
    const tabId = await tabIdOf(ui, url);

    expect(await rpc(ui, 'hiding.unlock', { tabId })).toEqual({ unlocked: true, backdrops: 1, unblurred: 0 });
    await expect(page.locator('#backdrop')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('auto');
    await expect(page.locator('#modal')).toBeVisible(); // has text: not a backdrop

    await page.reload();
    await rpc(ui, 'zapper.start', { tabId });
    await clickAt(page, '#modal');
    await expect(page.locator('#modal')).toBeHidden();
    await expect(page.locator('#backdrop')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('auto');
  });

  for (const [path, scrolled] of [
    ['/relock', 'the page locks itself again'],
    ['/wheel', 'a script refuses the wheel'],
    ['/inner', 'the lock is on an inner box'],
  ] as const) {
    test(`R-0014: Unlock page keeps the page open when ${scrolled}`, async ({
      context,
      openExtensionPage,
    }) => {
      const ui = await openExtensionPage('popup.html');
      await waitReady(ui);
      const page = await context.newPage();
      const url = `http://unlock.test:${port}${path}`;
      await page.goto(url);
      await page.bringToFront();
      const at = () => page.evaluate(() => scrollY + (document.getElementById('app')?.scrollTop ?? 0));
      await page.mouse.move(300, 300);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(300);
      expect(await at()).toBe(0);
      const r = (await rpc(ui, 'hiding.unlock', { tabId: await tabIdOf(ui, url) })) as { unlocked: boolean };
      expect(r.unlocked).toBe(path !== '/wheel');
      await page.waitForTimeout(500); // time for the page to lock itself again
      await page.mouse.wheel(0, 300);
      await expect.poll(at).toBeGreaterThan(100);
      await page.waitForTimeout(300);
      const before = await at();
      await page.mouse.wheel(0, 200);
      await expect.poll(at).toBeGreaterThan(before);
      expect(pageErrors(page)).toEqual([]);
    });
  }

  test('picker: Preview is a button, Remove adds :remove(), and "All sites" saves a filter without a site', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://pick.test:${port}/`;
    await page.goto(url);
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });
    await expect
      .poll(async () => (await toolPart(page, 'noad-picker', 'hint'))?.text)
      .toContain('Click an element');
    // The picker's glass takes the pointer: move to the element's place.
    const box = (await page.locator('#promo').boundingBox())!;
    await page.mouse.move(5, 5);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press('Enter');
    const part = (k: string) => toolPart(page, 'noad-picker', k);
    await expect.poll(async () => (await part('filter'))?.value).toBe('pick.test###promo');

    const preview = await part('preview');
    expect(preview?.pressed).toBe('false');
    await clickTool(page, 'noad-picker', 'preview');
    await expect.poll(async () => (await part('preview'))?.text).toBe('Stop preview');
    await expect(page.locator('#promo')).toBeHidden();
    await clickTool(page, 'noad-picker', 'preview');
    await expect(page.locator('#promo')).toBeVisible();

    await clickTool(page, 'noad-picker', 'mode-remove');
    await expect.poll(async () => (await part('filter'))?.value).toBe('pick.test###promo:remove()');
    await clickTool(page, 'noad-picker', 'mode-hide');
    await clickTool(page, 'noad-picker', 'scope-all');
    await expect.poll(async () => (await part('filter'))?.value).toBe('###promo');
    await clickTool(page, 'noad-picker', 'save');
    await expect.poll(async () => (await part('saved'))?.hidden).toBe(false);
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['###promo'] });
    await rpc(ui, 'myFilters.remove', { filter: '###promo' });
  });

  test('picker: picks a full-page cover at the top z-index and saves it', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://gate.test:${port}/agegate`;
    await page.goto(url);
    await expect(page.locator('#overlay')).toBeVisible();
    await rpc(ui, 'picker.start', { tabId: await tabIdOf(ui, url) });
    await expect
      .poll(async () => (await toolPart(page, 'noad-picker', 'hint'))?.text)
      .toContain('Click an element');
    await page.mouse.move(40, 200);
    await page.mouse.click(40, 200);
    expect(await page.evaluate(() => (window as unknown as { blocked: number }).blocked)).toBe(0);
    await expect
      .poll(async () => (await toolPart(page, 'noad-picker', 'filter'))?.value)
      .toBe('gate.test###overlay');
    await clickTool(page, 'noad-picker', 'save');
    await expect.poll(async () => (await toolPart(page, 'noad-picker', 'saved'))?.hidden).toBe(false);
    // The page's own click blocker never saw a click on the picker.
    expect(await page.evaluate(() => (window as unknown as { blocked: number }).blocked)).toBe(0);
    await expect(page.locator('#overlay')).toBeHidden();
    expect(await rpc(ui, 'myFilters.get')).toEqual({ filters: ['gate.test###overlay'] });
    await clickTool(page, 'noad-picker', 'undo');
    await expect.poll(() => rpc(ui, 'myFilters.get')).toEqual({ filters: [] });
    await page.keyboard.press('Escape');
    await expect(page.locator('noad-picker')).toHaveCount(0);
    expect(pageErrors(page)).toEqual([]);
  });

  test('annoyance kinds hide chat, sign-up pop-ups and floating video, and unstick bars', async ({
    context,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://annoy.test:${port}/annoy`;
    await page.goto(url);
    await expect(page.locator('#intercom-container')).toBeVisible();
    await expect(page.locator('#news')).toBeVisible();

    await rpc(ui, 'hiding.setAnnoyances', {
      host: 'annoy.test',
      kinds: ['sticky', 'floatingVideo', 'newsletter', 'chat'],
    });
    await page.reload();
    await expect(page.locator('#intercom-container')).toBeHidden();
    await expect(page.locator('#news')).toBeHidden();
    await expect(page.locator('#float')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.getElementById('bar')!).position))
      .toBe('static');
    await expect(page.locator('article')).toBeVisible();

    // Only on that site.
    const other = await context.newPage();
    await other.goto(`http://other.test:${port}/annoy`);
    await expect(other.locator('#intercom-container')).toBeVisible();
    await expect(other.locator('#news')).toBeVisible();
    await other.close();

    expect(await rpc(ui, 'hiding.setAnnoyances', { host: 'annoy.test', kinds: [] })).toEqual({ sites: [] });
  });

  test('popup Hide tab and Dashboard Hiding section', async ({ context, extensionId, openExtensionPage }) => {
    const page = await context.newPage();
    const url = `http://tab.test:${port}/`;
    await page.goto(url);
    const ui = await openExtensionPage('popup.html');
    await waitReady(ui);
    const tabId = await tabIdOf(ui, url);
    await rpc(ui, 'myFilters.save', { text: 'tab.test##.promo\nother.test##.x\n##.everywhere' });
    await rpc(ui, 'zapper.start', { tabId });
    await page.bringToFront();
    await clickAt(page, '#side');
    await expect
      .poll(async () => ((await rpc(ui, 'hiding.temp', { tabId })) as { selectors: string[] }).selectors)
      .toEqual(['#side']);
    await page.keyboard.press('Escape');

    // The popup follows the active tab: open it in the background of the site's tab.
    await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
    const popup = await context.newPage();
    await page.bringToFront();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByTestId('site-hostname')).toHaveText('tab.test');
    await popup.getByTestId('popup-tab-hide').click();
    const hide = popup.getByTestId('popup-hide');
    await expect(hide).toBeVisible();
    await expect(hide.getByTestId('hide-temp')).toContainText('#side');
    await expect(hide.getByTestId('hide-saved')).toContainText('tab.test##.promo');
    await expect(hide.getByTestId('hide-saved')).not.toContainText('other.test');
    await hide.getByTestId('hide-remove').click();
    await expect(hide.getByTestId('hide-temp')).toContainText('Nothing snoozed');
    await expect(page.locator('#side')).toBeVisible();
    await hide.getByRole('button', { name: 'Chat widgets' }).click();
    await expect(hide.getByRole('button', { name: 'Chat widgets' })).toHaveAttribute('aria-pressed', 'true');
    await expect(hide.getByTestId('hide-note')).toHaveText('Reload the page to apply.');

    const dash = await openExtensionPage('dashboard.html#hiding');
    await expect(dash.getByTestId('hiding-page')).toBeVisible();
    await expect(dash.getByTestId('hiding-groups')).toContainText('All sites');
    await expect(dash.getByTestId('hiding-groups')).toContainText('tab.test');
    await expect(dash.getByTestId('hiding-annoyances')).toContainText('Chat widgets');
  });

  test('popup Stats: Block a domain the page loaded from, on this site only', async ({
    context,
    extensionId,
    openExtensionPage,
  }) => {
    const ui = await openExtensionPage('dashboard.html');
    await waitReady(ui);
    const page = await context.newPage();
    const url = `http://shop.test:${port}/`;
    // The page loads a script from another site.
    await page.goto(url);
    await page.evaluate((src) => {
      const s = document.createElement('script');
      s.src = src;
      document.body.append(s);
    }, `http://cdn.other.test:${port}/lib.js`);
    await expect
      .poll(() => page.evaluate(() => (window as { libLoaded?: boolean }).libLoaded === true))
      .toBe(true);

    await rpc(ui, 'config.update', { ui: { popupView: 'advanced' } });
    const popup = await context.newPage();
    await page.bringToFront();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByTestId('site-hostname')).toHaveText('shop.test');
    await popup.getByTestId('popup-tab-stats').click();
    await popup.getByTestId('domains-view-loaded').click();
    const loaded = popup.getByTestId('loaded-domains');
    const row = loaded.getByTestId('loaded-domain').filter({ hasText: 'cdn.other.test' });
    await expect(row).toBeVisible();
    // Own-site loads are not listed.
    await expect(loaded).not.toContainText('shop.test');

    await row.getByTestId('domain-block').click();
    await expect(row.getByTestId('domain-block')).toHaveText('Undo');
    await expect(loaded.getByTestId('domain-block-note')).toBeVisible();
    const filter = '||cdn.other.test^$domain=shop.test';
    expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).toContain(filter);

    // Blocked on this site, not on another one.
    const load = (p: Page) =>
      p.evaluate(
        (src) =>
          new Promise<string>((resolve) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve('loaded');
            s.onerror = () => resolve('blocked');
            document.body.append(s);
          }),
        `http://cdn.other.test:${port}/lib.js?${Math.random()}`,
      );
    await page.reload();
    await expect.poll(() => load(page)).toBe('blocked');
    const other = await context.newPage();
    await other.goto(`http://news.test:${port}/`);
    expect(await load(other)).toBe('loaded');
    await other.close();

    // Undo removes the rule.
    await row.getByTestId('domain-block').click();
    await expect(row.getByTestId('domain-block')).toHaveText('Block');
    expect(((await rpc(ui, 'myFilters.get')) as { filters: string[] }).filters).not.toContain(filter);
  });
});
