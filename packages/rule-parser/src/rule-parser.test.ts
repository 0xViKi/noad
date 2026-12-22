import {
  ALL_TYPES_MASK,
  DEFAULT_TYPES_MASK,
  POPUP_TYPE_MASK,
  type NetworkRule,
  typeBit,
  typesFromMask,
} from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import {
  applyBadfilters,
  defaultPreprocessorEnv,
  detectFormat,
  evaluateCondition,
  normalizeHostname,
  parseCosmeticFilter,
  parseExpires,
  parseList,
  parseNetworkFilter,
  splitOptionList,
  splitPatternAndOptions,
} from './index.ts';

const origin = { listId: 't', line: 1, layer: 'subscription' as const };
const env = defaultPreprocessorEnv('chromium', 'dnr');

function net(line: string): NetworkRule {
  const r = parseNetworkFilter(line, origin);
  if (!r.rule) throw new Error(`dropped: ${line} ${JSON.stringify(r.notes)}`);
  return r.rule;
}
function dropCode(line: string): string | undefined {
  const r = parseNetworkFilter(line, origin);
  expect(r.rule).toBeNull();
  return r.notes.at(-1)?.code;
}

describe('hostnames', () => {
  it('normalises case, trailing dot and IDN', () => {
    expect(normalizeHostname('Ads.Example.COM.')).toBe('ads.example.com');
    expect(normalizeHostname('пример.рф')).toBe('xn--e1afmkfd.xn--p1ai');
    expect(normalizeHostname('bad host')).toBeNull();
    expect(normalizeHostname('')).toBeNull();
    expect(normalizeHostname('a/b')).toBeNull();
  });
});

describe('option splitting', () => {
  it('finds the option separator outside regexes', () => {
    expect(splitPatternAndOptions('||a.com^$script')).toEqual(['||a.com^', 'script']);
    expect(splitPatternAndOptions('/ads$/')).toEqual(['/ads$/', null]);
    expect(splitPatternAndOptions('/ads$/$image')).toEqual(['/ads$/', 'image']);
    expect(splitPatternAndOptions('||a.com^$removeparam=/^utm$/')).toEqual([
      '||a.com^',
      'removeparam=/^utm$/',
    ]);
    expect(splitPatternAndOptions('$script,domain=a.com')).toEqual(['', 'script,domain=a.com']);
    expect(splitPatternAndOptions('$/')).toEqual(['$/', null]);
  });
  it('splits on commas but not inside regex values or escapes', () => {
    expect(splitOptionList('script,domain=a.com|b.com')).toEqual(['script', 'domain=a.com|b.com']);
    expect(splitOptionList('removeparam=/a,b/,image')).toEqual(['removeparam=/a,b/', 'image']);
    expect(splitOptionList('csp=a\\,b,3p')).toEqual(['csp=a,b', '3p']);
  });
});

describe('network patterns', () => {
  it('recognises pure hostname rules and applies strict blocking', () => {
    const r = net('||Ads.Example.com^');
    expect(r.pattern).toEqual({ kind: 'hostname', hostname: 'ads.example.com' });
    expect(r.types).toBe(ALL_TYPES_MASK);
    expect(r.exception).toBe(false);
  });
  it('keeps default types (no documents) for other patterns', () => {
    expect(net('/banner/ad.').types).toBe(DEFAULT_TYPES_MASK);
    expect(net('||a.com/ads/').types).toBe(DEFAULT_TYPES_MASK);
    expect(net('||a.com^$script').types).toBe(typeBit('script'));
  });
  it('parses anchors and wildcards', () => {
    expect(net('|https://a.com/ad|').pattern).toEqual({
      kind: 'wildcard',
      value: 'https://a.com/ad',
      anchor: 'start',
      anchorEnd: true,
    });
    expect(net('**/ads/**').pattern).toEqual({
      kind: 'wildcard',
      value: '/ads/',
      anchor: 'none',
      anchorEnd: false,
    });
    expect(net('||*.a.com/x').pattern).toMatchObject({ anchor: 'none', value: '.a.com/x' });
    expect(net('||a.com/Path').pattern).toMatchObject({ value: 'a.com/path' });
    expect(net('||a.com/Path$match-case').pattern).toMatchObject({ value: 'a.com/Path' });
  });
  it('converts IDN hostnames to punycode', () => {
    expect(net('||пример.рф^').pattern).toEqual({ kind: 'hostname', hostname: 'xn--e1afmkfd.xn--p1ai' });
    expect(net('||пример.рф/ads').pattern).toMatchObject({ value: 'xn--e1afmkfd.xn--p1ai/ads' });
  });
  it('validates regexes', () => {
    expect(net('/^https?:\\/\\/ads\\./').pattern).toEqual({ kind: 'regex', source: '^https?:\\/\\/ads\\.' });
    expect(dropCode('/(unclosed/')).toBe('NOAD-P004');
  });
  it('rejects match-everything rules', () => {
    expect(dropCode('*')).toBe('NOAD-P005');
    expect(dropCode('|')).toBe('NOAD-P005');
    expect(net('*$script,domain=a.com').pattern).toEqual({ kind: 'any' });
    expect(net('$3p,script').party).toBe('third');
  });
});

