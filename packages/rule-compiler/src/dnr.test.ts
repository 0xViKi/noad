import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import type { RuleLayer } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import {
  type CompileOptions,
  ENTITY_SUFFIXES,
  blockingIdRanges,
  compileDnr,
  inIdRanges,
  regexesToCheck,
} from './index.ts';

const env = defaultPreprocessorEnv('chromium', 'dnr');
const opts: CompileOptions = { maxRules: 30_000, maxRegexRules: 1000 };
function compile(text: string, o: Partial<CompileOptions> = {}, layer: RuleLayer = 'subscription') {
  return compileDnr(parseList(text, { listId: 'x', layer, env }).network, { ...opts, ...o });
}
const ALL = [
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'media',
  'websocket',
  'webtransport',
  'other',
  'csp_report',
  'webbundle',
];

describe('compileDnr', () => {
  it('packs pure hostname rules into one rule', () => {
    const r = compile('||b.example^\n||a.example^\n0.0.0.0 c.example\n||a.example^');
    expect(r.rules).toHaveLength(1);
    expect(r.rules[0]).toEqual({
      id: 1,
      priority: 1000,
      action: { type: 'block' },
      condition: { requestDomains: ['a.example', 'b.example', 'c.example'], resourceTypes: ALL },
    });
    expect(r.stats.packedHostnames).toBe(3);
  });
  it('merges rules that differ in one list condition only', () => {
    const r = compile(
      [
        '||x.example/ad.js$script,domain=b.example',
        '||x.example/ad.js$script,domain=a.example',
        '||x.example/ad.js$image,domain=a.example|b.example',
        '||x.example/ad.js$script,domain=c.example|~d.c.example',
        '||y.example/ad.js$domain=a.example',
        '||y.example/ad.js',
      ].join('\n'),
    );
    const conds = r.rules.map((x) => x.condition);
    expect(conds).toContainEqual({
      urlFilter: '||x.example/ad.js',
      initiatorDomains: ['a.example', 'b.example'],
      resourceTypes: ['image', 'script'],
    });
    // An exclusion makes a different rule: never merged.
    expect(conds.filter((c) => c.excludedInitiatorDomains !== undefined)).toHaveLength(1);
    // The rule for every site absorbs the one for a.example.
    const y = conds.filter((c) => c.urlFilter === '||y.example/ad.js');
    expect(y).toHaveLength(1);
    expect(y[0]?.initiatorDomains).toBeUndefined();
    expect(r.rules).toHaveLength(3);
    expect(r.stats.mergedRules).toBe(3);
  });
  it('maps patterns, party, types and domain conditions', () => {
    const [rule] = compile(
      '||cdn.example/ads/*.js$script,3p,domain=a.example|~b.a.example,denyallow=ok.example',
    ).rules;
    expect(rule?.condition).toEqual({
      urlFilter: '||cdn.example/ads/*.js',
      domainType: 'thirdParty',
      excludedRequestDomains: ['ok.example'],
      resourceTypes: ['script'],
      initiatorDomains: ['a.example'],
      excludedInitiatorDomains: ['b.a.example'],
    });
    expect(compile('|https://x.example/a|$match-case').rules[0]?.condition).toMatchObject({
      urlFilter: '|https://x.example/a|',
      isUrlFilterCaseSensitive: true,
    });
    expect(compile('||m.example^$method=post|~get,xhr').rules[0]?.condition).toMatchObject({
      requestMethods: ['post'],
      excludedRequestMethods: ['get'],
    });
  });
  it('assigns priority bands by tier', () => {
    const sub = compile('||a.example^\n@@||a.example/ok\n||b.example^$important\n@@||c.example^$important');
    expect(sub.rules.map((r) => [r.priority, r.action.type])).toEqual([
      [4000, 'allow'],
      [3000, 'block'],
      [2000, 'allow'],
      [1000, 'block'],
    ]);
    const user = compile('||a.example^\n@@||b.example^', {}, 'user');
    expect(user.rules.map((r) => r.priority)).toEqual([6000, 5000]);
  });
  it('compiles $document exceptions to allowAllRequests', () => {
    const [rule] = compile('@@||site.example^$document').rules;
    expect(rule).toMatchObject({
      priority: 2000,
      action: { type: 'allowAllRequests' },
      condition: { requestDomains: ['site.example'], resourceTypes: ['main_frame'] },
    });
  });
  it('expresses $domain on document rules as requestDomains', () => {
    const r = compile('/tracker$document,script,domain=a.example');
    expect(r.rules.map((x) => x.condition)).toEqual([
      { urlFilter: '/tracker', resourceTypes: ['main_frame'], requestDomains: ['a.example'] },
      { urlFilter: '/tracker', resourceTypes: ['script'], initiatorDomains: ['a.example'] },
    ]);
  });
  it('expands entities with an info diagnostic', () => {
    const r = compile('||ads.example^$domain=brand.*');
    expect(r.rules[0]?.condition.initiatorDomains).toHaveLength(ENTITY_SUFFIXES.length);
    expect(r.rules[0]?.condition.initiatorDomains).toContain('brand.co.uk');
    expect(r.diagnostics.map((d) => d.code)).toEqual(['NOAD-K006']);
    expect(r.stats.notEnforced).toBe(0);
  });
  it('handles redirects with and without bundled resources', () => {
    const text = '||ga.example/a.js$script,redirect=noopjs';
    const without = compile(text);
    expect(without.rules[0]?.action).toEqual({ type: 'block' });
    expect(without.diagnostics[0]?.code).toBe('NOAD-K007');
    const withRes = compile(text, { redirectResources: new Map([['noopjs', '/resources/noop.js']]) });
    // The redirect goes apart (installed only with all-sites access); a block stays.
    expect(withRes.rules.map((r) => [r.id, r.priority, r.action])).toEqual([[1, 1000, { type: 'block' }]]);
    expect(withRes.redirects.map((r) => [r.id, r.priority, r.action])).toEqual([
      [1, 1100, { type: 'redirect', redirect: { extensionPath: '/resources/noop.js' } }],
    ]);
    expect(withRes.redirects[0]?.condition).toEqual(withRes.rules[0]?.condition);
    expect(compile('||a.example/x.js$redirect-rule=noopjs').diagnostics[0]?.code).toBe('NOAD-K001');
  });
  it('compiles removeparam and csp as modifiers below blocks', () => {
    const r = compile(
      "$removeparam=utm_source\n||a.example^$removeparam\n||c.example^$csp=script-src 'none'",
    );
    expect(r.rules.map((x) => [x.priority, x.action])).toEqual([
      [
        900,
        { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: ['utm_source'] } } } },
      ],
      [900, { type: 'redirect', redirect: { transform: { query: '' } } }],
      [
        900,
        {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'content-security-policy', operation: 'append', value: "script-src 'none'" },
          ],
        },
      ],
    ]);
    expect(r.rules[0]?.condition.resourceTypes).toEqual(['main_frame', 'sub_frame']);
  });
  it('merges $removeparam rules with the same condition (Chromium applies one redirect per request)', () => {
    const r = compile(
      '$removeparam=utm_source\n$removeparam=fbclid\n$removeparam=utm_source\n||a.example^$removeparam=x',
    );
    const removers = r.rules.map((x) =>
      x.action.type === 'redirect' && 'transform' in x.action.redirect
        ? x.action.redirect.transform.queryTransform?.removeParams
        : null,
    );
    expect(removers).toEqual([['fbclid', 'utm_source'], ['x']]);
  });
  it('reports what DNR cannot express', () => {
    const codes = (t: string) => compile(t).diagnostics.map((d) => d.code);
    expect(codes('/(?=ad)x/')).toEqual(['NOAD-K002']);
    expect(codes('/(a)\\1/')).toEqual(['NOAD-K002']);
    expect(codes('$removeparam=/^utm_/')).toEqual(['NOAD-K001']);
    expect(codes('@@||a.example^$removeparam')).toEqual(['NOAD-K001']);
    expect(codes('||a.example^$to=b.example')).toEqual(['NOAD-K001']);
    expect(compile('@@||a.example^$ghide').rules).toEqual([]);
  });
  it('drops regexes the browser rejected and lists regexes to check', () => {
    const text = '/big.{100,}/\n/small[0-9]/';
    const parsed = parseList(text, { listId: 'x', layer: 'subscription', env }).network;
    expect(regexesToCheck(parsed)).toEqual([
      { source: 'big.{100,}', caseSensitive: false },
      { source: 'small[0-9]', caseSensitive: false },
    ]);
    const r = compile(text, { regexVerdict: (src) => (src.startsWith('big') ? false : undefined) });
    expect(r.rules.map((x) => x.condition.regexFilter)).toEqual(['small[0-9]']);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['NOAD-K002']);
  });
  it('enforces budgets, dropping lowest priority first', () => {
    const r = compile('/a1\n/a2\n@@/a3\n/re[0-9]/\n/re2[0-9]/', { maxRules: 3, maxRegexRules: 1 });
    expect(r.rules.map((x) => x.condition.urlFilter ?? x.condition.regexFilter)).toEqual([
      '/a3',
      '/a1',
      '/a2',
    ]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['NOAD-K004', 'NOAD-K004']);
    const re = compile('/re[0-9]/\n/re2[0-9]/', { maxRegexRules: 1 });
    expect(re.stats.regexRules).toBe(1);
    expect(re.diagnostics.map((d) => d.code)).toEqual(['NOAD-K005']);
  });
  it('honours $badfilter and numbers rules from firstId', () => {
    const r = compile('/x\n/y\n/x$badfilter', { firstId: 100 });
    expect(r.rules.map((x) => [x.id, x.condition.urlFilter])).toEqual([[100, '/y']]);
    expect(r.stats.cancelledByBadfilter).toBe(1);
  });
});

