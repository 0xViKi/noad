import { compileDnr } from '@noad/rule-compiler';
import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import { describe, expect, it, vi } from 'vitest';
import type { ExtensionApi } from './api.ts';
import { type DeltaCache, createDeltaProvider } from './dnr-delta.ts';

function compile(text: string) {
  const { network } = parseList(text, {
    listId: 'easylist',
    layer: 'subscription',
    env: defaultPreprocessorEnv('chromium', 'dnr'),
    maxDiagnostics: 0,
  });
  return compileDnr(network, { maxRules: 30_000, maxRegexRules: 1000, regexVerdict: () => true }).rules;
}

function memoryCache(): DeltaCache & { map: Map<string, ArrayBuffer> } {
  const map = new Map<string, ArrayBuffer>();
  return {
    map,
    get: (k) => Promise.resolve(map.get(k)),
    put: (k, v) => {
      map.set(k, v);
      return Promise.resolve();
    },
    delete: (k) => {
      map.delete(k);
      return Promise.resolve();
    },
    keys: (prefix = '') => Promise.resolve([...map.keys()].filter((k) => k.startsWith(prefix))),
  };
}

function fakeApi(supported: (re: string) => boolean) {
  const isRegexSupported = vi.fn((o: { regex: string }) =>
    Promise.resolve({ isSupported: supported(o.regex) }),
  );
  return {
    api: { declarativeNetRequest: { isRegexSupported } } as unknown as ExtensionApi,
    isRegexSupported,
  };
}

const STATIC = '||ads.example^\n||track.example^$third-party\n/banner\\d+/\n';

describe('createDeltaProvider', () => {
  it('returns null while the bundled version is current', async () => {
    const { api } = fakeApi(() => true);
    const delta = createDeltaProvider({
      api,
      activeVersion: () => Promise.resolve(null),
      loadStatic: () => Promise.resolve(compile(STATIC)),
    });
    expect(await delta('easylist')).toBeNull();
  });

  it('disables removed rules and adds new ones, checking only regexes the build did not', async () => {
    const staticRules = compile(STATIC);
    const { api, isRegexSupported } = fakeApi((re) => re !== 'bad(?=x)');
    const next = `${STATIC.replace('||ads.example^\n', '')}||new.example^\n/promo\\d+/\n/bad(?=x)/\n`;
    const delta = createDeltaProvider({
      api,
      activeVersion: () => Promise.resolve({ version: 'v2', text: () => Promise.resolve(next) }),
      loadStatic: () => Promise.resolve(staticRules),
    });
    const d = (await delta('easylist'))!;
    // Plain hostname rules are packed: the pack that held ads.example is replaced.
    const removed = staticRules.find((r) => r.condition.requestDomains?.includes('ads.example'))!;
    expect(d.disable).toEqual([removed.id]);
    const added = d.add.flatMap((r) => r.condition.requestDomains ?? [r.condition.regexFilter]);
    expect(added).toContain('new.example');
    expect(added).not.toContain('ads.example');
    expect(added).toContain('promo\\d+');
    // The unsupported regex is left out; the static one was never re-checked.
    expect(added).not.toContain('bad(?=x)');
    const checked = isRegexSupported.mock.calls.map((c) => c[0].regex);
    expect(checked).not.toContain('banner\\d+');
  });

  it('caches per version and keeps only the latest entry', async () => {
    const cache = memoryCache();
    const { api } = fakeApi(() => true);
    let version = 'v2';
    const text = vi.fn(() => Promise.resolve(`${STATIC}||more.example^\n`));
    const delta = createDeltaProvider({
      api,
      activeVersion: () => Promise.resolve({ version, text }),
      loadStatic: () => Promise.resolve(compile(STATIC)),
      cache,
    });
    const first = await delta('easylist');
    const again = await delta('easylist');
    expect(again).toEqual(first);
    expect(text).toHaveBeenCalledTimes(1);
    version = 'v3';
    await delta('easylist');
    expect([...cache.map.keys()]).toEqual(['dnrdelta/easylist/v3/subscription']);
  });

  it('treats every rule of a list without a ruleset as an addition', async () => {
    const { api } = fakeApi(() => true);
    const delta = createDeltaProvider({
      api,
      activeVersion: () =>
        Promise.resolve({ version: 'v1', text: () => Promise.resolve('||a.example^\n||b.example^\n') }),
      loadStatic: () => Promise.resolve([]),
    });
    const d = (await delta('custom-abc'))!;
    expect(d.disable).toEqual([]);
    expect(d.add.length).toBeGreaterThan(0);
  });
});
