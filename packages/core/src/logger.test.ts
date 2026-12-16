import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Decision } from '@noad/filter-engine';
import {
  RequestLogger,
  checkLoggerFilter,
  checkUserRule,
  describeDnrRule,
  type LoggedRequest,
} from './logger.ts';

const decision = (action: Decision['action'], raw = '||ads.example^', exception = false): Decision =>
  ({
    action,
    decidedBy:
      action === 'none'
        ? undefined
        : { rule: { raw, exception, origin: { listId: 'easylist', line: 12, layer: 'list' } }, tier: 0 },
    ...(action === 'redirect' ? { redirect: { resource: 'noop.js', rule: {} } } : {}),
    overridden: [],
  }) as unknown as Decision;

const req = (id: string, url: string, type = 'script', tabId = 3): LoggedRequest => ({
  requestId: id,
  url,
  type,
  method: 'get',
  tabId,
  timeStamp: 1000,
});

function logger(opts: Partial<ConstructorParameters<typeof RequestLogger>[0]> = {}) {
  let t = 10_000;
  const l = new RequestLogger({
    isOwnUrl: (u) => u.startsWith('chrome-extension:'),
    now: () => t,
    ...opts,
  });
  return { l, advance: (ms: number) => (t += ms) };
}

afterEach(() => vi.useRealTimers());

describe('RequestLogger', () => {
  it('notes HTML filtering on the document', () => {
    const { l } = logger();
    l.read(0);
    l.request(req('9', 'https://news.example/', 'main_frame'));
    l.htmlFiltered(req('9', 'https://news.example/', 'main_frame'), 2, ['a', 'b', 'c', 'd']);
    expect(l.read(0).entries[0]?.note).toBe('HTML filtering removed 2 elements: ##^a, ##^b, ##^c, +1 more');
  });

  it('notes CNAME uncloaking blocks', () => {
    const { l } = logger();
    l.read(0);
    l.decision(req('1', 'https://m.news.example/p.js'), decision('none'), 'news.example');
    l.cnameBlock(
      req('1', 'https://m.news.example/p.js'),
      decision('block', '||tracker.example^'),
      'edge.tracker.example',
      'news.example',
    );
    expect(l.read(0).entries[0]).toMatchObject({
      outcome: 'blocked',
      note: 'CNAME: m.news.example → edge.tracker.example',
      rule: { text: '||tracker.example^' },
    });
  });

  it('records nothing until a view reads, then the engine decisions with their rules', () => {
    const { l } = logger();
    l.decision(req('1', 'https://ads.example/a.js'), decision('block'), 'news.example');
    expect(l.read(0).entries).toEqual([]);
    l.request(req('0', 'https://news.example/', 'main_frame'));
    l.decision(req('1', 'https://ads.example/a.js'), decision('block'), 'news.example');
    l.request(req('1', 'https://ads.example/a.js')); // the observer, after the engine: same entry
    l.decision(req('2', 'https://cdn.example/x.js'), decision('redirect'), 'news.example');
    l.decision(
      req('3', 'https://news.example/ok.js'),
      decision('allow', '@@||news.example^', true),
      'news.example',
    );
    l.decision(req('4', 'https://news.example/img.png', 'image'), decision('none'), 'news.example');
    l.request(req('5', 'chrome-extension://x/war/noop.js'));
    const r = l.read(0);
    expect(r.entries.map((e) => [e.url, e.outcome, e.attribution])).toEqual([
      ['https://news.example/', 'passed', null],
      ['https://ads.example/a.js', 'blocked', 'observed'],
      ['https://cdn.example/x.js', 'redirected', 'observed'],
      ['https://news.example/ok.js', 'allowed', 'observed'],
      ['https://news.example/img.png', 'passed', null],
    ]);
    const [page, blocked, redirected] = r.entries;
    expect(page).toMatchObject({ page: 'news.example', thirdParty: false, method: 'GET' });
    expect(blocked).toMatchObject({
      page: 'news.example',
      thirdParty: true,
      rule: { text: '||ads.example^', listId: 'easylist', line: 12, exception: false },
    });
    expect(redirected!.note).toBe('Served noop.js');
    // Only what changed since.
    expect(l.read(r.rev).entries).toEqual([]);
    l.failed(req('4', 'https://news.example/img.png', 'image'), 'net::ERR_CONNECTION_RESET');
    expect(l.read(r.rev).entries).toEqual([]);
  });

  it('builds Chromium Standard entries from webRequest events and rule-match reports', async () => {
    const describeDnr = vi.fn(() =>
      Promise.resolve({ text: 'block: ||ads.example^ · script', listId: 'easylist', action: 'block' }),
    );
    const { l } = logger({ describeDnr });
    l.read(0);
    l.request(req('a', 'https://news.example/', 'main_frame'));
    l.request(req('b', 'https://ads.example/a.js'));
    l.dnrMatch(req('b', 'https://ads.example/a.js'), 'easylist', 77, true);
    l.failed(req('b', 'https://ads.example/a.js'), 'net::ERR_BLOCKED_BY_CLIENT');
    // Blocked by something else: said so.
    l.request(req('c', 'https://other.example/t.js'));
    l.failed(req('c', 'https://other.example/t.js'), 'net::ERR_BLOCKED_BY_CLIENT');
    // A redirect to a bundled resource.
    l.request(req('d', 'https://cdn.example/x.js'));
    l.redirected(req('d', 'https://cdn.example/x.js'), 'chrome-extension://x/war/noop.js');
    await Promise.resolve();
    await Promise.resolve();
    const byUrl = Object.fromEntries(l.read(0).entries.map((e) => [e.url, e]));
    expect(byUrl['https://ads.example/a.js']).toMatchObject({
      outcome: 'blocked',
      attribution: 'observed',
      rule: { text: 'block: ||ads.example^ · script', listId: 'easylist' },
      note: null,
    });
    expect(describeDnr).toHaveBeenCalledWith('easylist', 77);
    expect(byUrl['https://other.example/t.js']).toMatchObject({ outcome: 'blocked', rule: null });
    expect(byUrl['https://other.example/t.js']!.note).toMatch(/No NoAd rule/);
    expect(byUrl['https://cdn.example/x.js']).toMatchObject({
      outcome: 'redirected',
      note: 'Served noop.js',
    });
  });

  it('infers the rule for a block the engine did not see (Chromium Full backstop)', () => {
    const { l } = logger({ infer: () => decision('block') });
    l.read(0);
    l.request(req('1', 'https://ads.example/a.js'));
    l.failed(req('1', 'https://ads.example/a.js'), 'net::ERR_BLOCKED_BY_CLIENT');
    expect(l.read(0).entries[0]).toMatchObject({
      outcome: 'blocked',
      attribution: 'inferred',
      rule: { text: '||ads.example^' },
    });
  });

  it('keeps the newest entries, reports overflow and forgets everything when the view goes away', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const { l, advance } = logger({ capacity: 3, onIdle });
    l.read(0);
    l.request(req('0', 'https://x.example/0'));
    const first = l.read(0);
    for (let i = 1; i < 5; i++) l.request(req(String(i), `https://x.example/${i}`));
    const r = l.read(first.rev);
    expect(r.entries.map((e) => e.url)).toEqual([
      'https://x.example/2',
      'https://x.example/3',
      'https://x.example/4',
    ]);
    expect(r.overflowed).toBe(true);
    expect(l.read(r.rev).overflowed).toBe(false);
    // Entries dropped from the buffer forget their request id.
    l.failed(req('0', 'https://x.example/0'), 'net::ERR_BLOCKED_BY_CLIENT');
    expect(l.read(0).entries.find((e) => e.url === 'https://x.example/0')?.outcome).toBe('blocked');
    advance(20_000);
    expect(l.capturing).toBe(false);
    vi.advanceTimersByTime(20_000);
    expect(onIdle).toHaveBeenCalled();
    l.request(req('9', 'https://x.example/9'));
    expect(l.read(0).entries).toEqual([]);
  });
});