describe('network options', () => {
  it('handles types, negation and aliases', () => {
    expect(typesFromMask(net('/ad$css,xhr,frame').types)).toEqual([
      'subdocument',
      'stylesheet',
      'xmlhttprequest',
    ]);
    expect(net('/ad$~script').types).toBe(DEFAULT_TYPES_MASK & ~typeBit('script'));
    // `$all` includes pop-ups, as in uBlock Origin; a request type never does.
    expect(net('/ad$all').types).toBe(ALL_TYPES_MASK | POPUP_TYPE_MASK);
    expect(net('/ad$~popup').types).toBe(DEFAULT_TYPES_MASK);
    expect(net('||pop.example^$popup,3p').types).toBe(POPUP_TYPE_MASK);
    expect(net('||pop.example^').types & POPUP_TYPE_MASK).toBe(0);
    expect(dropCode('/ad$popunder')).toBe('NOAD-P002');
    expect(dropCode('/ad$script,~script')).toBe('NOAD-P006');
  });
  it('handles party options', () => {
    expect(net('/ad$third-party').party).toBe('third');
    expect(net('/ad$~third-party').party).toBe('first');
    expect(net('/ad$1p').party).toBe('first');
    const strict = parseNetworkFilter('/ad$strict3p', origin);
    expect(strict.rule?.party).toBe('third');
    expect(strict.notes[0]?.code).toBe('NOAD-P010');
  });
  it('parses domain, to, denyallow and method lists', () => {
    const r = net(
      '||cdn.com^$domain=a.com|~b.a.com|example.*,to=x.com|~y.x.com,denyallow=ok.com,method=get|~post',
    );
    expect(r.initiatorDomains).toEqual({ include: ['a.com', 'example.*'], exclude: ['b.a.com'] });
    expect(r.requestDomains).toEqual({ include: ['x.com'], exclude: ['y.x.com'] });
    expect(r.denyallow).toEqual(['ok.com']);
    expect(r.methods).toEqual({ include: ['get'], exclude: ['post'] });
    expect(net('/ad$from=a.com').initiatorDomains?.include).toEqual(['a.com']);
  });
  it('drops rules whose narrowing option cannot be honoured', () => {
    expect(dropCode('/ad$domain=a.com|bad host')).toBe('NOAD-P003');
    expect(dropCode('/ad$domain=')).toBe('NOAD-P003');
    expect(dropCode('/ad$domain=/re/')).toBe('NOAD-P002');
    expect(dropCode('/ad$method=fetch')).toBe('NOAD-P003');
    expect(dropCode('/ad$frobnicate')).toBe('NOAD-P001');
    expect(dropCode('/ad$header=x')).toBe('NOAD-P002');
    expect(dropCode('/ad$constructor')).toBe('NOAD-P001');
  });
  it('parses exceptions and cosmetic exemptions', () => {
    const doc = net('@@||a.com^$document');
    expect(doc.exception).toBe(true);
    expect(doc.document).toBe(true);
    expect(net('@@||a.com^$ghide').cosmeticExemption).toBe('generichide');
    expect(net('@@||a.com^$elemhide').cosmeticExemption).toBe('elemhide');
    expect(dropCode('||a.com^$elemhide')).toBe('NOAD-P003');
  });
  it('parses redirect, removeparam and csp', () => {
    expect(net('||a.com/ad.js$script,redirect=noopjs:10').redirect).toEqual({
      resource: 'noopjs',
      onlyIfBlocked: false,
    });
    expect(net('||a.com/ad.js$redirect-rule=noopjs').redirect?.onlyIfBlocked).toBe(true);
    expect(net('||a.com^$empty').redirect?.resource).toBe('empty');
    expect(net('$removeparam=utm_source').removeparam).toBe('utm_source');
    expect(net('||a.com^$removeparam').removeparam).toBe(true);
    expect(net('$removeparam=/^utm_/i').removeparam).toEqual({ regex: '^utm_' });
    expect(dropCode('$removeparam=~keep')).toBe('NOAD-P002');
    expect(net("||a.com^$csp=script-src 'self'").csp).toBe("script-src 'self'");
    expect(net('@@||a.com^$csp').csp).toBe('');
    expect(dropCode('||a.com^$csp')).toBe('NOAD-P003');
  });
  it('accepts forms seen in EasyPrivacy and uBO lists', () => {
    expect(net('@@||g.com/a.js$redirect-rule,script,domain=m.how').redirect).toEqual({
      resource: '',
      onlyIfBlocked: true,
    });
    expect(dropCode('||g.com/a.js$redirect')).toBe('NOAD-P003');
    expect(net('||g.com/cx/api.js$script,redirect=google-analytics.com/cx/api.js:5').redirect?.resource).toBe(
      'google-analytics.com/cx/api.js',
    );
    expect(net('||a.com/x.js$rewrite=abp-resource:blank-js').redirect?.resource).toBe('noopjs');
    expect(dropCode('||a.com/x.js$rewrite=https://evil')).toBe('NOAD-P003');
    expect(net('||a.com^$script,_____,reason=x').types).toBe(typeBit('script'));
    expect(net('||[::]^$3p,domain=~[::1]|~localhost').pattern).toEqual({
      kind: 'hostname',
      hostname: '[::]',
    });
  });
  it('cancels rules with $badfilter', () => {
    const a = net('||a.com^$script');
    const b = net('||b.com^');
    const bad = net('||a.com^$script,badfilter');
    expect(bad.badfilter).toBe(true);
    const { kept, cancelled } = applyBadfilters([a, b, bad]);
    expect(kept).toEqual([b]);
    expect(cancelled).toBe(1);
  });
});

