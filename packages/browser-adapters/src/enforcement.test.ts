import { rulesetIdsForMode } from '@noad/catalog';
import { describe, expect, it, vi } from 'vitest';
import {
  DnrBackend,
  DnrBlockPoller,
  LayeredBackend,
  PAUSE_RULE_ID,
  RecentEngineBlocks,
  type PolledBlock,
  WebRequestBackend,
  type WebRequestDetails,
  isSitePaused,
  mapResourceType,
  stripParams,
  watchDnrBlocks,
} from './enforcement.ts';
import { createFakeApi, fakeEvent } from './testing.ts';

describe('helpers', () => {
  it('matches paused sites and subdomains', () => {
    expect(isSitePaused(['example.com'], 'www.example.com')).toBe(true);
    expect(isSitePaused(['example.com'], 'notexample.com')).toBe(false);
  });
  it('maps webRequest types', () => {
    expect(mapResourceType('main_frame')).toBe('document');
    expect(mapResourceType('beacon')).toBe('ping');
    expect(mapResourceType('speculative')).toBe('other');
    expect(mapResourceType('constructor')).toBe('other');
  });
  it('strips query parameters', () => {
    const p = { all: false, names: ['utm_source'], patterns: [/^fbclid$/] };
    expect(stripParams('https://a.test/?utm_source=x&id=1&fbclid=2', p)).toBe('https://a.test/?id=1');
    expect(stripParams('https://a.test/?id=1', p)).toBeNull();
    expect(stripParams('https://a.test/?a=1', { all: true, names: [], patterns: [] })).toBe(
      'https://a.test/',
    );
  });
});

function fakeDnr(rulesets: string[]) {
  let enabled: string[] = [];
  let dynamic: { id: number }[] = [];
  const api = createFakeApi({
    manifest: {
      version: '1',
      declarative_net_request: { rule_resources: rulesets.map((id) => ({ id, enabled: false, path: '' })) },
    } as never,
    extra: {
      declarativeNetRequest: {
        getEnabledRulesets: () => Promise.resolve([...enabled]),
        updateEnabledRulesets: (o: { enableRulesetIds?: string[]; disableRulesetIds?: string[] }) => {
          enabled = [
            ...enabled.filter((id) => !o.disableRulesetIds?.includes(id)),
            ...(o.enableRulesetIds ?? []),
          ];
          return Promise.resolve();
        },
        getDynamicRules: () => Promise.resolve([...dynamic]),
        updateDynamicRules: (o: { addRules?: { id: number }[]; removeRuleIds?: number[] }) => {
          dynamic = [...dynamic.filter((r) => !o.removeRuleIds?.includes(r.id)), ...(o.addRules ?? [])];
          return Promise.resolve();
        },
      },
    },
  });
  return { api, enabled: () => enabled, dynamic: () => dynamic };
}

describe('DnrBackend', () => {
  const all = rulesetIdsForMode('aggressive');
  it('enables the rulesets of the mode and switches them off globally', async () => {
    const f = fakeDnr(all);
    const b = new DnrBackend(f.api);
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [] });
    expect(f.enabled().sort()).toEqual(rulesetIdsForMode('medium').sort());
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(f.enabled().sort()).toEqual(rulesetIdsForMode('light').sort());
    await b.apply({ enabled: false, mode: 'light', pausedSites: [] });
    expect(f.enabled()).toEqual([]);
    expect(b.status()).toMatchObject({ kind: 'dnr', ready: true, active: [] });
  });
  it('ignores rulesets the build did not bundle', async () => {
    const f = fakeDnr(['easylist']);
    await new DnrBackend(f.api).apply({ enabled: true, mode: 'aggressive', pausedSites: [] });
    expect(f.enabled()).toEqual(['easylist']);
  });
  it('maintains one allowAllRequests rule for paused sites', async () => {
    const f = fakeDnr(all);
    const b = new DnrBackend(f.api);
    await b.apply({ enabled: true, mode: 'medium', pausedSites: ['a.test', 'b.test'] });
    expect(f.dynamic()).toEqual([
      {
        id: PAUSE_RULE_ID,
        priority: 9000,
        action: { type: 'allowAllRequests' },
        condition: { requestDomains: ['a.test', 'b.test'], resourceTypes: ['main_frame'] },
      },
    ]);
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [] });
    expect(f.dynamic()).toEqual([]);
  });
});

function fakeWebRequest(lists: Record<string, string>) {
  const onBeforeRequest = fakeEvent<(d: WebRequestDetails) => unknown>();
  const onHeadersReceived = fakeEvent<(d: WebRequestDetails) => unknown>();
  const api = createFakeApi({ extra: { webRequest: { onBeforeRequest, onHeadersReceived } } });
  const before = (d: Partial<WebRequestDetails>) =>
    onBeforeRequest.listeners[0]!({
      requestId: '1',
      method: 'GET',
      tabId: 1,
      frameId: 0,
      type: 'script',
      url: '',
      ...d,
    });
  const loadList = vi.fn((id: string) => Promise.resolve(lists[id] ?? ''));
  return { api, before, loadList, onHeadersReceived };
}

