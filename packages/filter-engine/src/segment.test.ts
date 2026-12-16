import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import type { NetworkRule, RuleLayer } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import {
  compileSegment,
  deserializeSegment,
  FilterEngine,
  type FilterRequest,
  serializeSegment,
} from './index.ts';
import { regexTokens } from './pattern.ts';

const env = defaultPreprocessorEnv('firefox', 'webrequest');
const parse = (text: string, listId = 'a', layer: RuleLayer = 'subscription'): NetworkRule[] =>
  parseList(text, { listId, layer, env }).network;
const req = (url: string, type: FilterRequest['type'] = 'script', initiator = 'https://site.example/') => ({
  url,
  type,
  initiator,
});

const LIST = [
  '||ads.example^',
  '@@||ads.example/ok.js$script',
  '/banner/*/img^$image,third-party',
  '|https://start.example/ad',
  '/^https?:\\/\\/[a-z]+\\.tracker\\/px/$image',
  '*$script,domain=site.example|~safe.site.example',
  '||cdn.example/lib.js$important,redirect=noopjs',
  '*$removeparam=utm_source',
  '||frame.example^$csp=script-src none',
  '@@||docs.example^$document',
  '@@||nocss.example^$elemhide',
  '||ünïcode.example/päth$script',
  '||x.example^$denyallow=y.example,to=~z.example,method=post',
].join('\n');

describe('segments', () => {
  it('round-trip through bytes and decode every rule exactly', () => {
    const rules = parse(LIST);
    const seg = deserializeSegment(serializeSegment(compileSegment('a', 'subscription', rules)));
    const e = new FilterEngine([seg], true);
    rules.forEach((r, id) => expect(e.ruleAt(id)).toEqual(r));
  });

  it('decide the same from a deserialised snapshot as from rules', () => {
    const rules = parse(LIST);
    const direct = new FilterEngine(rules);
    const restored = new FilterEngine(
      [deserializeSegment(serializeSegment(compileSegment('a', 'subscription', rules)))],
      true,
    );
    const requests = [
      req('https://ads.example/x.js'),
      req('https://ads.example/ok.js'),
      req('https://img.test/banner/a/img?x', 'image'),
      req('https://start.example/ad.js'),
      req('https://abc.tracker/px', 'image'),
      req('https://any.test/s.js'),
      req('https://any.test/s.js', 'script', 'https://safe.site.example/'),
      req('https://cdn.example/lib.js'),
      req('https://xn--ncode-cvab.example/p%C3%A4th', 'script'),
      req('https://x.example/', 'script'),
      req('https://ads.example/x.js', 'script', 'https://docs.example/page'),
    ];
    for (const r of requests) {
      const a = direct.match(r);
      const b = restored.match(r);
      expect(b.action).toBe(a.action);
      expect(b.decidedBy?.rule.raw).toBe(a.decidedBy?.rule.raw);
    }
    expect(restored.removeParams({ url: 'https://a.test/?utm_source=x', type: 'document' })?.names).toEqual([
      'utm_source',
    ]);
    expect(restored.cspDirectives(req('https://frame.example/', 'subdocument')).directives).toEqual([
      'script-src none',
    ]);
    expect(restored.cosmeticExemptions('https://nocss.example/').elemhide).toBe(true);
  });

  it('apply $badfilter across lists', () => {
    const a = compileSegment('a', 'subscription', parse('||ads.example^\n||keep.example^', 'a'));
    const b = compileSegment('b', 'subscription', parse('||ads.example^$badfilter', 'b'));
    const e = new FilterEngine([a, b], true);
    expect(e.match(req('https://ads.example/x.js')).action).toBe('none');
    expect(e.match(req('https://keep.example/x.js')).action).toBe('block');
    expect(e.stats()).toMatchObject({ rules: 1, cancelledByBadfilter: 1, segments: 2 });
    // Without the second list the rule is back.
    expect(new FilterEngine([a], true).match(req('https://ads.example/x.js')).action).toBe('block');
  });

  it('keep user rules in the user tiers', () => {
    const sub = compileSegment('a', 'subscription', parse('@@||ads.example^'));
    const user = compileSegment('user', 'user', parse('||ads.example^', 'user', 'user'));
    const d = new FilterEngine([sub, user], true).match(req('https://ads.example/x.js'));
    expect(d).toMatchObject({ action: 'block', decidedBy: { tier: 'user-block' } });
    expect(d.overridden.map((m) => m.tier)).toEqual(['exception']);
  });

  it('reject foreign, outdated and truncated buffers', () => {
    const buf = serializeSegment(compileSegment('a', 'subscription', parse(LIST)));
    expect(() => deserializeSegment(new ArrayBuffer(4))).toThrow(/truncated/);
    const foreign = buf.slice(0);
    new DataView(foreign).setUint32(0, 0, true);
    expect(() => deserializeSegment(foreign)).toThrow(/Not a NoAd segment/);
    const old = buf.slice(0);
    new DataView(old).setUint32(4, 999, true);
    expect(() => deserializeSegment(old)).toThrow(/format 999/);
    expect(() => deserializeSegment(buf.slice(0, buf.byteLength - 64))).toThrow(/truncated/);
  });

  it('report their size', () => {
    const stats = new FilterEngine(parse(LIST)).stats();
    expect(stats.bytes).toBeGreaterThan(0);
    expect(stats.rules).toBe(13);
  });
});

describe('regex tokens', () => {
  it.each([
    ['(https?:\\/\\/)104\\.154\\..{100,}', ['154']],
    ['^https?:\\/\\/s3\\.*\\.amazonaws\\.com\\/[a-f0-9]{45,}', ['amazonaws', 'com']],
    ['\\/[0-9a-f]{32}\\/invoke\\.js', ['invoke']],
    ['\\/ads\\/', ['ads']],
    ['\\.Shop\\/', ['shop']],
    ['a|b\\/ads\\/', []],
    ['ads?\\/x\\/', []],
    ['foo\\/bar', []],
    ['\\/\\x2fab\\/', []],
    ['\\/(?:ads)\\/', []],
  ])('%s → %j', (source, tokens) => {
    expect(regexTokens(source)).toEqual(tokens);
  });

  it('only index regex rules under tokens the URL must contain', () => {
    const e = new FilterEngine(parse('/\\/ads\\/[0-9]+\\.js/$script'));
    expect(e.match(req('https://x.test/ads/12.js')).action).toBe('block');
    expect(e.match(req('https://x.test/ADS/12.js')).action).toBe('block');
    expect(e.match(req('https://x.test/adsx/12.js')).action).toBe('none');
  });
});
