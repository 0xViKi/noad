import { DEFAULT_SELECTION, hasRedirectRuleset, redirectRulesetId, rulesetIdsForMode } from '@noad/catalog';
import { DELTA_ID_BASE, type DnrDelta, type DnrRule, computeDnrDelta } from '@noad/rule-compiler';
import { describe, expect, it, vi } from 'vitest';
import {
  DnrBackend,
  DnrBlockPoller,
  LayeredBackend,
  PAUSE_RULE_ID,
  RecentEngineBlocks,
  SITE_SETTINGS_LIST,
  type PolledBlock,
  WebRequestBackend,
  type WebRequestDetails,
  isSitePaused,
  mapResourceType,
  stripParams,
  watchDnrBlocks,
} from './enforcement.ts';
import { SCRIPTS_OFF_CSP, SITE_RULE_ID_BASE, SITE_RULE_ID_END } from './site-policy.ts';
import { createFakeApi, fakeEvent } from './testing.ts';
import { defaultSitePolicy } from '@noad/shared-types';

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

function fakeDnr(rulesets: string[], opts: { maxDynamic?: number; topDomains?: boolean } = {}) {
  let enabled: string[] = [];
  let dynamic: DnrRule[] = [];
  const disabled = new Map<string, Set<number>>();
  const calls = { dynamic: 0 };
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
        MAX_NUMBER_OF_DYNAMIC_RULES: 30_000,
        MAX_NUMBER_OF_DISABLED_STATIC_RULES: 5000,
        getDynamicRules: () => Promise.resolve([...dynamic]),
        updateDynamicRules: (o: { addRules?: DnrRule[]; removeRuleIds?: number[] }) => {
          calls.dynamic++;
          const next = [...dynamic.filter((r) => !o.removeRuleIds?.includes(r.id)), ...(o.addRules ?? [])];
          // Chromium rejects the whole batch and keeps the previous rules.
          if (opts.maxDynamic !== undefined && next.length > opts.maxDynamic) {
            return Promise.reject(new Error('Dynamic rule count exceeded.'));
          }
          dynamic = next;
          return Promise.resolve();
        },
        updateSessionRules: (o: { addRules?: DnrRule[] }) =>
          opts.topDomains === false && o.addRules?.some((r) => r.condition.topDomains)
            ? Promise.reject(new Error('Unexpected property: "topDomains".'))
            : Promise.resolve(),
        getDisabledRuleIds: (o: { rulesetId: string }) =>
          Promise.resolve([...(disabled.get(o.rulesetId) ?? [])]),
        updateStaticRules: (o: {
          rulesetId: string;
          disableRuleIds?: number[];
          enableRuleIds?: number[];
        }) => {
          const set = disabled.get(o.rulesetId) ?? new Set<number>();
          for (const id of o.enableRuleIds ?? []) set.delete(id);
          for (const id of o.disableRuleIds ?? []) set.add(id);
          disabled.set(o.rulesetId, set);
          return Promise.resolve();
        },
      },
    },
  });
  return {
    api,
    enabled: () => enabled,
    dynamic: () => dynamic,
    disabled: (id: string) => [...(disabled.get(id) ?? [])].sort((a, b) => a - b),
    calls,
  };
}

/** The rulesets a mode turns on for a new install (opt-in lists stay off). */
const defaultRulesets = (mode: 'light' | 'medium') =>
  rulesetIdsForMode(mode)
    .filter((id) => !DEFAULT_SELECTION.disabled.includes(id))
    .sort();