describe('WebRequestBackend', () => {
  const lists = {
    easylist: '||ads.example^\n||cdn.example/track.js$redirect=noopjs\n$removeparam=utm_source\n',
    easyprivacy: '||tracker.example^\n',
  };
  const page = (url: string, tabId = 1) => ({ url, type: 'main_frame', tabId });

  it('blocks per mode, waits for the engine on Firefox, and honours pause and off', async () => {
    const f = fakeWebRequest(lists);
    const decisions: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      onDecision: (_d, decision) => decisions.push(decision.action),
    });
    const applied = b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    // Engine still building: Firefox gets a promise that resolves to the decision.
    const pending = f.before({ url: 'https://ads.example/a.js', documentUrl: 'https://news.test/' });
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toEqual({ cancel: true });
    await applied;
    expect(b.status()).toMatchObject({
      ready: true,
      active: ['ubo-unbreak', 'ubo-quick-fixes', 'easylist', 'ubo-filters'],
    });

    expect(
      f.before({ url: 'https://tracker.example/t.js', documentUrl: 'https://news.test/' }),
    ).toBeUndefined();
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [] });
    expect(f.before({ url: 'https://tracker.example/t.js', documentUrl: 'https://news.test/' })).toEqual({
      cancel: true,
    });
    // Redirect resources are not bundled yet: block.
    expect(f.before({ url: 'https://cdn.example/track.js', documentUrl: 'https://news.test/' })).toEqual({
      cancel: true,
    });
    expect(f.before(page('https://news.test/?utm_source=x&id=2'))).toEqual({
      redirectUrl: 'https://news.test/?id=2',
    });

    await b.apply({ enabled: true, mode: 'medium', pausedSites: ['news.test'] });
    f.before(page('https://www.news.test/', 3));
    expect(f.before({ url: 'https://ads.example/a.js', tabId: 3, frameId: 5 })).toBeUndefined();
    expect(
      f.before({ url: 'https://ads.example/a.js', frameAncestors: [{ url: 'https://news.test/' }] }),
    ).toBeUndefined();
    expect(f.before({ url: 'https://ads.example/a.js', documentUrl: 'https://other.test/' })).toEqual({
      cancel: true,
    });

    await b.apply({ enabled: false, mode: 'medium', pausedSites: [] });
    expect(f.before({ url: 'https://ads.example/a.js', documentUrl: 'https://other.test/' })).toBeUndefined();
    expect(decisions).toContain('block');
  });

  it('answers synchronously on Chromium Full and lets requests pass while loading', async () => {
    const f = fakeWebRequest(lists);
    const b = new WebRequestBackend({ api: f.api, target: 'chromium-full', loadList: f.loadList });
    const applied = b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(f.before({ url: 'https://ads.example/a.js', initiator: 'https://news.test' })).toBeUndefined();
    await applied;
    expect(f.before({ url: 'https://ads.example/a.js', initiator: 'https://news.test' })).toEqual({
      cancel: true,
    });
  });

  it('adds $csp headers to documents', async () => {
    const f = fakeWebRequest({ easylist: "||csp.example^$csp=script-src 'none'" });
    const b = new WebRequestBackend({ api: f.api, target: 'firefox', loadList: f.loadList });
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    const res = f.onHeadersReceived.listeners[0]!({
      requestId: '1',
      method: 'GET',
      tabId: 1,
      frameId: 0,
      type: 'main_frame',
      url: 'https://csp.example/',
      responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
    });
    expect(res).toEqual({
      responseHeaders: [
        { name: 'Content-Type', value: 'text/html' },
        { name: 'Content-Security-Policy', value: "script-src 'none'" },
      ],
    });
  });

  it('caches compiled lists and reuses them until the list version changes', async () => {
    const store = new Map<string, ArrayBuffer>();
    const cache = {
      get: (k: string) => Promise.resolve(store.get(k)),
      put: (k: string, v: ArrayBuffer) => (store.set(k, v), Promise.resolve()),
      delete: (k: string) => (store.delete(k), Promise.resolve()),
      keys: (prefix = '') => Promise.resolve([...store.keys()].filter((k) => k.startsWith(prefix))),
    };
    let version = 'v1';
    const make = () => {
      const f = fakeWebRequest(lists);
      const b = new WebRequestBackend({
        api: f.api,
        target: 'firefox',
        loadList: f.loadList,
        listVersion: () => Promise.resolve(version),
        segmentCache: cache,
      });
      return { f, b };
    };
    const first = make();
    await first.b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(first.f.loadList).toHaveBeenCalledTimes(4);
    await vi.waitFor(() => expect(store.size).toBe(4));
    expect([...store.keys()]).toContain(`seg/easylist/v1/firefox-webrequest/1`);

    // A new start (or browser restart) restores every list from the cache.
    const second = make();
    await second.b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(second.f.loadList).not.toHaveBeenCalled();
    expect(second.f.before({ url: 'https://ads.example/a.js', documentUrl: 'https://news.test/' })).toEqual({
      cancel: true,
    });

    // New list versions are recompiled, and the old segments removed.
    version = 'v2';
    const third = make();
    await third.b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(third.f.loadList).toHaveBeenCalledTimes(4);
    await vi.waitFor(() => expect([...store.keys()].every((k) => k.includes('/v2/'))).toBe(true));

    // A corrupt entry is rebuilt instead of failing.
    store.set('seg/easylist/v2/firefox-webrequest/1', new ArrayBuffer(8));
    const fourth = make();
    await fourth.b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(fourth.f.loadList).toHaveBeenCalledWith('easylist');
    expect(fourth.b.status().ready).toBe(true);
  });

  it('reports list loading failures', async () => {
    const f = fakeWebRequest(lists);
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: () => Promise.reject(new Error('missing list')),
    });
    await expect(b.apply({ enabled: true, mode: 'light', pausedSites: [] })).rejects.toThrow('missing list');
    expect(b.status()).toMatchObject({ ready: false, error: 'missing list' });
  });
});