describe('$urlskip', () => {
  it('acts on top-level pages; steps are checked', () => {
    const r = net('||r.example/out?$urlskip=?url -base64');
    expect(r.urlskip).toEqual(['?url', '-base64']);
    expect(r.types).toBe(typeBit('document'));
    expect(net('||r.example^$doc,urlskip=?u').types).toBe(typeBit('document'));
    expect(net('@@||r.example^$urlskip').urlskip).toEqual([]);
    expect(dropCode('||r.example^$urlskip')).toBe('NOAD-P003');
    expect(dropCode('||r.example^$urlskip=?u =x')).toBe('NOAD-P003');
    expect(dropCode('||r.example^$media,urlskip=?u')).toBe('NOAD-P006');
  });
});

describe('cosmetic filters', () => {
  const cos = (line: string) => parseCosmeticFilter(line, origin);
  it('recognises `host>>` domains as unsupported cosmetic rules, never as network rules', () => {
    const r = cos('voe.sx>>,~cloudflare.com##+js(nowoif)');
    expect(r?.rule).toBeNull();
    expect(r?.notes[0]?.code).toBe('NOAD-P002');
    const list = parseList('lk21official.*>>,noxx.to>>##+js(acs, x)\n', {
      listId: 'x',
      layer: 'subscription',
      env: defaultPreprocessorEnv('chromium', 'dnr'),
    });
    expect(list.network).toHaveLength(0);
    expect(list.cosmetic).toHaveLength(0);
  });
  it('drops `##` lines with an invalid domain list instead of reading them as network rules', () => {
    const r = cos('nijie.info/ad_log.php#@#._banner_view');
    expect(r?.rule).toBeNull();
    expect(r?.notes[0]?.code).toBe('NOAD-P009');
  });
  it('classifies uBO and ABP syntax', () => {
    expect(cos('##.ad')?.rule).toMatchObject({
      kind: 'hide',
      domains: { include: [], exclude: [] },
      body: '.ad',
    });
    expect(cos('a.com,~b.a.com,ex.*##.ad')?.rule?.domains).toEqual({
      include: ['a.com', 'ex.*'],
      exclude: ['b.a.com'],
    });
    expect(cos('a.com#@#.ad')?.rule).toMatchObject({ kind: 'hide', exception: true });
    expect(cos('a.com##div:has-text(Sponsored)')?.rule?.kind).toBe('procedural');
    expect(cos('a.com##div:has(> .ad)')?.rule?.kind).toBe('hide');
    expect(cos('a.com##body:style(overflow: auto !important)')?.rule?.kind).toBe('style');
    expect(cos('a.com##.ad:remove()')?.rule?.kind).toBe('remove');
    expect(cos('a.com##+js(set-constant, x, 1)')?.rule?.kind).toBe('scriptlet');
    expect(cos('a.com##^script:has-text(ads)')?.rule).toMatchObject({
      kind: 'html',
      body: 'script:has-text(ads)',
    });
  });
  it('classifies AdGuard syntax', () => {
    expect(cos('a.com#?#div:contains(Ad)')?.rule?.kind).toBe('procedural');
    expect(cos('a.com#$#body { overflow: auto !important; }')?.rule?.kind).toBe('style');
    expect(cos("a.com#%#//scriptlet('abort-on-property-read', 'x')")?.rule?.kind).toBe('scriptlet');
    expect(cos('a.com$$script[tag-content="ad"]')?.rule?.kind).toBe('html');
  });
  it('accepts braces only where they cannot inject CSS', () => {
    expect(cos('a.com##.banner {max-height: 50px !important;}')?.rule?.kind).toBe('style');
    expect(cos('a.com##div[data-ft="{x}"]')?.rule?.kind).toBe('hide');
    expect(cos('a.com##a:matches-attr(href="/x[-\\w]{290,}/")')?.rule?.kind).toBe('procedural');
    expect(cos('a.com##.a} body {color:red')?.notes[0]?.code).toBe('NOAD-P009');
  });
  it('refuses unsafe or unsupported forms', () => {
    expect(cos('a.com#%#window.x = 1')?.notes[0]?.code).toBe('NOAD-P002');
    expect(cos('a.com#$#abort-on-property-read x')?.notes[0]?.code).toBe('NOAD-P002');
    expect(cos('##.a { x } .b { y }')?.notes[0]?.code).toBe('NOAD-P009');
    expect(cos('a.com##')?.notes[0]?.code).toBe('NOAD-P009');
    expect(cos('[$path=/x]a.com##.ad')?.notes[0]?.code).toBe('NOAD-P002');
    expect(cos('##^script')?.notes[0]?.code).toBe('NOAD-P009');
  });
  it('returns null for network rules', () => {
    expect(cos('||a.com^$script')).toBeNull();
    expect(cos('||a.com/#ad##x')).toBeNull();
  });
});

