/**
 * Firefox end-to-end test: the real `dist/firefox` build, installed as a
 * temporary add-on in a real Firefox through geckodriver, blocking with the
 * bundled lists through blocking webRequest.
 *
 *   NOAD_FIREFOX=/path/to/firefox NOAD_GECKODRIVER=/path/to/geckodriver pnpm test:firefox
 *
 * Hostnames resolve to a local server (network.dns.localDomains), so no
 * request leaves the machine.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pngPixel } from '../fixtures/png.ts';
import { corpusJsonl, parityCorpus } from '../parity/corpus.ts';
import { Firefox } from './webdriver.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const GECKO_ID = 'noad@noad-extension';
const UUID = '4e0ad000-0000-4000-8000-00000000e2e0';
const EXT = `moz-extension://${UUID}`;
/** A domain the bundled phishing list blocks (resolved to the local server below). */
const PHISHING_HOST = (() => {
  const text = readFileSync(
    new URL('../../apps/extension/lists/phishing-filter.txt', import.meta.url),
    'utf8',
  );
  const m = /^\|\|([a-z0-9.-]+)\^$/m.exec(text);
  if (!m?.[1]) throw new Error('no domain in the phishing list');
  return m[1];
})();
const HOSTS = [
  PHISHING_HOST,
  'news.test',
  'adserver.test',
  'stats.test',
  'cdn.thirdparty.test',
  'doubleclick.net',
  'customads.test',
  'go.test',
  'login.paypa1.test',
  'collector.test',
  'cdn.other.test',
  'secure.test',
  'www.popads.net',
  'friends.test',
];

const hits: string[] = [];
const COSMETIC_PAGE = `<!doctype html><title>cosmetic</title>
<div id="specific" class="spec-ad">specific</div>
<div id="easylist" class="ad--300x250">easylist generic</div>
<div id="kept" class="keep-ad">excepted</div>
<div class="card" id="sponsored">Sponsored post</div>
<div class="card" id="normal">Ordinary post</div>
<div class="gone" id="gone">removed</div>`;
const SCRIPTLET_PAGE = `<!doctype html><title>scriptlet</title>
<script>window.seen = String(window.noadProbe); window.adEvent = 'none';</script>
<script src="/ad.js" onload="window.adEvent = 'load'" onerror="window.adEvent = 'error'"></script>`;
/** What the test list server answers for /lists/custom.txt. */
let customList = { type: 'text/plain', body: '! Title: My rules\n||customads.test^\n' };
// Phase 8: an anti-adblock message with a consent banner; a page whose own requests are blocked.
const WALL_PAGE = `<!doctype html><html lang="de"><title>wall</title>
<div id="onetrust-banner-sdk">Wir verwenden Cookies.</div>
<div><h2>Adblocker erkannt</h2><p>Please <b>disable your ad blocker</b> to continue.</p></div>`;
const BROKEN_PAGE = `<!doctype html><title>broken</title>
<img src="/adserver.png?1"><img src="/adserver.png?2"><img src="/adserver.png?3"><img src="/adserver.png?4">`;

const server = createServer((req, res) => {
  hits.push(`${(req.headers.host ?? '').split(':')[0]}${req.url ?? ''}`);
  if (req.url === '/lists/custom.txt') {
    res.writeHead(200, { 'content-type': customList.type }).end(customList.body);
    return;
  }
  if (req.url?.startsWith('/wall') || req.url?.startsWith('/broken')) {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(req.url.startsWith('/wall') ? WALL_PAGE : BROKEN_PAGE);
    return;
  }
  if (req.url?.startsWith('/under')) {
    // Tab-under: a click opens a copy and sends this tab to a (slow) ad.
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>under</title>
<div id="p" style="height:300px"></div><script>document.getElementById('p').addEventListener('click', () => {
  window.open('/under?copy'); location.href = 'http://cdn.thirdparty.test:${port}/slow-ad'; });</script>`);
    return;
  }
  if (req.url === '/srcdoc') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>srcdoc</title>
<iframe width="400" height="300" srcdoc="<body style='margin:0;height:300px'><script>addEventListener('click', () => window.open('http://cdn.thirdparty.test:${port}/landing'))</script>"></iframe>`);
    return;
  }
  if (req.url === '/slow-ad') {
    setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>ad</title>ad'), 1000);
    return;
  }
  if (req.url === '/scriptlet') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(SCRIPTLET_PAGE);
    return;
  }
  if (req.url === '/ad.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.servedByServer = true;');
    return;
  }
  if (req.url === '/inline') {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<!doctype html><title>news</title><script>document.title = "inline ran"</script>');
    return;
  }
  if (req.url?.startsWith('/fx/')) {
    // Shared Phase 5 fixtures (tests/fixtures/pages); /fx/spa/two is the SPA's second view.
    const path = new URL(req.url, 'http://x').pathname.slice(4);
    const name = path.startsWith('spa') ? 'spa' : path;
    try {
      const body = readFileSync(new URL(`../fixtures/pages/${name}.html`, import.meta.url));
      res.writeHead(200, { 'content-type': 'text/html' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
    return;
  }
  if (req.url === '/html-filter') {
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(
        '<!doctype html><title>html</title><script>/* noadHtmlProbe */ document.title = "probe ran";</script>' +
          '<p id="kept">café</p><div class="htmlad">ad</div><script>window.other = 1;</script>',
      );
    return;
  }
  if (req.url === '/r') {
    res.writeHead(302, { location: `http://login.paypa1.test:${port}/login` }).end();
    return;
  }
  if (req.url === '/login') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(
      `<!doctype html><title>Log in</title><script src="http://cdn.other.test:${port}/lib.js"></script>
       <form action="http://collector.test:${port}/post"><input type="password"></form>`,
    );
    return;
  }
  if (req.url?.startsWith('/reader/') || req.url?.startsWith('/reader-csp/')) {
    // Reader view corpus (tests/fixtures/articles); /reader-csp/ adds a strict CSP.
    const file = new URL(req.url, 'http://x').pathname.replace(/^\/reader(-csp)?\//, '');
    if (!/^[\w-]+\.html$/.test(file)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = readFileSync(new URL(`../fixtures/articles/pages/${file}`, import.meta.url));
      res
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          ...(req.url.startsWith('/reader-csp/')
            ? { 'content-security-policy': "default-src 'none'; img-src 'self'" }
            : {}),
        })
        .end(body);
    } catch {
      res.writeHead(404).end();
    }
    return;
  }
  if (req.url === '/cosmetic') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(COSMETIC_PAGE);
    return;
  }
  if (new URL(req.url ?? '/', 'http://x').pathname.endsWith('.js')) {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* ok */');
  } else {
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>news</title><p>news');
  }
});
let port = 0;
/** HTTPS with a self-signed certificate for secure.test (Phase 6 TLS details). */
let httpsPort = 0;
const tlsServer = (() => {
  const dir = mkdtempSync(`${tmpdir()}/noad-tls-`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=secure.test/O=NoAd Test',
      '-addext',
      'subjectAltName=DNS:secure.test',
      '-keyout',
      `${dir}/key.pem`,
      '-out',
      `${dir}/cert.pem`,
    ],
    { stdio: 'ignore' },
  );
  return createHttpsServer(
    { key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) },
    (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>secure</title>'),
  );
})();
let ff: Firefox;
/** Window handles: a web-page tab and an extension-page tab (for RPC). */
let webTab = '';
let extTab = '';

