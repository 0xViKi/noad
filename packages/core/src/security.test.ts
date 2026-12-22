import { createFakeApi, fakeEvent } from '@noad/browser-adapters/testing';
import type { RpcCallContext } from '@noad/browser-adapters';
import type { SecurityFacts, StatsSummary } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { distinguishedName, SecurityService, tlsFromSecurityInfo } from './security.ts';

const counts = { ads: 2, trackers: 3, threats: 0, other: 0 };
const summary = (): Promise<StatsSummary> =>
  Promise.resolve({
    page: counts,
    recent: [],
    pageDomains: [],
    pageUnlisted: 0,
    today: counts,
    total: counts,
    since: 0,
    last7: [],
    topDomain: null,
  });

const facts = (over: Partial<SecurityFacts> = {}): SecurityFacts => ({
  forms: [],
  hosts: ['cdn.shop.example', 'www.google-analytics.com', 'fonts.gstatic.com', 'static.other.example'],
  mixed: 0,
  permissions: { geolocation: 'granted', notifications: 'prompt' },
  ...over,
});

function setup(target: 'chromium' | 'firefox' = 'chromium', tabUrl = 'https://shop.example/cart') {
  const events = {
    onBeforeRequest: fakeEvent<(d: never) => void>(),
    onBeforeRedirect: fakeEvent<(d: never) => void>(),
    onHeadersReceived: fakeEvent<(d: never) => unknown>(),
  };
  const api = createFakeApi({
    manifest: { optional_permissions: ['downloads'] },
    extra: {
      webRequest: {
        ...events,
        getSecurityInfo: () =>
          Promise.resolve({
            state: 'secure',
            protocolVersion: 'TLSv1.3',
            cipherSuite: 'TLS_AES_128_GCM_SHA256',
            hsts: true,
            certificates: [
              {
                subject: 'CN=shop.example',
                issuer: "CN=R11,O=Let's Encrypt,C=US",
                validity: { end: 1_900_000_000_000 },
              },
            ],
          }),
      },
    },
  });
  let url = tabUrl;
  api.tabs.get = () => Promise.resolve({ id: 7, url });
  const svc = new SecurityService({ api, target, summary });
  return { api, svc, events, setUrl: (u: string) => (url = u) };
}

const ctx = (url: string, frameId = 0): RpcCallContext => ({
  tabId: 7,
  frameId,
  url,
  sender: 'content-script',
});

describe('SecurityService.site', () => {
  it('reports host, page facts, blocked counts and a score', async () => {
    const { svc } = setup();
    svc.report(ctx('https://shop.example/cart#top'), facts());
    const s = await svc.site(7);
    expect(s?.host).toBe('shop.example');
    expect(s?.page?.thirdPartySites).toEqual(['google-analytics.com', 'gstatic.com', 'other.example']);
    expect(s?.page?.permissions.find((p) => p.name === 'geolocation')?.state).toBe('granted');
    expect(s?.page?.permissions.find((p) => p.name === 'midi')?.state).toBe('unsupported');
    expect(s?.blocked).toEqual(counts);
    // trackers 6 + ads 2 + third parties 1 + geolocation 5
    expect(s?.score.score).toBe(86);
    expect(s?.score.notMeasured).toEqual([]);
    expect(s?.tlsSupported).toBe(false);
  });

  it('ignores facts from sub-frames and from an earlier page', async () => {
    const { svc, setUrl } = setup();
    svc.report(ctx('https://shop.example/cart', 3), facts());
    expect((await svc.site(7))?.page).toBeNull();
    svc.report(ctx('https://shop.example/cart'), facts());
    setUrl('https://shop.example/checkout');
    const s = await svc.site(7);
    expect(s?.page).toBeNull();
    expect(s?.score.notMeasured).toHaveLength(3);
  });

  it('adds login findings from the page facts', async () => {
    const { svc, setUrl } = setup();
    setUrl('http://shop.example/login');
    svc.report(
      ctx('http://shop.example/login'),
      facts({ forms: [{ action: 'http://shop.example/s', hasPassword: true }] }),
    );
    const s = await svc.site(7);
    expect(s?.findings[0]?.code).toBe('password-over-http');
    expect(s?.https).toBe(false);
    expect(s?.score.items.find((i) => i.id === 'warnings')?.points).toBe(25);
  });

  it('flags a lookalike host', async () => {
    const { svc, setUrl } = setup();
    setUrl('https://paypal.com.account-check.xyz/');
    const s = await svc.site(7);
    expect(s?.findings[0]).toMatchObject({ code: 'brand-in-subdomain', confidence: 'high' });
  });

  it('records the redirect chain of the page', async () => {
    const { svc, events, setUrl } = setup();
    expect(svc.observe()).toBe(true);
    expect(svc.observe()).toBe(true); // once
    expect(events.onBeforeRequest.listeners).toHaveLength(1);
    const d = (url: string, more = {}) =>
      ({ requestId: '1', tabId: 7, type: 'main_frame', url, ...more }) as never;
    events.onBeforeRequest.listeners[0]?.(d('https://bit.ly/x'));
    events.onBeforeRedirect.listeners[0]?.(d('https://bit.ly/x', { redirectUrl: 'http://a.example/' }));
    events.onBeforeRequest.listeners[0]?.(d('http://a.example/'));
    events.onBeforeRedirect.listeners[0]?.(
      d('http://a.example/', { redirectUrl: 'https://shop.example/landing' }),
    );
    events.onHeadersReceived.listeners[0]?.(d('https://shop.example/landing'));
    setUrl('https://shop.example/landing');
    const s = await svc.site(7);
    expect(s?.redirects).toEqual({
      chain: ['https://bit.ly/x', 'http://a.example/', 'https://shop.example/landing'],
      hops: 2,
      crossSiteHops: 2,
    });
    expect(s?.findings.map((f) => f.code)).toEqual(['redirect-downgrade', 'redirect-shortener']);
  });

  it('reads TLS details on Firefox', async () => {
    const { svc, events } = setup('firefox');
    svc.observe();
    const listener = events.onHeadersReceived.listeners[0] as (d: never) => Promise<unknown>;
    await listener({
      requestId: '9',
      tabId: 7,
      type: 'main_frame',
      url: 'https://shop.example/cart',
    } as never);
    const s = await svc.site(7);
    expect(s?.tlsSupported).toBe(true);
    expect(s?.tls).toEqual({
      state: 'secure',
      protocol: 'TLSv1.3',
      cipher: 'TLS_AES_128_GCM_SHA256',
      subject: 'shop.example',
      issuer: "Let's Encrypt",
      validUntil: 1_900_000_000_000,
      hsts: true,
      error: null,
    });
  });

  it('gives null for non-web pages and unknown tabs', async () => {
    const { svc, setUrl } = setup();
    setUrl('about:blank');
    expect(await svc.site(7)).toBeNull();
  });
});