describe('watchDnrBlocks', () => {
  it('reports only blocking rules, including matches seen before the index loads', async () => {
    const onRuleMatchedDebug = fakeEvent<(info: unknown) => void>();
    const api = createFakeApi({ extra: { declarativeNetRequest: { onRuleMatchedDebug } } });
    const blocked: string[] = [];
    let resolve!: (i: Record<string, [number, number][]>) => void;
    const loading = new Promise<Record<string, [number, number][]>>((r) => (resolve = r));
    expect(
      watchDnrBlocks(
        api,
        () => loading,
        (r) => blocked.push(`${r.listId}:${r.url}`),
      ),
    ).toBe(true);
    const fire = (rulesetId: string, ruleId: number, url: string) => {
      for (const l of onRuleMatchedDebug.listeners)
        l({ request: { tabId: 1, url }, rule: { rulesetId, ruleId } });
    };
    fire('easylist', 5, 'https://early.test/');
    resolve({ easylist: [[3, 6]] });
    await loading;
    await Promise.resolve();
    fire('easylist', 2, 'https://allow.test/');
    fire('easylist', 6, 'https://late.test/');
    fire('_dynamic', 1, 'https://paused.test/');
    expect(blocked).toEqual(['easylist:https://early.test/', 'easylist:https://late.test/']);
  });

  it('says so when the browser has no match feed', () => {
    expect(
      watchDnrBlocks(
        createFakeApi({ extra: { declarativeNetRequest: {} } }),
        () => Promise.resolve({}),
        () => {},
      ),
    ).toBe(false);
  });
});

describe('LayeredBackend', () => {
  it('keeps the DNR rulesets on next to the engine and switches both', async () => {
    const d = fakeDnr(rulesetIdsForMode('aggressive'));
    const onBeforeRequest = fakeEvent<(d: WebRequestDetails) => unknown>();
    const onHeadersReceived = fakeEvent<(d: WebRequestDetails) => unknown>();
    Object.assign(d.api, { webRequest: { onBeforeRequest, onHeadersReceived } });
    const engine = new WebRequestBackend({
      api: d.api,
      target: 'chromium-full',
      loadList: (id) => Promise.resolve(id === 'easylist' ? '||ads.example^' : ''),
    });
    const b = new LayeredBackend(new DnrBackend(d.api), engine);
    await b.apply({ enabled: true, mode: 'medium', pausedSites: ['paused.test'] });
    expect(d.enabled().sort()).toEqual(rulesetIdsForMode('medium').sort());
    expect(d.dynamic().map((r) => r.id)).toEqual([PAUSE_RULE_ID]);
    expect(b.status()).toMatchObject({ kind: 'webrequest', ready: true, error: null });
    await b.apply({ enabled: false, mode: 'medium', pausedSites: [] });
    expect(d.enabled()).toEqual([]);
  });
});