describe('DnrBackend', () => {
  const all = rulesetIdsForMode('aggressive');
  const rule = (id: number, url: string): DnrRule => ({
    id,
    priority: 1000,
    action: { type: 'block' },
    condition: { urlFilter: url },
  });
  const on = { enabled: true, mode: 'medium' as const, pausedSites: [] };

  it('installs redirect rules only with all-sites access', async () => {
    // Chromium ignores a redirect without host access and does not fall back
    // to the block under it, so redirects live apart.
    const withRedirects = [...all, ...all.filter(hasRedirectRuleset).map(redirectRulesetId)];
    const f = fakeDnr(withRedirects);
    const redirect = {
      priority: 1100,
      action: { type: 'redirect' as const, redirect: { extensionPath: '/war/noop.js' } },
      condition: { urlFilter: '||r.example^' },
    };
    const deltas: Record<string, DnrDelta> = {
      easylist: { ...computeDnrDelta('easylist', [], []), redirects: [redirect] },
    };
    const b = new DnrBackend(f.api, { delta: (id) => Promise.resolve(deltas[id] ?? null) });
    await b.apply(on);
    expect(f.enabled().filter((id) => id.endsWith('-redirects'))).toEqual([]);
    expect(f.dynamic()).toEqual([]);

    f.api.granted.origins.push('<all_urls>');
    await b.apply(on);
    const redirects = f.enabled().filter((id) => id.endsWith('-redirects'));
    expect(redirects).toContain('easyprivacy-redirects');
    // An updated list's redirects come from its new version, as dynamic rules.
    expect(redirects).not.toContain('easylist-redirects');
    expect(f.dynamic().map((r) => r.action.type)).toEqual(['redirect']);
    expect(b.status().active.some((id) => id.endsWith('-redirects'))).toBe(false);

    f.api.granted.origins.length = 0;
    await b.apply(on);
    expect(f.enabled().filter((id) => id.endsWith('-redirects'))).toEqual([]);
    expect(f.dynamic()).toEqual([]);
  });

  it('installs list deltas: new rules as dynamic, dropped rules disabled', async () => {
    const f = fakeDnr(all);
    const deltas: Record<string, DnrDelta | null> = {
      easylist: computeDnrDelta(
        'easylist',
        [rule(1, '||a^'), rule(2, '||b^')],
        [rule(1, '||a^'), rule(9, '||new^')],
      ),
      'custom-1': computeDnrDelta('custom-1', [], [rule(1, '||mine^')]),
    };
    const b = new DnrBackend(f.api, { delta: (id) => Promise.resolve(deltas[id] ?? null) });
    await b.apply({ ...on, pausedSites: ['p.test'] }, { disabled: [], custom: ['custom-1'] });
    expect(f.dynamic().map((r) => r.condition.urlFilter ?? 'pause')).toEqual(['pause', '||new^', '||mine^']);
    expect(f.disabled('easylist')).toEqual([2]);
    expect(b.status().active).toContain('custom-1');
    expect(b.dynamicRuleList(DELTA_ID_BASE)).toBe('easylist');
    expect(b.dynamicRuleList(DELTA_ID_BASE + 1)).toBe('custom-1');
    expect(b.dynamicRuleList(PAUSE_RULE_ID)).toBeNull();

    // Unchanged: no dynamic-rule write.
    const writes = f.calls.dynamic;
    await b.apply({ ...on, pausedSites: ['p.test'] }, { disabled: [], custom: ['custom-1'] });
    expect(f.calls.dynamic).toBe(writes);

    // EasyList back to its bundled version: its delta goes, the static rule comes back.
    deltas.easylist = null;
    await b.refresh(['easylist']);
    expect(f.dynamic().map((r) => r.condition.urlFilter ?? 'pause')).toEqual(['pause', '||mine^']);
    expect(f.disabled('easylist')).toEqual([]);

    // A list outside the mode carries no delta.
    await b.apply({ ...on, mode: 'light' }, { disabled: ['easylist'], custom: [] });
    expect(f.dynamic()).toEqual([]);
  });

  it('only disables dropped rules in disable-only mode (Chromium Full)', async () => {
    const f = fakeDnr(all);
    const delta = computeDnrDelta(
      'easylist',
      [rule(1, '||a^'), rule(2, '||b^')],
      [rule(1, '||a^'), rule(9, '||new^')],
    );
    const b = new DnrBackend(f.api, {
      delta: (id) => Promise.resolve(id === 'easylist' ? delta : null),
      deltaMode: 'disable-only',
    });
    await b.apply(on, { disabled: [], custom: ['custom-1'] });
    expect(f.dynamic()).toEqual([]);
    expect(f.disabled('easylist')).toEqual([2]);
  });

  it('rejects a delta the browser refuses and keeps the previous rules', async () => {
    const f = fakeDnr(all, { maxDynamic: 1 });
    let delta: DnrDelta = computeDnrDelta('easylist', [], [rule(1, '||one^')]);
    const b = new DnrBackend(f.api, { delta: (id) => Promise.resolve(id === 'easylist' ? delta : null) });
    await b.apply(on);
    expect(f.dynamic()).toHaveLength(1);
    delta = computeDnrDelta('easylist', [], [rule(1, '||one^'), rule(2, '||two^')]);
    await expect(b.refresh(['easylist'])).rejects.toThrow('exceeded');
    expect(f.dynamic().map((r) => r.condition.urlFilter)).toEqual(['||one^']);
  });

  it('reports the rule budget from live counts', async () => {
    const f = fakeDnr(all);
    const delta = computeDnrDelta('easylist', [rule(1, '||a^')], [rule(1, '||b^'), rule(2, '||c^')]);
    const b = new DnrBackend(f.api, {
      delta: (id) => Promise.resolve(id === 'easylist' ? delta : null),
      budget: { rules: 1, unsafe: 1, regex: 1, disabledStatic: 10 },
    });
    await b.apply(on);
    expect(await b.budget()).toEqual({
      limits: { dynamic: 30_000, unsafe: null, regex: null, disabledStatic: 5000 },
      reserved: { dynamic: 1, unsafe: 1, regex: 1, disabledStatic: 10 },
      used: { dynamic: 1, unsafe: 0, regex: 0, disabledStatic: 1 },
      lists: [{ listId: 'easylist', added: 1, dropped: 1, disabled: 1, notDisabled: 0 }],
    });
  });

  it('leaves out catalogue lists the user turned off', async () => {
    const f = fakeDnr(all);
    await new DnrBackend(f.api).apply(on, { disabled: ['easyprivacy'], custom: [] });
    expect(f.enabled()).not.toContain('easyprivacy');
    expect(f.enabled()).toContain('easylist');
  });

  it('enables the rulesets of the mode and switches them off globally', async () => {
    const f = fakeDnr(all);
    const b = new DnrBackend(f.api);
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [] });
    expect(f.enabled().sort()).toEqual(defaultRulesets('medium'));
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(f.enabled().sort()).toEqual(defaultRulesets('light'));
    await b.apply({ enabled: false, mode: 'light', pausedSites: [] });
    expect(f.enabled()).toEqual([]);
    expect(b.status()).toMatchObject({ kind: 'dnr', ready: true, active: [] });
  });
  it('ignores rulesets the build did not bundle', async () => {
    const f = fakeDnr(['easylist']);
    await new DnrBackend(f.api).apply({ enabled: true, mode: 'aggressive', pausedSites: [] });
    expect(f.enabled()).toEqual(['easylist']);
  });
  it('per-site modes and the top-frame quirk swap the static Aggressive ruleset for dynamic rules', async () => {
    const f = fakeDnr(all);
    const b = new DnrBackend(f.api);
    const on = { enabled: true, mode: 'aggressive' as const, pausedSites: [] };
    await b.apply(on);
    expect(f.enabled()).toContain('noad-aggressive');
    expect(f.dynamic()).toEqual([]);

    const calm = { ...defaultSitePolicy('calm.test'), mode: 'medium' as const };
    await b.apply({ ...on, sites: [calm] });
    expect(f.enabled()).not.toContain('noad-aggressive');
    expect(f.dynamic().map((r) => r.condition.resourceTypes)).toEqual([['script'], ['sub_frame']]);
    expect(f.dynamic().every((r) => b.isAggressiveRule('_dynamic', r.id))).toBe(true);
    expect(b.dynamicRuleList(f.dynamic()[0]!.id)).toBe('noad-aggressive');

    // The browser reported a page in a tab as a frame: third-party frames are left alone.
    await b.apply(on);
    await b.setNoFrameBlock(true);
    expect(f.enabled()).not.toContain('noad-aggressive');
    expect(f.dynamic().map((r) => r.condition.resourceTypes)).toEqual([['script']]);
    await b.apply({ ...on, mode: 'medium' });
    expect(f.dynamic()).toEqual([]);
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
    easylist:
      '||ads.example^\n||cdn.example/track.js$redirect=noopjs\n||cdn.example/x.js$redirect=no-such-resource\n$removeparam=utm_source\n',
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
      active: [
        'noad-ads',
        'noad-privacy',
        'noad-malware',
        'noad-miners',
        'ubo-unbreak',
        'ubo-quick-fixes',
        'easylist',
        'ubo-filters',
        'urlhaus',
        'phishing-filter',
        'noad-url-cleaning',
      ],
    });

    expect(
      f.before({ url: 'https://tracker.example/t.js', documentUrl: 'https://news.test/' }),
    ).toBeUndefined();
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [] });
    expect(f.before({ url: 'https://tracker.example/t.js', documentUrl: 'https://news.test/' })).toEqual({
      cancel: true,
    });
    // uBlock Origin's bundled stand-in (noopjs is an alias of noop.js).
    expect(f.before({ url: 'https://cdn.example/track.js', documentUrl: 'https://news.test/' })).toEqual({
      redirectUrl: expect.stringMatching(/^chrome-extension:\/\/[^/]+\/war\/noop\.js$/) as unknown,
    });
    // An unknown resource: blocked.
    expect(f.before({ url: 'https://cdn.example/x.js', documentUrl: 'https://news.test/' })).toEqual({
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

  it('applies a site mode: its lists only, higher or lower than the global mode', async () => {
    const f = fakeWebRequest({ easyprivacy: '||ads.example^\n', 'fanboy-annoyance': '||annoy.example^\n' });
    const b = new WebRequestBackend({ api: f.api, target: 'chromium-full', loadList: f.loadList });
    const req = (host: string, top: string) =>
      f.before({ url: `https://${host}/x.js`, initiator: `https://${top}`, documentUrl: `https://${top}/` });
    const site = (host: string, mode: 'light' | 'strong') => ({
      host,
      scripts: false,
      images: false,
      frames: false,
      thirdParty: false,
      cosmetic: true,
      deny: false,
      mode,
    });
    await b.apply({
      enabled: true,
      mode: 'medium',
      pausedSites: [],
      sites: [site('strict.test', 'strong'), site('calm.test', 'light')],
    });
    // The engine holds the strongest mode's lists.
    expect(b.status().active).toContain('fanboy-annoyance');
    expect(req('annoy.example', 'strict.test')).toEqual({ cancel: true });
    expect(req('annoy.example', 'news.test')).toBeUndefined();
    expect(req('ads.example', 'news.test')).toEqual({ cancel: true });
    // Light does not use EasyPrivacy.
    expect(req('ads.example', 'calm.test')).toBeUndefined();
    expect(req('ads.example', 'www.calm.test')).toBeUndefined();
  });

  it('applies the list selection and picks up new list versions on refresh', async () => {
    const texts: Record<string, string> = { easylist: '||ads.example^\n', 'custom-a': '||mine.example^\n' };
    const f = fakeWebRequest(texts);
    const b = new WebRequestBackend({ api: f.api, target: 'chromium-full', loadList: f.loadList });
    const req = (host: string) => f.before({ url: `https://${host}/x.js`, initiator: 'https://news.test' });
    const on = { enabled: true, mode: 'light' as const, pausedSites: [] };

    await b.apply(on, { disabled: ['easylist'], custom: ['custom-a'] });
    expect(b.status().active).toEqual([
      'noad-ads',
      'noad-privacy',
      'noad-malware',
      'noad-miners',
      'ubo-unbreak',
      'ubo-quick-fixes',
      'ubo-filters',
      'urlhaus',
      'phishing-filter',
      // Not in this selection's off-list: on.
      'hagezi-pro',
      'custom-a',
      'noad-url-cleaning',
      'noad-session-recorders',
    ]);
    expect(req('ads.example')).toBeUndefined();
    expect(req('mine.example')).toEqual({ cancel: true });

    await b.apply(on);
    expect(req('ads.example')).toEqual({ cancel: true });
    expect(req('mine.example')).toBeUndefined();

    // A list the engine does not use: nothing to rebuild.
    const loads = f.loadList.mock.calls.length;
    await b.refresh(['ubo-annoyances']);
    expect(f.loadList.mock.calls.length).toBe(loads);

    texts.easylist = '||ads2.example^\n';
    await b.refresh(['easylist']);
    expect(req('ads.example')).toBeUndefined();
    expect(req('ads2.example')).toEqual({ cancel: true });

    // A version that cannot be loaded: refresh rejects, the engine in use keeps working.
    f.loadList.mockImplementation((id: string) =>
      id === 'easylist' ? Promise.reject(new Error('gone')) : Promise.resolve(texts[id] ?? ''),
    );
    await expect(b.refresh(['easylist'])).rejects.toThrow('gone');
    expect(req('ads2.example')).toEqual({ cancel: true });
    expect(b.status()).toMatchObject({ ready: true, error: 'gone' });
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
    // Light: ten bundled lists (four are NoAd's own), plus URL cleaning (generated, never loaded but cached too).
    expect(first.f.loadList).toHaveBeenCalledTimes(10);
    await vi.waitFor(() => expect(store.size).toBe(11));
    expect([...store.keys()]).toContain(`seg/easylist/v1/firefox-webrequest/3/subscription`);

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
    expect(third.f.loadList).toHaveBeenCalledTimes(10);
    await vi.waitFor(() => expect([...store.keys()].every((k) => k.includes('/v2/'))).toBe(true));

    // A corrupt entry is rebuilt instead of failing.
    store.set('seg/easylist/v2/firefox-webrequest/3/subscription', new ArrayBuffer(8));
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
        (ruleId) => (ruleId === 1_000_001 ? 'custom-x' : null),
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
    fire('_dynamic', 1_000_001, 'https://update.test/');
    expect(blocked).toEqual([
      'easylist:https://early.test/',
      'easylist:https://late.test/',
      'custom-x:https://update.test/',
    ]);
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
    expect(d.enabled().sort()).toEqual(defaultRulesets('medium'));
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

describe('site settings in the backends', () => {
  const sites = [
    { ...defaultSitePolicy('news.test'), scripts: true },
    { ...defaultSitePolicy('bad.test'), deny: true },
  ];

  it('DnrBackend installs site rules with topDomains, or initiatorDomains on older Chromium', async () => {
    const f = fakeDnr(rulesetIdsForMode('medium'));
    const b = new DnrBackend(f.api);
    expect(await b.siteScope()).toBe('top');
    await b.apply({ enabled: true, mode: 'medium', pausedSites: ['p.test'], sites });
    const site = f.dynamic().filter((r) => r.id >= SITE_RULE_ID_BASE && r.id < SITE_RULE_ID_END);
    expect(site).toHaveLength(3);
    expect(site[0]?.condition.topDomains).toEqual(['news.test']);
    expect(f.dynamic().some((r) => r.id === PAUSE_RULE_ID)).toBe(true);
    expect(b.siteRule(site[0]!.id)).toEqual({ site: 'news.test', setting: 'scripts' });
    expect(b.siteRule(site[1]!.id)).toBeNull(); // the page CSP rule blocks nothing
    expect(b.dynamicRuleList(site[2]!.id)).toBe(SITE_SETTINGS_LIST);
    // Removing the settings removes their rules; protection off removes them all.
    await b.apply({ enabled: true, mode: 'medium', pausedSites: [], sites: sites.slice(1) });
    expect(
      f
        .dynamic()
        .filter((r) => r.id >= SITE_RULE_ID_BASE)
        .map((r) => r.condition.requestDomains),
    ).toEqual([['bad.test']]);
    // Allowlist-only adds one rule, owned by the backend.
    await b.apply({
      enabled: true,
      mode: 'medium',
      pausedSites: [],
      allowlistOnly: { enabled: true, hosts: ['cdn.test'] },
    });
    expect(f.dynamic().map((r) => r.id)).toEqual([2]);
    expect(b.siteRule(2)).toEqual({ site: '*', setting: 'allowlistOnly' });
    await b.apply({ enabled: false, mode: 'medium', pausedSites: [], sites });
    expect(f.dynamic()).toEqual([]);

    const old = fakeDnr(rulesetIdsForMode('medium'), { topDomains: false });
    const ob = new DnrBackend(old.api);
    await ob.apply({ enabled: true, mode: 'medium', pausedSites: [], sites });
    expect(await ob.siteScope()).toBe('initiator');
    expect(old.dynamic()[0]?.condition.initiatorDomains).toEqual(['news.test']);
  });

  it('WebRequestBackend blocks by site settings before the lists, and adds the no-scripts policy', async () => {
    const f = fakeWebRequest({ easylist: '@@||cdn.test^\n' });
    const blocks: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      onSiteBlock: (_d, block) => blocks.push(`${block.site}:${block.setting}`),
    });
    await b.apply({ enabled: true, mode: 'light', pausedSites: [], sites });
    // Tier 2 beats a list exception.
    expect(f.before({ url: 'https://cdn.test/a.js', documentUrl: 'https://news.test/' })).toEqual({
      cancel: true,
    });
    expect(f.before({ url: 'https://bad.test/', type: 'main_frame', tabId: 4 })).toEqual({ cancel: true });
    expect(blocks).toEqual(['news.test:scripts', 'bad.test:deny']);
    const headers = f.onHeadersReceived.listeners[0]!({
      requestId: '2',
      method: 'GET',
      tabId: 1,
      frameId: 0,
      type: 'main_frame',
      url: 'https://news.test/',
      responseHeaders: [],
    }) as { responseHeaders: { name: string; value: string }[] };
    expect(headers.responseHeaders).toEqual([{ name: 'Content-Security-Policy', value: SCRIPTS_OFF_CSP }]);
    // Allowlist-only on the engine path.
    await b.apply({
      enabled: true,
      mode: 'light',
      pausedSites: [],
      allowlistOnly: { enabled: true, hosts: ['cdn.test'] },
    });
    expect(f.before({ url: 'https://cdn.test/a.js', documentUrl: 'https://blog.test/' })).toBeUndefined();
    expect(f.before({ url: 'https://other.test/a.js', documentUrl: 'https://blog.test/' })).toEqual({
      cancel: true,
    });
    expect(blocks.at(-1)).toBe('*:allowlistOnly');
    // A paused page: no site settings either.
    await b.apply({ enabled: true, mode: 'light', pausedSites: ['news.test'], sites });
    expect(f.before({ url: 'https://cdn.test/a.js', documentUrl: 'https://news.test/' })).toBeUndefined();
  });
});

describe('blocked page and proceed once', () => {
  it('DNR: allows one host as a page in one tab, then forgets it', async () => {
    const f = fakeDnr([]);
    const session: DnrRule[] = [];
    const dnr = f.api.declarativeNetRequest as unknown as Record<string, unknown>;
    dnr.updateSessionRules = (o: { addRules?: DnrRule[]; removeRuleIds?: number[] }) => {
      for (const id of o.removeRuleIds ?? []) {
        const i = session.findIndex((r) => r.id === id);
        if (i >= 0) session.splice(i, 1);
      }
      session.push(...(o.addRules ?? []));
      return Promise.resolve();
    };
    const b = new DnrBackend(f.api);
    await b.allowDocument(7, 'ads.example');
    expect(session).toHaveLength(1);
    expect(session[0]).toMatchObject({
      priority: 8000,
      action: { type: 'allow' },
      condition: { requestDomains: ['ads.example'], resourceTypes: ['main_frame'], tabIds: [7] },
    });
    // A second proceed in the same tab replaces the rule.
    await b.allowDocument(7, 'other.example');
    expect(session.map((r) => r.condition.requestDomains)).toEqual([['other.example']]);
    b.forgetTab(7);
    await vi.waitFor(() => expect(session).toHaveLength(0));
  });

  it('engine: sends a blocked page to NoAd and lets it through once', async () => {
    const f = fakeWebRequest({ easylist: '||ads.example^\n' });
    const reasons: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      onDocumentBlocked: (_d, reason) => (reasons.push(reason.text), 'moz-extension://x/blocked.html'),
    });
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    const page = { url: 'https://ads.example/', type: 'main_frame', tabId: 3 };
    expect(f.before(page)).toEqual({ redirectUrl: 'moz-extension://x/blocked.html' });
    expect(reasons).toEqual(['||ads.example^']);
    await b.allowDocument(3, 'ads.example');
    expect(f.before(page)).toBeUndefined();
    // Only that tab, and the page's own requests are still filtered.
    expect(f.before({ ...page, tabId: 4 })).toEqual({ redirectUrl: 'moz-extension://x/blocked.html' });
    expect(
      f.before({ url: 'https://ads.example/a.js', tabId: 3, documentUrl: 'https://ads.example/' }),
    ).toEqual({ cancel: true });
    b.forgetTab(3);
    expect(f.before(page)).toEqual({ redirectUrl: 'moz-extension://x/blocked.html' });
  });

  it('engine: cancels a blocked page when no blocked page is set', async () => {
    const f = fakeWebRequest({ easylist: '||ads.example^\n' });
    const b = new WebRequestBackend({ api: f.api, target: 'firefox', loadList: f.loadList });
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(f.before({ url: 'https://ads.example/', type: 'main_frame' })).toEqual({ cancel: true });
  });

  it('engine: a denylisted site gets the blocked page with the site reason', async () => {
    const f = fakeWebRequest({});
    const kinds: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      onDocumentBlocked: (_d, reason) => (kinds.push(reason.kind), 'moz-extension://x/blocked.html'),
    });
    await b.apply({
      enabled: true,
      mode: 'light',
      pausedSites: [],
      sites: [{ ...defaultSitePolicy('bad.example'), deny: true }],
    });
    expect(f.before({ url: 'https://bad.example/', type: 'main_frame' })).toEqual({
      redirectUrl: 'moz-extension://x/blocked.html',
    });
    expect(kinds).toEqual(['site']);
  });
});