describe('$urlskip', () => {
  it("redirects to the skip page below the tier's blocks; only trusted lists; no block twin", () => {
    const text = '||r.example/out?$urlskip=?u\n||r2.example^$urlskip=?u -blocked';
    const untrusted = compile(text);
    expect(untrusted.rules).toHaveLength(0);
    expect(untrusted.redirects).toHaveLength(0);
    expect(untrusted.diagnostics.map((d) => d.code)).toEqual(['NOAD-K001', 'NOAD-K001']);
    const r = compile(`${text}\n||r.example^`, { trustsUrlSkip: () => true });
    const block = r.rules.find((x) => x.action.type === 'block')!;
    expect(r.rules.filter((x) => x.action.type === 'redirect')).toHaveLength(0);
    expect(r.redirects).toHaveLength(2);
    for (const x of r.redirects) {
      expect(x.action).toEqual({ type: 'redirect', redirect: { extensionPath: '/skip.html' } });
      expect(x.condition.resourceTypes).toEqual(['main_frame']);
    }
    const [plain, skipsBlocked] = [...r.redirects].sort((a, b) => a.priority - b.priority);
    expect(plain!.priority).toBeLessThan(block.priority);
    expect(skipsBlocked!.priority).toBeGreaterThan(block.priority);
  });
});

describe('blockingIdRanges', () => {
  it('covers block rules only, as merged ranges', () => {
    const r = compile(
      [
        '/ad1.',
        '/ad2.',
        '@@/ad1.$domain=ok.example',
        '||x.example^$removeparam=utm_source',
        '/ad3.$important',
      ].join('\n'),
    );
    const ranges = blockingIdRanges(r.rules);
    for (const rule of r.rules) {
      expect(inIdRanges(ranges, rule.id)).toBe(rule.action.type === 'block');
    }
    expect(ranges.length).toBeLessThanOrEqual(2);
    expect(inIdRanges(ranges, 0)).toBe(false);
    expect(inIdRanges(ranges, 999)).toBe(false);
  });
});