describe('TLS helpers', () => {
  it('reads organisation or common name', () => {
    expect(distinguishedName('CN=a.example,O="Example, Inc.",C=US')).toBe('Example, Inc.');
    expect(distinguishedName('CN=R11')).toBe('R11');
    expect(distinguishedName(undefined)).toBeNull();
  });

  it('maps unknown states to insecure', () => {
    expect(tlsFromSecurityInfo({ state: 'odd' }).state).toBe('insecure');
    expect(tlsFromSecurityInfo({ state: 'weak', protocolVersion: 'unknown' }).protocol).toBeNull();
  });
});

describe('checkAddress', () => {
  const { svc } = setup();
  it('accepts a bare host or a URL', () => {
    expect(svc.checkAddress('paypa1.com').findings[0]?.code).toBe('homograph-brand');
    expect(svc.checkAddress(' https://xn--pypal-4ve.com/login ').unicodeHost).toBe('pаypal.com');
    expect(svc.checkAddress('https://www.paypal.com/').ownedBy).toBe('PayPal');
  });
  it('notes HTTP and rejects other schemes', () => {
    expect(svc.checkAddress('http://shop.example/').findings.map((f) => f.code)).toEqual([
      'password-over-http',
    ]);
    expect(() => svc.checkAddress('ftp://files.example/')).toThrow(/http or https/);
    expect(() => svc.checkAddress('http://')).toThrow(/not a valid/);
  });
});

describe('downloads', () => {
  it('reports the permission state and watches once granted', async () => {
    const { api, svc } = setup();
    expect((await svc.downloads()).permission).toBe('not-granted');
    const onChanged = fakeEvent<(d: { id: number; filename?: { current?: string } }) => void>();
    api.downloads = {
      onChanged,
      search: () =>
        Promise.resolve([
          { id: 4, url: 'http://files.example/invoice.pdf.exe', filename: '/home/u/invoice.pdf.exe' },
        ]),
    };
    api.granted.permissions.push('downloads');
    expect((await svc.downloads()).permission).toBe('granted');
    onChanged.listeners[0]?.({ id: 4, filename: { current: '/home/u/invoice.pdf.exe' } });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const items = (await svc.downloads()).items;
    expect(items).toHaveLength(1);
    expect(items[0]?.filename).toBe('invoice.pdf.exe');
    expect(items[0]?.findings[0]?.code).toBe('download-double-extension');
    expect(items[0]?.findings.map((f) => f.code)).toContain('download-over-http');
  });

  it('marks downloads from threat-listed hosts and checks each once', async () => {
    const api = createFakeApi();
    const svc = new SecurityService({
      api,
      target: 'chromium',
      summary,
      threatList: (h) => Promise.resolve(h === 'bad.example' ? 'urlhaus' : null),
    });
    const c = await svc.checkDownload({ id: 1, url: 'https://bad.example/a.zip', filename: 'a.zip' });
    expect(c?.findings[0]?.code).toBe('download-threat-host');
    expect(
      await svc.checkDownload({ id: 1, url: 'https://bad.example/a.zip', filename: 'a.zip' }),
    ).toBeNull();
    expect((await svc.downloads()).permission).toBe('unsupported');
    // A file saved under a temporary id is judged by the name in the address.
    const tmp = await svc.checkDownload({
      id: 2,
      url: 'https://files.example/get/report.pdf.scr',
      filename: '/tmp/16278bd6',
    });
    expect(tmp?.filename).toBe('report.pdf.scr');
    expect(tmp?.findings[0]?.code).toBe('download-double-extension');
  });
});