const AD = () => `http://adserver.test:${port}/ads.js`;
const TRACKER = () => `http://stats.test:${port}/matomo.js`;
const LIB = () => `http://cdn.thirdparty.test:${port}/lib.js`;

const loadScript = async (src: string) => {
  debug('script', src);
  await ff.switchTo(webTab);
  return ff.run<'loaded' | 'blocked' | 'timeout'>(
    `return await new Promise((resolve) => {
       const s = document.createElement('script');
       s.src = args[0];
       s.onload = () => resolve('loaded');
       s.onerror = () => resolve('blocked');
       setTimeout(() => resolve('timeout'), 10000);
       document.head.append(s);
     });`,
    src,
  );
};

/** Calls the background from an extension page (the test navigates there first). */
const debug = (...a: unknown[]) => process.env['NOAD_DEBUG'] && console.error('[e2e]', ...a);

async function rpc<T = unknown>(method: string, params?: unknown): Promise<T> {
  debug('rpc', method, JSON.stringify(params));
  await ff.switchTo(extTab);
  const res = await ff.run<{ ok: boolean; result?: T; error?: unknown }>(
    // WebDriver turns undefined into null, which the RPC schema rightly rejects.
    'return await browser.runtime.sendMessage(args[1] === null ? { noad: 1, method: args[0] } : { noad: 1, method: args[0], params: args[1] });',
    method,
    params,
  );
  if (!res.ok) throw new Error(`${method}: ${JSON.stringify(res.error)}`);
  return res.result as T;
}

type State = {
  settings: { mode: string; enabled: boolean };
  backend: { ready: boolean; rules: number | null };
};

/** Changes protection and waits until the engine for the new settings is built. */
async function protect(method: string, params: unknown): Promise<State> {
  await rpc(method, params);
  for (let i = 0; i < 200; i++) {
    const s = await rpc<State>('protection.get');
    debug('state', JSON.stringify(s.backend));
    if (s.backend.ready) return s;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('engine did not become ready');
}

async function site(path = '/'): Promise<void> {
  debug('site', path);
  await ff.switchTo(webTab);
  await ff.goto(`http://news.test:${port}${path}`);
}

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => tlsServer.listen(0, resolve));
  httpsPort = (tlsServer.address() as AddressInfo).port;
  const out = mkdtempSync(`${tmpdir()}/noad-ff-`);
  execFileSync(
    `${root}node_modules/.bin/web-ext`,
    ['build', '--source-dir', `${root}dist/firefox`, '--artifacts-dir', out, '--filename', 'noad.zip'],
    { stdio: 'ignore' },
  );
  ff = await Firefox.launch({
    firefox: process.env['NOAD_FIREFOX'] ?? 'firefox',
    geckodriver: process.env['NOAD_GECKODRIVER'] ?? 'geckodriver',
    prefs: {
      'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: UUID }),
      // Optional-permission requests resolve without a doorhanger (test-only pref).
      'extensions.webextOptionalPermissionPrompts': false,
      'network.dns.localDomains': HOSTS.join(','),
      // Sub-millisecond timers for the content-script budget (Firefox rounds to 1 ms by default).
      'privacy.reduceTimerPrecision': false,
      'network.proxy.type': 0,
      'dom.security.https_first': false,
      // Let test pages open windows without a click (the pop-up test).
      'dom.disable_open_during_load': false,
      'browser.shell.checkDefaultBrowser': false,
      'datareporting.policy.dataSubmissionEnabled': false,
      'toolkit.telemetry.enabled': false,
      'app.update.disabledForTesting': true,
      'services.settings.server': 'http://127.0.0.1:9/',
      'geo.provider.network.url': '',
      'browser.region.network.url': '',
    },
  });
  assert.equal(await ff.installAddon(`${out}/noad.zip`), GECKO_ID);
  webTab = await ff.handle();
  // First install opens onboarding (WebDriver itself may not navigate to extension pages).
  extTab = await ff.waitForTab(`${EXT}/onboarding.html`);
});

after(async () => {
  await ff?.quit();
  server.close();
  tlsServer.close();
});