describe('checkLoggerFilter', () => {
  it('accepts one network rule, block or exception', () => {
    expect(checkLoggerFilter(' ||ads.example^ ')).toEqual({ ok: true, filter: '||ads.example^' });
    expect(checkLoggerFilter('@@||cdn.example^$domain=news.example')).toMatchObject({ ok: true });
  });
  it.each([
    ['', /empty/],
    ['||a.example^\n||b.example^', /one rule/],
    ['! note', /comment/],
    ['news.example##.ad', /element picker/],
    ['||a.example^$redirect=', /cannot read/],
  ])('refuses %j', (text, error) => {
    const r = checkLoggerFilter(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(error);
  });
});

describe('describeDnrRule', () => {
  it('puts a DNR rule in words', () => {
    expect(
      describeDnrRule({
        action: { type: 'block' },
        condition: {
          urlFilter: '||ads.example^',
          initiatorDomains: ['a.example'],
          resourceTypes: ['script'],
          domainType: 'thirdParty',
        },
      }),
    ).toBe('block: ||ads.example^ · on a.example · script · third-party');
    expect(
      describeDnrRule({
        action: { type: 'redirect', redirect: { extensionPath: '/war/noop.js' } },
        condition: { regexFilter: 'ad\\d' },
      }),
    ).toBe('redirect → noop.js: /ad\\d/');
    expect(
      describeDnrRule({
        action: { type: 'redirect', redirect: { transform: {} } },
        condition: { urlFilter: '|http' },
      }),
    ).toBe('remove parameters: |http');
  });
});

describe('checkUserRule (Dashboard → Rules)', () => {
  it('accepts network and cosmetic rules, refuses scriptlets, comments and junk', () => {
    expect(checkUserRule(' ||ads.example^ ')).toEqual({ ok: true, filter: '||ads.example^' });
    expect(checkUserRule('example.com##.banner')).toEqual({ ok: true, filter: 'example.com##.banner' });
    expect(checkUserRule('@@||cdn.example^$script')).toMatchObject({ ok: true });
    expect(checkUserRule('example.com##+js(set-constant, a, 1)')).toEqual({
      ok: false,
      error: 'Scriptlet rules run only from trusted lists, not from My filters.',
    });
    expect(checkUserRule('! comment')).toMatchObject({ ok: false, error: /comment/ });
    expect(checkUserRule('')).toMatchObject({ ok: false, error: /empty/ });
    expect(checkUserRule('a\nb')).toMatchObject({ ok: false, error: /one rule/ });
    expect(checkUserRule('||a.example^$unknownoption')).toMatchObject({ ok: false, error: /cannot read/ });
  });
});
