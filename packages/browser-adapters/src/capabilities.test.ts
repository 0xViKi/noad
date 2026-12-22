import { describe, expect, it } from 'vitest';
import { detectBrowser, probeCapabilities, readDnrLimits } from './capabilities.ts';
import { createFakeApi } from './testing.ts';

const DNR = {
  MAX_NUMBER_OF_STATIC_RULESETS: 100,
  MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 50,
  GUARANTEED_MINIMUM_STATIC_RULES: 30000,
  MAX_NUMBER_OF_DYNAMIC_RULES: 30000,
  MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES: 5000,
  MAX_NUMBER_OF_SESSION_RULES: 5000,
  MAX_NUMBER_OF_REGEX_RULES: 1000,
};

describe('detectBrowser', () => {
  it('prefers specific Chromium brands over generic ones', async () => {
    const api = createFakeApi();
    const info = await detectBrowser(api, {
      brands: [
        { brand: 'Not=A?Brand', version: '24' },
        { brand: 'Chromium', version: '140' },
        { brand: 'Brave', version: '140' },
      ],
    });
    expect(info).toEqual({ name: 'Brave', majorVersion: 140, engineVersion: 140 });
  });
  it('falls back to the user agent string', async () => {
    const info = await detectBrowser(createFakeApi(), {
      userAgent: 'Mozilla/5.0 (X11) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    });
    expect(info).toEqual({ name: 'Microsoft Edge', majorVersion: 131, engineVersion: 131 });
  });
  it('uses runtime.getBrowserInfo on Firefox', async () => {
    const api = createFakeApi();
    api.runtime.getBrowserInfo = () => Promise.resolve({ name: 'Firefox', version: '143.0.1' });
    expect(await detectBrowser(api, {})).toEqual({ name: 'Firefox', majorVersion: 143, engineVersion: 143 });
  });
});

describe('browsers with their own version numbers', () => {
  const vivaldiUa =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Vivaldi/7.3.3635.7';
  it('keeps the engine version apart (Vivaldi 7 on Chromium 134)', async () => {
    expect(await detectBrowser(createFakeApi(), { userAgent: vivaldiUa })).toEqual({
      name: 'Vivaldi',
      majorVersion: 7,
      engineVersion: 134,
    });
    const viaBrands = await detectBrowser(createFakeApi(), {
      userAgent: vivaldiUa,
      brands: [
        { brand: 'Vivaldi', version: '7' },
        { brand: 'Chromium', version: '134' },
      ],
    });
    expect(viaBrands).toEqual({ name: 'Vivaldi', majorVersion: 7, engineVersion: 134 });
  });

  it('judges version-gated APIs by the engine (user scripts in Vivaldi 7)', async () => {
    const api = createFakeApi({
      manifest: { permissions: ['userScripts'] },
      granted: { permissions: ['userScripts'] },
      extra: { userScripts: { getScripts: () => Promise.resolve([]) } },
    });
    const r = await probeCapabilities({ api, target: 'chromium', env: { userAgent: vivaldiUa } });
    expect(r.entries.find((e) => e.id === 'userScripts')?.level).toBe('full');
  });
});

describe('readDnrLimits', () => {
  it('reads constants from the browser and nulls missing ones', () => {
    const api = createFakeApi({ extra: { declarativeNetRequest: { MAX_NUMBER_OF_REGEX_RULES: 1000 } } });
    expect(readDnrLimits(api)).toMatchObject({ maxRegexRules: 1000, maxDynamicRules: null });
    expect(readDnrLimits(createFakeApi())).toBeNull();
  });
});

describe('probeCapabilities', () => {
  const byId = (r: Awaited<ReturnType<typeof probeCapabilities>>) =>
    Object.fromEntries(r.entries.map((e) => [e.id, e]));

  it('reports a Phase 2 Chromium build honestly', async () => {
    const api = createFakeApi({
      manifest: { version: '0.1.0', permissions: ['storage', 'declarativeNetRequest'] },
      extra: { declarativeNetRequest: DNR },
    });
    const report = await probeCapabilities({
      api,
      target: 'chromium',
      env: { brands: [{ brand: 'Google Chrome', version: '140' }] },
      now: () => 42,
    });
    const e = byId(report);
    expect(report.generatedAt).toBe(42);
    expect(report.dnrLimits?.maxDynamicRules).toBe(30000);
    expect(e['dnr']?.level).toBe('full');
    expect(e['webRequest.blocking']?.level).toBe('unsupported');
    expect(e['dns.resolve']?.level).toBe('unsupported');
    expect(e['dnr.ruleMatchedDebug']?.level).toBe('not-requested');
    expect(e['scripting.mainWorld']?.level).toBe('not-requested');
    expect(e['cosmetic']?.level).toBe('not-requested');
    expect(e['hostAccess']?.level).toBe('needs-permission');
  });

  it('reports Firefox-only APIs when permitted and present', async () => {
    const api = createFakeApi({
      manifest: {
        version: '0.1.0',
        permissions: ['webRequest', 'webRequestBlocking', 'webRequestFilterResponse', 'dns'],
      },
      granted: { origins: ['<all_urls>'] },
      extra: {
        webRequest: { filterResponseData: () => {}, getSecurityInfo: () => {} },
        dns: { resolve: () => {} },
      },
    });
    api.runtime.getBrowserInfo = () => Promise.resolve({ name: 'Firefox', version: '140.0' });
    const e = byId(await probeCapabilities({ api, target: 'firefox', env: {} }));
    expect(e['webRequest.blocking']?.level).toBe('full');
    expect(e['webRequest.filterResponseData']?.level).toBe('full');
    expect(e['dns.resolve']?.level).toBe('full');
    expect(e['contentSettings']?.level).toBe('unsupported');
    expect(e['hostAccess']?.level).toBe('full');
  });

  it('distinguishes optional permissions that are not granted', async () => {
    const api = createFakeApi({
      manifest: { optional_permissions: ['downloads'] },
      extra: { downloads: {} },
    });
    const e = byId(await probeCapabilities({ api, target: 'chromium', env: {} }));
    expect(e['downloads']?.level).toBe('needs-permission');
    api.granted.permissions.push('downloads');
    const e2 = byId(await probeCapabilities({ api, target: 'chromium', env: {} }));
    expect(e2['downloads']?.level).toBe('full');
  });

  it('reports partial host access for individual origins', async () => {
    const api = createFakeApi({ granted: { origins: ['https://example.com/*'] } });
    const r = await probeCapabilities({ api, target: 'chromium', env: {} });
    expect(r.hostAccess).toEqual({ allSites: false, origins: ['https://example.com/*'] });
    expect(byId(r)['hostAccess']?.level).toBe('partial');
  });

  it('reports user scripts as allowed only when a call to the API works', async () => {
    const probe = async (userScripts?: Record<string, unknown>) => {
      const api = createFakeApi({
        manifest: { permissions: ['userScripts'] },
        granted: { permissions: ['userScripts'] },
        extra: userScripts === undefined ? {} : { userScripts },
      });
      return byId(await probeCapabilities({ api, target: 'chromium', env: {} }))['userScripts']?.level;
    };
    expect(await probe(undefined)).toBe('needs-permission');
    // Shown before calls work (seen in some Chromium browsers).
    expect(await probe({ getScripts: () => Promise.reject(new Error('not allowed')) })).toBe(
      'needs-permission',
    );
    expect(await probe({ getScripts: () => Promise.resolve([]) })).toBe('full');
  });
});
