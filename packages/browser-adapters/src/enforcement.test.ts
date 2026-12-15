import { rulesetIdsForMode } from '@noad/catalog';
import { describe, expect, it, vi } from 'vitest';
import {
  DnrBackend,
  PAUSE_RULE_ID,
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