describe('preprocessor', () => {
  it('evaluates expressions', () => {
    expect(evaluateCondition('env_chromium', env)).toBe(true);
    expect(evaluateCondition('!env_chromium || env_firefox', env)).toBe(false);
    expect(evaluateCondition('(env_firefox || ext_ublock) && !adguard', env)).toBe(true);
    expect(evaluateCondition('unknown_token', env)).toBe(false);
    expect(evaluateCondition('constructor', env)).toBe(false);
    expect(evaluateCondition('(env_chromium', env)).toBeNull();
    expect(evaluateCondition('', env)).toBeNull();
  });
  it('skips inactive blocks, including nested ones', () => {
    const text = [
      '||keep1.com^',
      '!#if env_firefox',
      '||ff.com^',
      '!#if ext_ublock',
      '||nested.com^',
      '!#endif',
      '!#else',
      '||notff.com^',
      '!#endif',
      '!#include other.txt',
      '!#include ../escape.txt',
      '!#include https://evil.example/x.txt',
      '!#endif',
    ].join('\n');
    const r = parseList(text, { listId: 'l', layer: 'subscription', env });
    expect(r.network.map((n) => n.raw)).toEqual(['||keep1.com^', '||notff.com^']);
    expect(r.stats.skipped).toBe(2);
    expect(r.includes).toEqual(['other.txt']);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['NOAD-P007', 'NOAD-P007', 'NOAD-P008']);
  });
});