void test('onboarding grants site access', async () => {
  await ff.switchTo(extTab);
  await ff.click('[data-testid="setup-next"]'); // step 2: permissions
  await ff.click('[data-testid="grant-all"]');
  for (let i = 0; i < 50; i++) {
    if (await ff.run<boolean>("return await browser.permissions.contains({ origins: ['<all_urls>'] });"))
      return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail('<all_urls> was not granted');
});

void test('Medium blocks ads and trackers with the full engine and strips tracking parameters', async () => {
  const s = await protect('protection.get', undefined);
  assert.equal(s.settings.mode, 'medium');
  assert.ok((s.backend.rules ?? 0) > 50_000, `engine rules: ${s.backend.rules}`);
  await site();
  assert.equal(await loadScript(AD()), 'blocked');
  assert.equal(await loadScript(TRACKER()), 'blocked');
  assert.equal(await loadScript(LIB()), 'loaded');

  // URL cleaning (NoAd's list and uBO Privacy): $removeparam on the page request itself.
  await site('/landing?gclid=abc&utm_source=x&id=1&utm_medium=y');
  assert.ok(hits.includes('news.test/landing?id=1'), hits.join('\n'));
  assert.ok(!hits.some((h) => h.includes('gclid') || h.includes('utm_')));
  assert.equal(await ff.url(), `http://news.test:${port}/landing?id=1`);
});

void test('modes change what is blocked', async () => {
  await protect('protection.update', { mode: 'light' });
  await site();
  assert.equal(await loadScript(`${AD()}?2`), 'blocked');
  assert.equal(await loadScript(`${TRACKER()}?2`), 'loaded');

  await protect('protection.update', { mode: 'aggressive' });
  await site();
  assert.equal(await loadScript(`${LIB()}?3`), 'blocked');
  // StevenBlack hosts: the navigation itself is cancelled.
  await ff.switchTo(webTab);
  await ff.goto(`http://doubleclick.net:${port}/`).catch(() => undefined);
  assert.ok(!hits.some((h) => h.startsWith('doubleclick.net')), 'doubleclick.net was reached');
  await protect('protection.update', { mode: 'medium' });
});

void test('site pause and the global switch', async () => {
  await protect('protection.pauseSite', { hostname: 'news.test', paused: true });
  await site();
  assert.equal(await loadScript(`${AD()}?4`), 'loaded');
  await protect('protection.pauseSite', { hostname: 'news.test', paused: false });
  await site();
  assert.equal(await loadScript(`${AD()}?5`), 'blocked');

  await protect('protection.update', { enabled: false });
  await site();
  assert.equal(await loadScript(`${AD()}?6`), 'loaded');
  await protect('protection.update', { enabled: true });
  await site();
  assert.equal(await loadScript(`${AD()}?7`), 'blocked');

  const adHits = hits.filter((h) => h.startsWith('adserver.test')).map((h) => h.split('?')[1]);
  assert.deepEqual(adHits, ['4', '6']);
});

void test('statistics count the blocks', async () => {
  type Overview = {
    total: { ads: number; trackers: number };
    topDomains: { domain: string; count: number }[];
  };
  const o = await rpc<Overview>('stats.overview');
  // Blocked above: ads 1, 2, 5, 7, the doubleclick.net page (EasyList) and the tracker once
  // (the aggressive-mode lib counts as other).
  assert.equal(o.total.ads, 5, JSON.stringify(o.total));
  assert.equal(o.total.trackers, 1);
  assert.deepEqual(o.topDomains[0], { domain: 'adserver.test', count: 4 });
});

void test('a custom list subscribed by URL is downloaded, enforced, kept on a bad update and removable', async () => {
  type Summary = {
    results: { id: string; outcome: string; problems: { code: string }[] }[];
    overview: { lists: { id: string; kind: string; active: { sha256: string } | null }[] };
  };
  const CUSTOM = () => `http://customads.test:${port}/x.js`;
  await site();
  assert.equal(await loadScript(CUSTOM()), 'loaded');

  // Loopback HTTP is the one non-HTTPS source allowed (local list servers).
  const added = await rpc<Summary>('lists.addCustom', {
    title: 'My rules',
    url: `http://127.0.0.1:${port}/lists/custom.txt`,
  });
  assert.equal(added.results[0]?.outcome, 'updated', JSON.stringify(added.results));
  const row = added.overview.lists.find((l) => l.kind === 'custom')!;
  await protect('protection.get', undefined);
  await site();
  assert.equal(await loadScript(`${CUSTOM()}?2`), 'blocked');

  // The server now answers with an HTML page: refused, the downloaded version stays.
  customList = { type: 'text/html', body: '<!doctype html><html><body>Oops</body></html>' };
  const failed = await rpc<Summary>('lists.update', { ids: [row.id] });
  assert.equal(failed.results[0]?.outcome, 'failed');
  assert.equal(failed.overview.lists.find((l) => l.id === row.id)?.active?.sha256, row.active?.sha256);
  await site();
  assert.equal(await loadScript(`${CUSTOM()}?3`), 'blocked');

  await rpc('lists.removeCustom', { id: row.id });
  await protect('protection.get', undefined);
  await site();
  assert.equal(await loadScript(`${CUSTOM()}?4`), 'loaded');
});

void test('list analysis covers the bundled lists', async () => {
  const intel = await rpc<{
    lists: { id: string; rules: number }[];
    notAnalysed: unknown[];
    totalUnique: number;
  }>('lists.intelligence');
  assert.deepEqual(intel.notAnalysed, []);
  assert.equal(intel.lists.length, 23);
  assert.ok(intel.totalUnique > 250_000, `distinct rules: ${intel.totalUnique}`);
});

void test('cosmetic filtering: stylesheets, generic and procedural rules', async () => {
  const imported = await rpc<{ overview: { lists: { id: string; kind: string }[] } }>('lists.importCustom', {
    title: 'Cosmetic rules',
    text: [
      'news.test##.spec-ad',
      '##.keep-ad',
      'news.test#@#.keep-ad',
      'news.test##.card:has-text(Sponsored)',
      'news.test##.gone:remove()',
    ].join('\n'),
  });
  await protect('protection.get', undefined);
  await site('/cosmetic');
  const display = (id: string) =>
    ff.run<string | null>(
      'const el = document.getElementById(args[0]); return el ? getComputedStyle(el).display : null;',
      id,
    );
  const until = async (id: string, want: string | null) => {
    let got: string | null = '';
    for (let i = 0; i < 50; i++) {
      got = await display(id);
      if (got === want) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(got, want, id);
  };
  await until('specific', 'none');
  await until('easylist', 'none'); // bundled EasyList, low-generic (surveyor)
  await until('sponsored', 'none');
  await until('gone', null);
  assert.equal(await display('kept'), 'block');
  assert.equal(await display('normal'), 'block');
  assert.equal(await ff.run<number>('return document.styleSheets.length;'), 0);
  // R-0013: blank frames (one written by a script, one srcdoc) get the page's rules.
  await ff.run<null>(`
    const ad = '<div class="spec-ad">ad</div><div class="card">Sponsored</div>';
    for (const id of ['written', 'srcdoc']) {
      const f = document.createElement('iframe');
      f.id = id;
      if (id === 'srcdoc') f.srcdoc = ad;
      document.body.append(f);
      if (id === 'written') { const d = f.contentDocument; d.open(); d.write(ad); d.close(); }
    }
    return null;`);
  const framed = () =>
    ff.run<string>(`return ['written', 'srcdoc'].flatMap((id) => {
      const f = document.getElementById(id);
      return ['.spec-ad', '.card'].map((s) => {
        const e = f.contentDocument.querySelector(s);
        return e ? f.contentWindow.getComputedStyle(e).display : 'missing';
      });
    }).join(' ');`);
  for (let i = 0; i < 50 && (await framed()) !== 'none none none none'; i++)
    await new Promise((r) => setTimeout(r, 100));
  assert.equal(await framed(), 'none none none none');
  const custom = imported.overview.lists.find((l) => l.kind === 'custom')!;
  await rpc('lists.removeCustom', { id: custom.id });
});

void test('scriptlets and redirect resources (uBlock Origin 1.77.4)', async () => {
  const imported = await rpc<{ overview: { lists: { id: string; kind: string }[] } }>('lists.importCustom', {
    title: 'Scriptlet rules',
    text: [
      'news.test##+js(set-constant, noadProbe, 42)',
      '/ad.js^$script,redirect=noop.js,domain=news.test',
    ].join('\n'),
  });
  await protect('protection.get', undefined);
  type PageState = { seen: string; probe: unknown; adEvent: string; served: boolean };
  const load = async (): Promise<PageState> => {
    await site('/scriptlet');
    for (let i = 0; i < 50; i++) {
      const s = await ff.run<PageState>(
        'return { seen: window.seen, probe: window.noadProbe, adEvent: window.adEvent, served: window.servedByServer === true };',
      );
      if (s.adEvent !== 'none' && s.adEvent !== undefined) return s;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('page did not load');
  };
  const before = hits.filter((h) => h.startsWith('news.test/ad.js')).length;
  // Without user scripts: injected when the page commits (it runs, maybe after the inline script).
  let s = await load();
  for (let i = 0; i < 20 && s.probe !== 42; i++) s = await load();
  assert.equal(s.probe, 42);
  // The webRequest engine serves noop.js in place of the server's file.
  assert.equal(s.adEvent, 'load');
  assert.equal(s.served, false);
  assert.equal(hits.filter((h) => h.startsWith('news.test/ad.js')).length, before);

  // With the user scripts permission (onboarding), before the page's own scripts.
  await ff.switchTo(extTab);
  await ff.click('[data-testid="allow-user-scripts"]');
  for (let i = 0; i < 50; i++) {
    if (await ff.run<boolean>("return await browser.permissions.contains({ permissions: ['userScripts'] });"))
      break;
    await new Promise((r) => setTimeout(r, 100));
  }
  let early = '';
  for (let i = 0; i < 100 && early !== '42'; i++) {
    early = (await load()).seen;
    if (early !== '42') await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(early, '42');
  for (let i = 0; i < 3; i++) assert.equal((await load()).seen, '42');
  await ff.switchTo(extTab);
  const ids = await ff.run<string[]>('return (await browser.userScripts.getScripts()).map((s) => s.id);');
  assert.ok(
    ids.some((id) => id.startsWith('noad-') && id.endsWith('-set-constant.js')),
    ids.join(),
  );
  const custom = imported.overview.lists.find((l) => l.kind === 'custom')!;
  await rpc('lists.removeCustom', { id: custom.id });
});

void test('element picker: pick, save to My filters, hide', async () => {
  await site('/cosmetic');
  await ff.switchTo(extTab);
  const tabId = await ff.run<number>(
    'return (await browser.tabs.query({})).find((t) => t.url.startsWith(args[0])).id;',
    `http://news.test:${port}/cosmetic`,
  );
  await rpc('picker.start', { tabId });
  // The picker is in the page (a closed shadow root); no extension frame.
  await ff.switchTo(webTab);
  for (
    let i = 0;
    i < 50 && !(await ff.run<boolean>("return !!document.querySelector('noad-picker');"));
    i++
  ) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(
    await ff.run<boolean>("return document.querySelector('noad-picker')?.shadowRoot === null;"),
    true,
  );
  assert.equal(await ff.run<number>('return window.frames.length;'), 0);
  // Hover #normal (real pointer events), Enter picks it, Enter again saves news.test###normal.
  const r = await ff.run<{ x: number; y: number }>(`
    const r = document.getElementById('normal').getBoundingClientRect();
    return { x: r.left + 2, y: r.top + 2 };`);
  await ff.mouse(1, 1);
  await ff.mouse(r.x, r.y);
  // Enter until saved (the first one may come before the picker handled the move; Enter after saving does nothing).
  for (let i = 0; i < 20; i++) {
    await ff.switchTo(webTab); // rpc() switches to the extension's tab
    await ff.keys('\uE007');
    await new Promise((res) => setTimeout(res, 300));
    if ((await rpc<{ filters: string[] }>('myFilters.get')).filters.length > 0) break;
  }
  await ff.switchTo(webTab);
  assert.equal(
    await ff.run<string>("return getComputedStyle(document.getElementById('normal')).display;"),
    'none',
  );
  assert.deepEqual(await rpc('myFilters.get'), { filters: ['news.test###normal'] });
  await site('/cosmetic');
  let display = '';
  for (let i = 0; i < 50 && display !== 'none'; i++) {
    display = await ff.run<string>("return getComputedStyle(document.getElementById('normal')).display;");
    if (display !== 'none') await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(display, 'none');
  await rpc('myFilters.remove', { filter: 'news.test###normal' });
});

void test('request logger: engine decisions with their rules', async () => {
  await ff.switchTo(extTab);
  await ff.run('location.href = args[0];', `${EXT}/dashboard.html#logger`);
  await ff.text('[data-testid="logger-table"]');
  await site('/');
  assert.equal(await loadScript(AD()), 'blocked');
  assert.equal(await loadScript(LIB()), 'loaded');
  await ff.switchTo(extTab);
  type Row = { outcome: string; text: string };
  let rows: Row[] = [];
  for (let i = 0; i < 50; i++) {
    rows = await ff.run<Row[]>(
      `return [...document.querySelectorAll('[data-testid="logger-table"] tbody tr[data-outcome]')]
        .map((r) => ({ outcome: r.dataset.outcome, text: r.textContent }));`,
    );
    if (rows.some((r) => r.text.includes('/ads.js')) && rows.some((r) => r.text.includes('/lib.js'))) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const ad = rows.find((r) => r.text.includes('/ads.js'));
  assert.equal(ad?.outcome, 'blocked', JSON.stringify(rows));
  assert.equal(rows.find((r) => r.text.includes('/lib.js'))?.outcome, 'passed');
  type Entry = {
    url: string;
    outcome: string;
    attribution: string | null;
    rule: { listId: string; line: number | null } | null;
    page: string | null;
  };
  const { entries } = await rpc<{ entries: Entry[] }>('logger.read', { since: 0 });
  const e = entries.find((x) => x.url === AD())!;
  assert.equal(e.attribution, 'observed');
  assert.equal(e.rule?.listId, 'easylist');
  assert.ok((e.rule?.line ?? 0) > 0);
  assert.equal(e.page, 'news.test');
});

void test('site settings: block scripts (inline too), denylist, temporary pause, reset', async () => {
  const title = () => ff.run<string>('return document.title;');
  await site('/inline');
  assert.equal(await title(), 'inline ran');
  assert.equal(await loadScript(`${LIB()}?s1`), 'loaded');

  await protect('sites.set', { host: 'news.test', patch: { scripts: true } });
  await site('/inline');
  assert.equal(await title(), 'news');
  assert.equal(await loadScript(`${LIB()}?s2`), 'blocked');

  await protect('sites.set', { host: 'customads.test', patch: { deny: true } });
  await site();
  assert.equal(await loadScript(`http://customads.test:${port}/x.js?s3`), 'blocked');

  const paused = await rpc<{ settings: { pauseUntil: Record<string, number> } }>('protection.pauseSite', {
    hostname: 'news.test',
    paused: true,
    minutes: 5,
  });
  assert.ok((paused.settings.pauseUntil['news.test'] ?? 0) > Date.now());
  await site('/inline');
  assert.equal(await title(), 'inline ran');

  await protect('sites.reset', { host: 'news.test' });
  await protect('sites.reset', { host: 'customads.test' });
  await site('/inline');
  assert.equal(await title(), 'inline ran');
  assert.equal(await loadScript(`http://customads.test:${port}/x.js?s4`), 'loaded');
  const s3 = hits.filter((h) => h.includes('?s'));
  assert.deepEqual(
    s3.map((h) => h.split('?')[1]),
    ['s1', 's4'],
  );
});

void test('profiles: Allowlist-only and a site profile in the engine', async () => {
  const normal = await rpc<{ active: string }>('profiles.saveProtection', { name: 'Normal' });
  await protect('protection.allowlistOnly', { enabled: true, hosts: ['thirdparty.test'] });
  await site();
  assert.equal(await loadScript(`${LIB()}?p1`), 'loaded'); // trusted (subdomain)
  assert.equal(await loadScript(`http://customads.test:${port}/x.js?p2`), 'blocked');
  await rpc('profiles.applyProtection', { id: normal.active });
  await protect('protection.get', undefined);
  await site();
  assert.equal(await loadScript(`http://customads.test:${port}/x.js?p3`), 'loaded');

  const view = await rpc<{ site: { id: string }[] }>('profiles.saveSite', {
    name: 'No scripts',
    settings: { scripts: true, images: false, frames: false, thirdParty: false, cosmetic: true },
  });
  await rpc('profiles.assign', { host: 'news.test', id: view.site[0]!.id });
  await protect('protection.get', undefined);
  await site('/inline');
  assert.equal(await ff.run<string>('return document.title;'), 'news');
  await rpc('profiles.delete', { id: view.site[0]!.id });
  await protect('protection.get', undefined);
  await site('/inline');
  assert.equal(await ff.run<string>('return document.title;'), 'inline ran');
  assert.deepEqual(
    hits.filter((h) => h.includes('?p')).map((h) => h.split('?')[1]),
    ['p1', 'p3'],
  );
});

void test('blocked page: the reason, proceed once; domain check; CNAME setting', async () => {
  await protect('sites.set', { host: 'customads.test', patch: { deny: true } });
  await ff.switchTo(webTab);
  await ff.goto(`http://customads.test:${port}/page?b1`).catch(() => undefined);
  let url = '';
  for (let i = 0; i < 50 && !url.includes('/blocked.html'); i++) {
    url = await ff.url();
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(url.startsWith(`${EXT}/blocked.html`), url);
  const text = async (id: string) => {
    for (let i = 0; i < 50; i++) {
      const t = await ff.run<string | null>(
        `return document.querySelector('[data-testid="${id}"]')?.textContent ?? null;`,
      );
      if (t !== null) return t;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no ${id}`);
  };
  await text('blocked-stay');
  await ff.click('[data-testid="blocked-stay"]'); // or the tab closes after 3 s
  assert.equal(await text('blocked-host'), 'customads.test');
  assert.match(await text('blocked-reason'), /Your site settings/);
  await ff.click('[data-testid="blocked-proceed"]');
  for (let i = 0; i < 50 && !(await ff.url()).startsWith('http://customads.test'); i++)
    await new Promise((r) => setTimeout(r, 100));
  assert.equal(await ff.url(), `http://customads.test:${port}/page?b1`);
  assert.ok(hits.includes('customads.test/page?b1'));

  const check = await rpc<{ method: string; page: { outcome: string; reason: { kind: string } | null } }>(
    'dns.check',
    { host: 'customads.test' },
  );
  assert.equal(check.method, 'engine');
  assert.equal(check.page.outcome, 'blocked');
  assert.equal(check.page.reason?.kind, 'site');
  await protect('sites.reset', { host: 'customads.test' });

  // CNAME uncloaking: the DNS API is there; turning it on keeps pages loading
  // (local names have no canonical name to uncloak).
  const caps = await rpc<{ entries: { id: string; level: string }[] }>('capabilities.get');
  assert.equal(caps.entries.find((e) => e.id === 'dns.resolve')?.level, 'full');
  const on = await protect('protection.update', { cnameUncloak: true });
  assert.equal((on.settings as { cnameUncloak?: boolean }).cnameUncloak, true);
  await site();
  assert.equal(await loadScript(`${LIB()}?c1`), 'loaded');
  assert.equal(await loadScript(`${AD()}?c2`), 'blocked');
  await protect('protection.update', { cnameUncloak: false });
});

void test('HTML filtering removes elements before the page parses them', async () => {
  const imported = await rpc<{ overview: { lists: { id: string; kind: string }[] } }>('lists.importCustom', {
    title: 'HTML rules',
    text: ['news.test##^script:has-text(noadHtmlProbe)', 'news.test$$div[class="htmlad"]'].join('\n'),
  });
  await protect('protection.get', undefined);
  const state = () =>
    ff.run<{ title: string; ad: boolean; kept: string | null; other: unknown }>(
      `return { title: document.title, ad: document.querySelector('.htmlad') !== null,
        kept: document.getElementById('kept')?.textContent ?? null, other: window.wrappedJSObject?.other ?? window.other };`,
    );
  await site('/html-filter');
  const s = await state();
  assert.equal(s.title, 'html'); // the probe script was removed, so it never ran
  assert.equal(s.ad, false);
  assert.equal(s.kept, 'café');

  // A paused site is not filtered.
  await protect('protection.pauseSite', { hostname: 'news.test', paused: true });
  await site('/html-filter');
  assert.equal((await state()).title, 'probe ran');
  await protect('protection.pauseSite', { hostname: 'news.test', paused: false });
  const custom = imported.overview.lists.find((l) => l.kind === 'custom')!;
  await rpc('lists.removeCustom', { id: custom.id });
  await protect('protection.get', undefined);
  await site('/html-filter');
  assert.equal((await state()).title, 'probe ran');
});

void test('Phase 5 fixtures: overlays, scrolling, consent, false positives, SPA, paywall note, budget', async () => {
  const shown = (id: string) =>
    ff.run<boolean>(
      'const el = document.getElementById(args[0]); return el !== null && el.getClientRects().length > 0;',
      id,
    );
  const overflowY = () => ff.run<string>('return getComputedStyle(document.body).overflowY;');
  const until = async <T>(get: () => Promise<T>, want: T, what: string) => {
    let got: T | undefined;
    for (let i = 0; i < 60; i++) {
      got = await get();
      if (got === want) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(got, want, what);
  };
  const fx = (path: string) => `http://news.test:${port}/fx/${path}`;

  await protect('protection.update', { mode: 'strong' });
  await ff.switchTo(webTab);
  await ff.goto(fx('overlays'));
  await until(() => shown('onetrust-banner-sdk'), false, 'cookie banner');
  await until(() => shown('newsletter_popup'), false, 'newsletter modal');
  assert.equal(await shown('sticky'), false);
  for (const id of ['header', 'article', 'recipe', 'newsletter-archive'])
    assert.equal(await shown(id), true, id);
  await until(overflowY, 'auto', 'scrolling given back');
  assert.equal(await ff.run<string | null>('return document.documentElement.dataset.consent ?? null;'), null);

  await ff.goto(fx('dialog'));
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(await shown('login'), true);
  assert.equal(await overflowY(), 'hidden');

  await ff.goto(fx('spa'));
  await ff.run('document.getElementById("go").click();');
  await until(() => shown('two'), true, 'SPA view');
  assert.ok((await ff.url()).endsWith('/spa/two'));
  await until(() => shown('spa-sticky'), false, 'SPA sticky ad');
  await until(() => shown('spa-generic'), false, 'SPA generic ad');
  assert.equal(await shown('spa-recipe'), true);
  await protect('protection.update', { mode: 'medium' });

  type Info = { paywall: boolean; contentCost: { frameId: number; ms: number }[] };
  const info = async (url: string) => {
    const tabId = await (async () => {
      await ff.switchTo(extTab);
      return ff.run<number>(
        'return (await browser.tabs.query({})).find((t) => t.url?.startsWith(args[0]))?.id ?? -1;',
        url,
      );
    })();
    return rpc<Info>('page.info', { tabId });
  };
  await ff.switchTo(webTab);
  await ff.goto(fx('article'));
  await until(async () => (await info(fx('article'))).paywall, true, 'paywall mark');

  const costs: number[] = [];
  for (let i = 0; i < 6; i++) {
    await ff.switchTo(webTab);
    await ff.goto(`${fx('idle')}?${i}`);
    await until(async () => (await info(fx('idle'))).contentCost.length, 1, 'cost report');
    costs.push((await info(fx('idle'))).contentCost[0]!.ms);
  }
  const cold = costs.shift()!;
  costs.sort((a, b) => a - b);
  console.error(`[e2e] content-script cost, idle page (ms): first load ${cold}; then ${costs.join(', ')}`);
  // Firefox budget: < 5 ms at load (ARCHITECTURE §10; content scripts start cold on every page
  // there). The total also holds the top-frame checks run once 2 s after load (Phase 8): measured
  // 4.2 ms at load and 5.5 ms in total in Phase 10, so the total is gated at 7 ms (revision recorded
  // in ARCHITECTURE §10). Shared CI runners vary 2–3× between runs of the same code (medians 3.1
  // and 5.8 ms seen), so CI only catches gross regressions (10 ms).
  const limit = process.env['CI'] ? 10 : 7;
  assert.ok(costs[2]! < limit, `median ${costs[2]} ms (limit ${limit} ms)`);
});

void test('Phase 6: a phishing site opens the blocked page with a security warning', async () => {
  await ff.switchTo(webTab);
  await ff.goto(`http://${PHISHING_HOST}:${port}/login`).catch(() => undefined);
  let url = '';
  for (let i = 0; i < 50 && !url.includes('/blocked.html'); i++) {
    url = await ff.url();
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(url.startsWith(`${EXT}/blocked.html`), url);
  for (let i = 0; i < 50; i++) {
    const has = await ff.run<boolean>(
      `return document.querySelector('[data-testid="blocked-stay"]') !== null;`,
    );
    if (has) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await ff.click('[data-testid="blocked-stay"]'); // or the tab closes after 3 s
  let warning: string | null = null;
  for (let i = 0; i < 50 && warning === null; i++) {
    warning = await ff.run<string | null>(
      `return document.querySelector('[data-testid="blocked-threat"]')?.textContent ?? null;`,
    );
    if (warning === null) await new Promise((r) => setTimeout(r, 100));
  }
  assert.match(warning ?? '', /Phishing URL Blocklist/);
  assert.ok(!hits.some((h) => h.startsWith(PHISHING_HOST)), 'the phishing site was reached');
  const o = await rpc<{ total: { threats: number } }>('stats.overview');
  assert.ok(o.total.threats >= 1, `threats: ${o.total.threats}`);
});

void test('Phase 6: page guards and the browser privacy settings', async () => {
  await protect('privacy.update', { blockNotificationPrompts: true, fingerprintGuard: true });
  const view = await rpc<{ guardStatus: { state: string } }>('privacy.get');
  assert.equal(view.guardStatus.state, 'active');
  const probe = () =>
    ff.run<{ permission: string; cores: number; canvas: string[]; reads: string[]; native: string }>(`
      const w = window.wrappedJSObject ?? window;
      const wc = w.document.createElement('canvas');
      wc.width = 120; wc.height = 40;
      const wctx = wc.getContext('2d');
      wctx.fillStyle = '#f60'; wctx.fillRect(0, 0, 120, 40);
      wctx.fillStyle = '#069'; wctx.font = '16px sans-serif'; wctx.fillText('NoAd fingerprint', 4, 24);
      return {
        permission: w.Notification.permission,
        cores: w.navigator.hardwareConcurrency,
        canvas: [wc.toDataURL(), wc.toDataURL()],
        reads: [1, 2, 3].map(() => Array.from(wctx.getImageData(4, 6, 60, 24).data).join()),
        native: w.Function.prototype.toString.call(w.HTMLCanvasElement.prototype.toDataURL),
      };`);
  let p = await (async () => {
    for (let i = 0; i < 20; i++) {
      await site(`/guard?${i}`);
      const r = await probe();
      if (r.cores === 4) return r;
      await new Promise((res) => setTimeout(res, 200));
    }
    throw new Error('the fingerprint guard did not run');
  })();
  assert.equal(p.permission, 'denied');
  assert.equal(p.canvas[0], p.canvas[1]);
  // From the second read the guard reads its own copy: the same pixels.
  assert.equal(new Set(p.reads).size, 1);
  assert.ok(p.reads[0]!.length > 0);
  assert.match(p.native, /\[native code\]/);
  const first = p.canvas[0];
  await site('/guard?next');
  p = await probe();
  assert.notEqual(p.canvas[0], first);

  // The browser's own settings, after the user allows the privacy permission.
  await ff.switchTo(extTab);
  await ff.run(`location.href = '${EXT}/dashboard.html#privacy';`);
  for (let i = 0; i < 50; i++) {
    if (
      await ff.run<boolean>('return document.querySelector(\'[data-testid="privacy-permission"]\') !== null;')
    )
      break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await ff.click('[data-testid="privacy-permission"]');
  let ids: string[] = [];
  for (let i = 0; i < 50 && ids.length === 0; i++) {
    ids = (await rpc<{ browser: { id: string }[] }>('privacy.get')).browser.map((s) => s.id);
    if (ids.length === 0) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(ids.includes('webrtc') && ids.includes('resistFingerprinting'), ids.join(','));
  await rpc('privacy.setBrowser', { id: 'webrtc', value: 'default_public_interface_only' });
  assert.equal(
    await ff.run<string>('return (await browser.privacy.network.webRTCIPHandlingPolicy.get({})).value;'),
    'default_public_interface_only',
  );
  await rpc('privacy.setBrowser', { id: 'webrtc', value: null });
  await protect('privacy.update', { blockNotificationPrompts: false, fingerprintGuard: false });
});

void test('Phase 6: site security report, redirects and TLS details', async () => {
  type Site = {
    findings: { code: string; confidence: string }[];
    page: { passwordForms: number; thirdPartySites: string[] } | null;
    redirects: { chain: string[] } | null;
    tls: { protocol: string | null; subject: string | null; state: string } | null;
    tlsSupported: boolean;
    score: { score: number; items: { id: string }[] };
  };
  const tabId = async (pattern: string) => {
    await ff.switchTo(extTab);
    return ff.run<number>('return (await browser.tabs.query({ url: args[0] }))[0]?.id ?? -1;', pattern);
  };
  const report = async (pattern: string, ready: (s: Site) => boolean): Promise<Site> => {
    const id = await tabId(pattern);
    for (let i = 0; i < 60; i++) {
      const s = await rpc<Site | null>('security.site', { tabId: id });
      if (s && ready(s)) return s;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`no security report for ${pattern}`);
  };

  await ff.switchTo(webTab);
  await ff.goto(`http://go.test:${port}/r`);
  const s = await report(`http://login.paypa1.test/*`, (x) => x.page !== null);
  const codes = s.findings.map((f) => `${f.code}:${f.confidence}`);
  for (const c of ['homograph-brand:high', 'password-over-http:high', 'password-on-lookalike:high'])
    assert.ok(codes.includes(c), codes.join(','));
  assert.deepEqual(s.redirects?.chain, [
    `http://go.test:${port}/r`,
    `http://login.paypa1.test:${port}/login`,
  ]);
  assert.ok(s.page?.thirdPartySites.includes('other.test'), JSON.stringify(s.page));
  assert.ok(s.tlsSupported);
  assert.equal(s.tls, null);

  // TLS details from webRequest.getSecurityInfo.
  await ff.switchTo(webTab);
  await ff.goto(`https://secure.test:${httpsPort}/`);
  const t = await report(`https://secure.test/*`, (x) => x.tls !== null);
  assert.match(t.tls?.protocol ?? '', /^TLSv1\.[23]$/);
  assert.equal(t.tls?.subject, 'NoAd Test');
  assert.ok(['secure', 'weak', 'broken', 'insecure'].includes(t.tls?.state ?? ''));
});

void test('Phase 7: Reader view over the corpus, page restored exactly, keys, prefs, auto, CSP', async () => {
  type ReaderState = {
    active: boolean;
    title: string | null;
    ms: number;
    error: string | null;
    prefs: { fontSize: number; theme: string } | null;
  };
  const expected = JSON.parse(
    readFileSync(new URL('../fixtures/articles/expected.json', import.meta.url), 'utf8'),
  ) as Record<string, { article: boolean; title?: string }>;
  const files = readdirSync(new URL('../fixtures/articles/pages/', import.meta.url))
    .filter((f) => expected[f]?.article)
    .sort();
  const tabOf = async (path: string) => {
    await ff.switchTo(extTab);
    return ff.run<number>(
      'return (await browser.tabs.query({ url: args[0] }))[0]?.id ?? -1;',
      `http://news.test${path}`,
    );
  };
  const html = () => ff.run<string>('return document.documentElement.outerHTML;');
  const times: number[] = [];
  for (const file of files) {
    await site(`/reader/${file}`);
    // Cosmetic filtering may still shorten the page just after load: scroll a little and let it settle.
    await ff.run('window.scrollTo(0, 120); await new Promise((r) => setTimeout(r, 50));');
    const scroll = await ff.run<number>('return window.scrollY;');
    const before = await html();
    const tabId = await tabOf(`/reader/${file}`);
    const on = await rpc<ReaderState>('reader.toggle', { tabId });
    assert.equal(on.active, true, file);
    assert.equal(on.title, expected[file]?.title, file);
    times.push(on.ms);
    await ff.switchTo(webTab);
    assert.equal(await ff.run('return document.querySelector("noad-reader")?.shadowRoot ?? "none";'), 'none');
    const off = await rpc<ReaderState>('reader.toggle', { tabId });
    assert.equal(off.active, false);
    await ff.switchTo(webTab);
    assert.equal(await html(), before, `${file}: DOM restored`);
    assert.equal(await ff.run<number>('return window.scrollY;'), scroll, `${file}: scroll restored`);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.ceil(times.length * 0.95) - 1]!;
  console.log(
    `reader activation (ms): median ${times[times.length >> 1]!.toFixed(1)}, p95 ${p95.toFixed(1)}, max ${times.at(-1)!.toFixed(1)}`,
  );
  assert.ok(p95 < 250, `p95 ${p95} ms`);

  // Keys: "+" is saved as the default; Escape closes.
  await site('/reader/04-blog-sourdough.html');
  const tabId = await tabOf('/reader/04-blog-sourdough.html');
  await rpc('reader.toggle', { tabId });
  await ff.switchTo(webTab);
  await ff.keys('+', '+');
  let size = 0;
  for (let i = 0; i < 30 && size !== 21; i++) {
    size = (await rpc<{ defaults: { fontSize: number } }>('reader.get')).defaults.fontSize;
    if (size !== 21) await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(size, 21);
  await ff.switchTo(webTab);
  await ff.keys('\uE00C');
  assert.equal((await rpc<ReaderState>('reader.state', { tabId })).active, false);

  // Not an article: a message, nothing else changes.
  await site('/reader/34-not-article-search.html');
  const fail = await rpc<ReaderState>('reader.toggle', {
    tabId: await tabOf('/reader/34-not-article-search.html'),
  });
  assert.equal(fail.active, false);
  assert.match(fail.error ?? '', /not an article/);
  await ff.switchTo(webTab);
  assert.equal(await ff.run('return document.body.hasAttribute("inert");'), false);

  // Auto-activation on the site's article pages.
  await rpc('reader.setSite', { host: 'news.test', patch: { auto: true } });
  await site('/reader/13-minimal-solar.html');
  let active = false;
  for (let i = 0; i < 50 && !active; i++) {
    active = (await rpc<ReaderState>('reader.state', { tabId: await tabOf('/reader/13-minimal-solar.html') }))
      .active;
    if (!active) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(active, 'auto-activation');
  await rpc('reader.setSite', { host: 'news.test', patch: { auto: false } });

  // Strict CSP: the overlay's styles still apply (sepia background).
  await rpc('reader.setDefaults', { theme: 'sepia' });
  await site('/reader-csp/01-news-bees.html');
  const on = await rpc<ReaderState>('reader.toggle', { tabId: await tabOf('/reader-csp/01-news-bees.html') });
  assert.equal(on.active, true);
  await ff.switchTo(webTab);
  const png = await ff.screenshot();
  assert.deepEqual(pngPixel(png, 5, png.readUInt32BE(20) - 5), { r: 0xf4, g: 0xea, b: 0xd5 });
  await rpc('reader.toggle', { tabId: await tabOf('/reader-csp/01-news-bees.html') });

  // Bundled fonts under the strict CSP: added while open (code blocks ask for the monospace one), removed on close.
  await rpc('reader.setDefaults', { theme: 'cyberpunk', fontFamily: 'sans' });
  await site('/reader-csp/30-docs-csv.html');
  const csvTab = await tabOf('/reader-csp/30-docs-csv.html');
  const faces = async () => {
    await ff.switchTo(webTab);
    return ff.run<string[]>(
      'return [...new Set([...document.fonts].filter((f) => f.family.includes("NoAd")).map((f) => f.family.replace(/"/g, "") + "/" + f.status))].sort();',
    );
  };
  assert.equal((await rpc<ReaderState>('reader.toggle', { tabId: csvTab })).active, true);
  let seen: string[] = [];
  for (let i = 0; i < 50 && seen.length < 3; i++) {
    seen = await faces();
    if (seen.length < 3) await new Promise((r) => setTimeout(r, 100));
  }
  assert.deepEqual(seen, ['NoAd Atkinson/loaded', 'NoAd JetBrains Mono/loaded', 'NoAd Space Grotesk/loaded']);
  await rpc('reader.toggle', { tabId: csvTab });
  assert.deepEqual(await faces(), []);
  await rpc('reader.setDefaults', { theme: 'auto', fontSize: 19, fontFamily: 'serif' });
});

void test('Phase 8: shortcut keys, "may be broken" signs, list recommendations', async () => {
  // The suggested keys Firefox accepted (Chromium refuses some Alt+Shift letters).
  await ff.switchTo(extTab);
  const commands = await ff.run<{ name: string; shortcut: string }[]>(
    'return (await browser.commands.getAll()).map((c) => ({ name: c.name, shortcut: c.shortcut ?? "" }));',
  );
  const keys = Object.fromEntries(commands.map((c) => [c.name, c.shortcut]));
  assert.equal(keys['toggle-reader'], 'Alt+Shift+M');
  assert.equal(keys['open-dashboard'], 'Alt+Shift+D');
  assert.equal(keys['pause-site'], 'Alt+Shift+O');
  assert.equal(keys['start-picker'], 'Alt+Shift+E');

  type Info = { breakage: string[]; firstPartyBlocks: number };
  const tabOfUrl = async (prefix: string) => {
    await ff.switchTo(extTab);
    return ff.run<number>(
      'return (await browser.tabs.query({})).find((t) => t.url?.startsWith(args[0]))?.id ?? -1;',
      prefix,
    );
  };
  const info = async (path: string) =>
    rpc<Info>('page.info', { tabId: await tabOfUrl(`http://news.test:${port}${path}`) });
  const waitFor = async (check: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(what);
  };

  await site('/wall');
  await waitFor(async () => (await info('/wall')).breakage.includes('anti-adblock'), 'anti-adblock message');
  await site('/broken');
  await waitFor(async () => (await info('/broken')).firstPartyBlocks >= 3, 'first-party blocks');
  assert.ok((await info('/broken')).breakage.includes('first-party'));
  await site('/broken');
  await site('/broken');
  await waitFor(async () => (await info('/broken')).breakage.includes('reloads'), 'quick reloads');

  // Recommendations: nothing counted while off; counts with the setting on.
  type View = { enabled: boolean; pages: number; consentPages: number; items: { id: string }[] };
  await site('/wall?0');
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await rpc<View>('recommendations.get')).pages, 0);
  await rpc('config.update', { recommendations: { enabled: true } });
  for (let i = 1; i <= 5; i++) {
    await site(`/wall?${i}`);
    await waitFor(async () => (await rpc<View>('recommendations.get')).pages === i, `page ${i} counted`);
  }
  const view = await rpc<View>('recommendations.get');
  assert.equal(view.consentPages, 5);
  assert.deepEqual(
    view.items.map((i) => i.id),
    ['cookies'],
  );
  await rpc('config.update', { recommendations: { enabled: false } });
  assert.equal((await rpc<View>('recommendations.get')).enabled, false);
});

void test('Phase 9: the CLI and the live engine decide the shared corpus alike; draft rules', async () => {
  // The CLI reads the extension's own settings and local lists from a NoAd backup.
  const dir = mkdtempSync(`${tmpdir()}/noad-parity-`);
  const backup = await rpc('backup.export');
  writeFileSync(`${dir}/backup.json`, JSON.stringify(backup));
  const corpus = parityCorpus();
  writeFileSync(`${dir}/corpus.jsonl`, corpusJsonl(corpus));
  const out = execFileSync(
    process.execPath,
    [
      `${root}dist/cli/noad.mjs`,
      'test-url',
      '--corpus',
      `${dir}/corpus.jsonl`,
      '--backup',
      `${dir}/backup.json`,
      '--target',
      'firefox',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  type V = { action: string; rule: string | null; list: string | null };
  const cli = out
    .trim()
    .split('\n')
    .map((l) => (JSON.parse(l) as { firefox: V }).firefox);
  assert.equal(cli.length, corpus.length);
  type Sim = { engine: { firefox?: { action: string; rule: { raw: string; listId: string } | null } } };
  const differences: string[] = [];
  const counts: Record<string, number> = {};
  for (const [i, s] of corpus.entries()) {
    const request = { url: s.url, type: s.type, ...(s.initiator ? { initiator: s.initiator } : {}) };
    const e = (await rpc<Sim>('rules.simulate', { request })).engine.firefox;
    assert.ok(e, 'the Firefox engine answers');
    const c = cli[i]!;
    counts[e.action] = (counts[e.action] ?? 0) + 1;
    if (e.action !== c.action || (e.rule?.raw ?? null) !== c.rule || (e.rule?.listId ?? null) !== c.list) {
      differences.push(
        `${s.type} ${s.url}: extension ${e.action} ${e.rule?.raw ?? ''}, CLI ${c.action} ${c.rule ?? ''}`,
      );
    }
  }
  console.log(`parity (Firefox): ${corpus.length} requests`, counts);
  assert.deepEqual(differences, []);
  assert.ok((counts['block'] ?? 0) > 100);

  // Draft rules: tested without saving, in the user tiers.
  type Draft = Sim & { draft: { rules: number } | null };
  const request = {
    url: 'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    type: 'script',
    initiator: 'https://news.example.org/',
  };
  const d = await rpc<Draft>('rules.simulate', { request, draft: '@@||doubleclick.net^' });
  assert.equal(d.engine.firefox?.action, 'allow');
  assert.equal(d.draft?.rules, 1);
  const again = await rpc<Sim>('rules.simulate', { request });
  // Without the draft: blocked (EasyList redirects it to a neutered gpt.js).
  assert.ok(['block', 'redirect'].includes(again.engine.firefox?.action ?? ''));
});

void test('Phase 9: temporary rules win over the lists in the engine, then go away', async () => {
  await site();
  assert.equal(await loadScript(`${AD()}?t1`), 'blocked');
  await rpc('sessionRules.add', { filter: '@@||adserver.test^' });
  await rpc('sessionRules.add', { filter: `||${new URL(LIB()).hostname}^` });
  assert.equal(await loadScript(`${AD()}?t2`), 'loaded');
  assert.equal(await loadScript(`${LIB()}?t2`), 'blocked');
  const view = await rpc<{ supported: boolean; rules: { filter: string }[] }>('sessionRules.get');
  assert.equal(view.supported, true);
  assert.equal(view.rules.length, 2);
  await rpc('sessionRules.clear');
  assert.equal(await loadScript(`${AD()}?t3`), 'blocked');
  assert.equal(await loadScript(`${LIB()}?t3`), 'loaded');
});

void test('Phase 10: performance measured inside Firefox (Dashboard → Performance data)', async () => {
  type Perf = {
    startupMs: number | null;
    engine: {
      lastBuild: { ms: number; lists: number; cached: number } | null;
      requests: { samples: number; p50: number; p95: number; max: number } | null;
    } | null;
    contentScripts: { samples: number; p50: number; p95: number } | null;
    storageBytes: number | null;
  };
  // Medium again after another mode: its lists come from the compiled-segment cache.
  await protect('protection.update', { mode: 'strong' });
  await protect('protection.update', { mode: 'medium' });
  await site();
  for (let i = 0; i < 20; i++) await loadScript(`${LIB()}?perf${i}`);
  const p = await rpc<Perf>('perf.get');
  console.log(
    `Firefox performance: startup ${p.startupMs} ms;`,
    `engine build ${p.engine?.lastBuild?.ms} ms (${p.engine?.lastBuild?.cached}/${p.engine?.lastBuild?.lists} lists from cache);`,
    `request handler p50 ${p.engine?.requests?.p50} ms, p95 ${p.engine?.requests?.p95} ms over ${p.engine?.requests?.samples};`,
    `content scripts ${JSON.stringify(p.contentScripts)};`,
    `storage ${p.storageBytes} bytes`,
  );
  const build = p.engine?.lastBuild;
  assert.ok(build && build.cached === build.lists, 'Medium restored from the cache');
  // ARCHITECTURE §10: restore under 50 ms in Node; a browser is slower, so gate at 500 ms.
  assert.ok(build.ms < 500, `restore took ${build.ms} ms`);
  assert.ok((p.engine?.requests?.p95 ?? Infinity) < 5, 'request handler p95 under 5 ms');
});

void test('Pop-ups: $popup filters close the new tab; other pop-ups stay open', async () => {
  await protect('protection.update', { enabled: true, mode: 'medium' });
  await site('/');
  const opened = (url: string, blank: boolean) =>
    ff.run<boolean>(
      `return await new Promise((resolve) => {
         const w = window.open(args[1] ? 'about:blank' : args[0], '_blank');
         if (w === null) return resolve(false);
         if (args[1]) setTimeout(() => { w.location.href = args[0]; }, 100);
         const started = Date.now();
         const tick = () => {
           if (w.closed) return resolve(true);
           if (Date.now() - started > 4000) { w.close(); return resolve(false); }
           setTimeout(tick, 50);
         };
         tick();
       });`,
      url,
      blank,
    );
  // EasyList: ||popads.net^$popup
  assert.equal(await opened(`http://www.popads.net:${port}/pop?id=1`, false), true);
  await ff.switchTo(webTab);
  assert.equal(await opened(`http://www.popads.net:${port}/pop?id=2`, true), true);
  await ff.switchTo(webTab);
  assert.equal(await opened(`http://friends.test:${port}/article`, false), false);
  await ff.switchTo(webTab);
});

void test('Pop-up guard: a player in a srcdoc frame, and a tab-under', async () => {
  const until = async <T>(get: () => Promise<T>, want: T, what: string) => {
    let got = await get();
    for (let n = 0; got !== want && n < 50; n++) {
      await new Promise((r) => setTimeout(r, 100));
      got = await get();
    }
    assert.equal(got, want, what);
  };
  const recent = async (path: string) => {
    await ff.switchTo(extTab);
    return ff.run<{ kind: string; why: string }[]>(
      `const t = (await browser.tabs.query({})).find((x) => x.url === args[0]);
       const r = await browser.runtime.sendMessage({ noad: 1, method: 'popups.recent', params: { tabId: t.id } });
       return r.result.items;`,
      `http://news.test:${port}${path}`,
    );
  };
  await site('/srcdoc');
  await new Promise((r) => setTimeout(r, 300));
  await ff.mouse(100, 100, true);
  await until(async () => (await recent('/srcdoc'))[0]?.kind, 'guard', 'srcdoc pop-up');

  await ff.switchTo(webTab);
  await site('/under');
  await ff.run('window.kept = true;');
  await ff.mouse(100, 100, true);
  await until(
    async () => (await recent('/under'))[0]?.why.includes('NoAd kept this page'),
    true,
    'tab-under',
  );
  await new Promise((r) => setTimeout(r, 1500));
  await ff.switchTo(webTab);
  assert.equal(await ff.url(), `http://news.test:${port}/under`);
  assert.equal(await ff.run<boolean>('return window.kept === true;'), true, 'no reload');
});