describe('CNAME uncloaking', () => {
  const lists = { easylist: '||tracker.example^\n' };
  const make = (cname: (host: string) => Promise<string | null>) => {
    const f = fakeWebRequest(lists);
    const resolve = vi.fn(cname);
    const blocks: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      resolveCname: resolve,
      onCnameBlock: (d, _decision, c) => blocks.push(`${d.url} → ${c}`),
    });
    return { f, b, resolve, blocks };
  };
  const req = { url: 'https://metrics.news.test/p.js', documentUrl: 'https://news.test/' };

  it('blocks a request whose canonical name matches a rule, and caches the answer', async () => {
    const { f, b, resolve, blocks } = make(() => Promise.resolve('edge.tracker.example'));
    await b.apply({ enabled: true, mode: 'light', pausedSites: [], cnameUncloak: true });
    expect(await f.before(req)).toEqual({ cancel: true });
    expect(blocks).toEqual(['https://metrics.news.test/p.js → edge.tracker.example']);
    // Cached: the second answer is synchronous and no new lookup is made.
    expect(f.before(req)).toEqual({ cancel: true });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('does nothing while off, for pages, IPs, and same-site names', async () => {
    const off = make(() => Promise.resolve('edge.tracker.example'));
    await off.b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    expect(off.f.before(req)).toBeUndefined();
    expect(off.resolve).not.toHaveBeenCalled();

    const on = make(() => Promise.resolve('cdn.news.test'));
    await on.b.apply({ enabled: true, mode: 'light', pausedSites: [], cnameUncloak: true });
    expect(on.f.before({ url: 'https://metrics.news.test/', type: 'main_frame' })).toBeUndefined();
    expect(on.f.before({ url: 'https://192.0.2.1/x.js', documentUrl: 'https://news.test/' })).toBeUndefined();
    expect(await on.f.before(req)).toEqual({});
    expect(on.blocks).toEqual([]);
  });

  it('lets the request through when the lookup fails', async () => {
    const { f, b } = make(() => Promise.reject(new Error('NXDOMAIN')));
    await b.apply({ enabled: true, mode: 'light', pausedSites: [], cnameUncloak: true });
    expect(await f.before(req)).toEqual({});
  });
});