describe('lists', () => {
  it('detects formats', () => {
    expect(detectFormat('# hosts\n0.0.0.0 a.com\n127.0.0.1 b.com\n')).toBe('hosts');
    expect(detectFormat('a.com\nb.org\n# c\n')).toBe('domains');
    expect(detectFormat('! x\n||a.com^\n##.ad\n')).toBe('adblock');
    expect(detectFormat('')).toBe('adblock');
  });
  it('parses hosts files', () => {
    const text =
      '# Title: Test hosts\n127.0.0.1 localhost\n0.0.0.0 a.com b.com # trailing\n::1 ip6-localhost\n0.0.0.0 bad_host!\n';
    const r = parseList(text, { listId: 'h', layer: 'subscription', env });
    expect(r.format).toBe('hosts');
    expect(r.metadata.title).toBe('Test hosts');
    expect(r.network.map((n) => n.pattern)).toEqual([
      { kind: 'hostname', hostname: 'a.com' },
      { kind: 'hostname', hostname: 'b.com' },
    ]);
    expect(r.network[0]?.origin).toEqual({ listId: 'h', line: 3, layer: 'subscription' });
    expect(r.stats.dropped).toBe(1);
  });
  it('parses domain lists', () => {
    const r = parseList('# comment\nA.com\nb.org.\n', { listId: 'd', layer: 'subscription', env });
    expect(r.network.map((n) => n.pattern)).toEqual([
      { kind: 'hostname', hostname: 'a.com' },
      { kind: 'hostname', hostname: 'b.org' },
    ]);
  });
  it('parses an adblock list with metadata and mixed rules', () => {
    const text = [
      '﻿[Adblock Plus 2.0]',
      '! Title: Example List',
      '! Expires: 4 days (update frequency)',
      '! Homepage: https://example.org',
      '# a comment',
      '||ads.com^',
      '0.0.0.0 tracker.net',
      '##.banner',
      '@@||ads.com/ok.js$script',
      '/bad$frobnicate',
      'x'.repeat(70_000),
      '',
    ].join('\r\n');
    const r = parseList(text, { listId: 'e', layer: 'user', env });
    expect(r.metadata).toEqual({
      title: 'Example List',
      expiresMs: 4 * 86_400_000,
      homepage: 'https://example.org',
    });
    expect(r.stats).toMatchObject({ network: 3, cosmetic: 1, dropped: 2 });
    expect(r.diagnostics.map((d) => [d.line, d.code])).toEqual([
      [10, 'NOAD-P001'],
      [11, 'NOAD-P012'],
    ]);
    expect(r.network[2]?.origin.layer).toBe('user');
  });
  it('caps diagnostics but counts every drop', () => {
    const text = Array.from({ length: 50 }, (_, i) => `/x${i}$bogus`).join('\n');
    const r = parseList(text, { listId: 'c', layer: 'subscription', env, maxDiagnostics: 5 });
    expect(r.diagnostics).toHaveLength(5);
    expect(r.stats.dropped).toBe(50);
  });
  it('parses expiry values', () => {
    expect(parseExpires('12 hours')).toBe(12 * 3_600_000);
    expect(parseExpires('1 day')).toBe(86_400_000);
    expect(parseExpires('99 days')).toBe(14 * 86_400_000);
    expect(parseExpires('soon')).toBeUndefined();
  });
  it('never throws on hostile input', () => {
    const junk = [
      '$',
      '@@',
      '@@$',
      '||',
      '|||',
      '##',
      '#@#',
      '$$',
      '/',
      '//',
      '$$$$',
      '\u0000',
      '||^$~',
      '$domain=|',
      '!#if (',
      '!#else',
      '!#endif',
    ];
    expect(() => parseList(junk.join('\n'), { listId: 'j', layer: 'subscription', env })).not.toThrow();
  });
});