describe('DnrBlockPoller', () => {
  function setup(matches: { ruleId: number; rulesetId: string; tabId: number; timeStamp: number }[]) {
    let now = 100_000;
    let calls = 0;
    let fail = false;
    let cursor = 0;
    const api = createFakeApi({
      extra: {
        declarativeNetRequest: {
          getMatchedRules: ({ minTimeStamp = 0 }: { minTimeStamp?: number }) => {
            calls++;
            if (fail) return Promise.reject(new Error('quota'));
            return Promise.resolve({
              rulesMatchedInfo: matches
                .filter((m) => m.timeStamp >= minTimeStamp)
                .map((m) => ({
                  rule: { ruleId: m.ruleId, rulesetId: m.rulesetId },
                  tabId: m.tabId,
                  timeStamp: m.timeStamp,
                })),
            });
          },
        },
      },
    });
    const blocks: PolledBlock[] = [];
    const poller = new DnrBlockPoller({
      api,
      loadIndex: () => Promise.resolve({ easylist: [[1, 100]] }),
      onBlocked: (b) => blocks.push(b),
      loadCursor: () => Promise.resolve(cursor),
      saveCursor: (t) => ((cursor = t), Promise.resolve()),
      now: () => now,
    });
    return {
      poller,
      blocks,
      calls: () => calls,
      advance: (ms: number) => (now += ms),
      fail: (v: boolean) => (fail = v),
      matches,
    };
  }

  it('counts blocking matches once, and only blocking ones', async () => {
    const t = setup([
      { ruleId: 5, rulesetId: 'easylist', tabId: 3, timeStamp: 10 },
      { ruleId: 500, rulesetId: 'easylist', tabId: 3, timeStamp: 11 }, // an allow rule
      { ruleId: 6, rulesetId: 'unknown', tabId: 3, timeStamp: 12 },
    ]);
    await t.poller.poll();
    expect(t.blocks).toEqual([{ tabId: 3, listId: 'easylist', timeStamp: 10 }]);
    t.matches.push({ ruleId: 7, rulesetId: 'easylist', tabId: 4, timeStamp: 20 });
    await t.poller.poll();
    expect(t.blocks.map((b) => b.timeStamp)).toEqual([10, 20]);
  });

  it('stays inside the getMatchedRules quota and backs off on errors', async () => {
    vi.useFakeTimers();
    try {
      const t = setup([]);
      t.poller.request();
      await vi.waitFor(() => expect(t.calls()).toBe(1));
      t.poller.request();
      t.poller.request();
      expect(t.calls()).toBe(1); // throttled: a timer is pending
      t.advance(31_000);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(t.calls()).toBe(2);
      t.fail(true);
      t.advance(31_000);
      t.poller.request();
      await vi.waitFor(() => expect(t.calls()).toBe(3));
      t.advance(31_000);
      t.poller.request(); // backed off to 2 intervals: not yet
      await vi.advanceTimersByTimeAsync(1);
      expect(t.calls()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RecentEngineBlocks', () => {
  it('pairs a polled match with the nearest engine block in the same tab, once', () => {
    const r = new RecentEngineBlocks({ windowMs: 1000 });
    r.add(7, 10_000);
    r.add(7, 10_400);
    expect(r.consume(8, 10_000)).toBe(false); // other tab
    expect(r.consume(7, 12_000)).toBe(false); // outside the window
    expect(r.consume(7, 10_450)).toBe(true); // nearest: 10_400
    expect(r.consume(7, 10_450)).toBe(true); // then 10_000 (450 ms away)
    expect(r.consume(7, 10_450)).toBe(false); // both used up
  });

  it('pairs a tab-less match (tab since navigated) with any tab', () => {
    const r = new RecentEngineBlocks({ windowMs: 1000 });
    r.add(3, 5000);
    r.add(9, 5300);
    expect(r.consume(-1, 5250)).toBe(true); // tab 9 is nearer
    expect(r.consume(9, 5250)).toBe(false);
    expect(r.consume(-1, 5250)).toBe(true); // then tab 3
    expect(r.consume(-1, 5250)).toBe(false);
  });

  it('prunes old entries and caps each tab', () => {
    const r = new RecentEngineBlocks({ maxAgeMs: 1000, maxPerTab: 2 });
    r.add(1, 0);
    r.add(1, 5000);
    r.add(1, 5001);
    r.add(1, 5002);
    expect(r.consume(1, 0)).toBe(false); // dropped by the cap
    r.prune(6500);
    expect(r.consume(1, 5002)).toBe(false); // older than maxAgeMs
  });
});

describe('RecentEngineBlocks persistence', () => {
  it('survives a snapshot round trip and ignores malformed data', () => {
    const a = new RecentEngineBlocks();
    a.add(3, 100);
    a.add(4, 200);
    const b = new RecentEngineBlocks();
    b.restore(JSON.parse(JSON.stringify(a.snapshot())));
    b.restore([['x', [1]], [5, 'y'], null, [6, [Number.NaN, 'z']]]);
    b.restore('garbage');
    expect(b.snapshot()).toEqual([
      [3, [100]],
      [4, [200]],
    ]);
    expect(b.consume(3, 150)).toBe(true);
  });
});