describe('HTML filtering in the engine (Firefox)', () => {
  it('attaches a response filter to documents that have HTML filters', async () => {
    const f = fakeWebRequest({});
    const filters: { id: string; ondata: unknown }[] = [];
    (f.api.webRequest as Record<string, unknown>).filterResponseData = (id: string) => {
      const sf = {
        id,
        ondata: null,
        onstop: null,
        onerror: null,
        write: () => undefined,
        close: () => undefined,
        disconnect: () => undefined,
      };
      filters.push(sf);
      return sf;
    };
    const asked: string[] = [];
    const b = new WebRequestBackend({
      api: f.api,
      target: 'firefox',
      loadList: f.loadList,
      htmlFilter: (d) => (asked.push(d.url), d.url.includes('news') ? () => null : null),
    });
    await b.apply({ enabled: true, mode: 'light', pausedSites: [] });
    const doc = (url: string, value = 'text/html; charset=iso-8859-1') =>
      f.onHeadersReceived.listeners[0]!({
        requestId: url,
        method: 'GET',
        tabId: 1,
        frameId: 0,
        type: 'main_frame',
        url,
        responseHeaders: [{ name: 'Content-Type', value }],
      });
    expect(await doc('https://news.test/')).toEqual({
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
    });
    expect(await doc('https://other.test/')).toEqual({});
    expect(await doc('https://news.test/x.json', 'application/json')).toEqual({});
    expect(filters.map((x) => x.id)).toEqual(['https://news.test/']);
    expect(typeof filters[0]!.ondata).toBe('function');

    await b.apply({ enabled: true, mode: 'light', pausedSites: ['news.test'] });
    expect(doc('https://news.test/')).toBeUndefined();
    expect(asked).toHaveLength(3);
  });
});
