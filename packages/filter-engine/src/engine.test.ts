import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import type { RuleLayer } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { FilterEngine, type FilterRequest, patternTokens, registrableDomain } from './index.ts';

const env = defaultPreprocessorEnv('firefox', 'webrequest');
function engine(subscription: string, user = ''): FilterEngine {
  const parse = (text: string, layer: RuleLayer) => parseList(text, { listId: layer, layer, env }).network;
  return new FilterEngine([...parse(subscription, 'subscription'), ...parse(user, 'user')]);
}
const req = (
  url: string,
  type: FilterRequest['type'] = 'script',
  initiator = 'https://site.example/',
): FilterRequest => ({
  url,
  type,
  initiator,
});

describe('domains and tokens', () => {
  it('computes registrable domains with private suffixes', () => {
    expect(registrableDomain('a.b.example.co.uk')).toBe('example.co.uk');
    expect(registrableDomain('user.github.io')).toBe('user.github.io');
    expect(registrableDomain('127.0.0.1')).toBe('127.0.0.1');
  });
  it('extracts only bounded tokens', () => {
    expect(
      patternTokens({ kind: 'wildcard', value: '/ads/banner', anchor: 'none', anchorEnd: false }),
    ).toEqual(['ads']);
    expect(
      patternTokens({ kind: 'wildcard', value: 'ads.example.com/x^', anchor: 'hostname', anchorEnd: false }),
    ).toEqual(['ads', 'example', 'com', 'x'].filter((t) => t.length >= 2));
    expect(patternTokens({ kind: 'wildcard', value: 'ad*vert', anchor: 'none', anchorEnd: false })).toEqual(
      [],
    );
  });
});

describe('matching', () => {
  it('blocks by hostname, including subdomains and documents', () => {
    const e = engine('||ads.example^');
    expect(e.match(req('https://ads.example/x.js')).action).toBe('block');
    expect(e.match(req('https://cdn.ads.example/x.js')).action).toBe('block');
    expect(e.match(req('https://ads.example/', 'document', undefined)).action).toBe('block');
    expect(e.match(req('https://notads.example/x.js')).action).toBe('none');
    expect(e.match(req('https://ads.example.org/x.js')).action).toBe('none');
  });
  it('matches wildcard patterns with separators and anchors', () => {
    const e = engine(
      ['/banner/*/img^', '|https://start.example/ad', 'end.js|', '||cdn.example/ads/'].join('\n'),
    );
    expect(e.match(req('https://x.test/banner/big/img?x=1', 'image')).action).toBe('block');
    expect(e.match(req('https://x.test/banner/big/imgs', 'image')).action).toBe('none');
    expect(e.match(req('https://start.example/ad.js')).action).toBe('block');
    expect(e.match(req('http://start.example/ad.js')).action).toBe('none');
    expect(e.match(req('https://x.test/end.js')).action).toBe('block');
    expect(e.match(req('https://x.test/end.js?x')).action).toBe('none');
    expect(e.match(req('https://img.cdn.example/ads/1.png', 'image')).action).toBe('block');
    expect(e.match(req('https://evilcdn.example/ads/1.png', 'image')).action).toBe('none');
  });
  it('respects match-case and regex rules', () => {
    const e = engine(['/AdFrame$match-case', '/\\/ad[0-9]+\\.js$/'].join('\n'));
    expect(e.match(req('https://x.test/AdFrame.html', 'subdocument')).action).toBe('block');
    expect(e.match(req('https://x.test/adframe.html', 'subdocument')).action).toBe('none');
    expect(e.match(req('https://x.test/AD123.js')).action).toBe('block');
  });
  it('applies type, party, domain, to, denyallow and method conditions', () => {
    const e = engine(
      [
        '||t.example^$image',
        '||p.example^$third-party',
        '||d.example^$domain=site.example|~sub.site.example',
        '*$script,domain=only.example',
        '*$xhr,to=api.example|~ok.api.example',
        '*$script,3p,denyallow=cdn.example,domain=strict.example',
        '||m.example^$method=post',
        '||e.example^$domain=brand.*',
      ].join('\n'),
    );
    expect(e.match(req('https://t.example/a.png', 'image')).action).toBe('block');
    expect(e.match(req('https://t.example/a.js')).action).toBe('none');
    expect(e.match(req('https://p.example/a.js')).action).toBe('block');
    expect(e.match(req('https://p.example/a.js', 'script', 'https://www.p.example/')).action).toBe('none');
    expect(e.match(req('https://d.example/a.js')).action).toBe('block');
    expect(e.match(req('https://d.example/a.js', 'script', 'https://sub.site.example/')).action).toBe('none');
    expect(e.match(req('https://any.test/a.js', 'script', 'https://only.example/')).action).toBe('block');
    expect(e.match(req('https://any.test/a.js')).action).toBe('none');
    expect(e.match(req('https://api.example/x', 'xmlhttprequest')).action).toBe('block');
    expect(e.match(req('https://ok.api.example/x', 'xmlhttprequest')).action).toBe('none');
    expect(e.match(req('https://cdn.example/a.js', 'script', 'https://strict.example/')).action).toBe('none');
    expect(e.match(req('https://other.test/a.js', 'script', 'https://strict.example/')).action).toBe('block');
    expect(e.match({ ...req('https://m.example/x', 'xmlhttprequest'), method: 'POST' }).action).toBe('block');
    expect(e.match({ ...req('https://m.example/x', 'xmlhttprequest'), method: 'GET' }).action).toBe('none');
    expect(e.match(req('https://e.example/x.js', 'script', 'https://www.brand.co.uk/')).action).toBe('block');
  });
  it('ignores unparseable URLs', () => {
    expect(engine('||a.example^').match(req('not a url')).action).toBe('none');
  });
});

describe('precedence', () => {
  it('orders tiers: user exception > user block > important > exception > block', () => {
    const sub = [
      '||a.example^',
      '@@||a.example/ok.js',
      '||b.example^$important',
      '@@||b.example^',
      '@@||c.example^$important',
      '||c.example^$important',
    ].join('\n');
    const e = engine(sub, ['@@||b.example/mine.js', '||a.example/ok.js'].join('\n'));
    const ok = e.match(req('https://a.example/ok.js'));
    expect(ok).toMatchObject({ action: 'block', decidedBy: { tier: 'user-block' } });
    expect(ok.overridden.map((m) => m.tier)).toEqual(['exception', 'block']);
    expect(e.match(req('https://a.example/other.js')).action).toBe('block');
    expect(e.match(req('https://b.example/x.js'))).toMatchObject({
      action: 'block',
      decidedBy: { tier: 'important-block' },
    });
    expect(e.match(req('https://b.example/mine.js'))).toMatchObject({
      action: 'allow',
      decidedBy: { tier: 'user-exception' },
    });
    expect(e.match(req('https://c.example/x.js')).decidedBy?.tier).toBe('important-exception');
  });
  it('applies $document exceptions to the page and its subrequests', () => {
    const e = engine(['||ads.example^', '@@||trusted.example^$document'].join('\n'));
    expect(e.match(req('https://ads.example/a.js', 'script', 'https://trusted.example/page')).action).toBe(
      'allow',
    );
    expect(e.match(req('https://ads.example/a.js', 'script', 'https://other.example/')).action).toBe('block');
    expect(e.match({ url: 'https://trusted.example/', type: 'document' }).action).toBe('allow');
    expect(e.cosmeticExemptions('https://trusted.example/x')).toEqual({
      elemhide: true,
      generichide: false,
      specifichide: false,
    });
  });
  it('honours $badfilter', () => {
    const e = engine(['||a.example^', '||a.example^$badfilter'].join('\n'));
    expect(e.match(req('https://a.example/x.js')).action).toBe('none');
    expect(e.stats().cancelledByBadfilter).toBe(1);
  });
});

describe('modifiers', () => {
  it('redirects blocked requests, honouring redirect-rule and exceptions', () => {
    const e = engine(
      [
        '||ga.example/analytics.js$script,redirect=noopjs',
        '||ads.example^',
        '||ads.example/lib.js$redirect-rule=noopjs',
        '||free.example/lib.js$redirect-rule=noopjs',
        '||ga.example/x.js$script,redirect=noopjs',
        '@@||ga.example/x.js$redirect',
      ].join('\n'),
    );
    expect(e.match(req('https://ga.example/analytics.js'))).toMatchObject({
      action: 'redirect',
      redirect: { resource: 'noopjs' },
    });
    expect(e.match(req('https://ads.example/lib.js')).action).toBe('redirect');
    expect(e.match(req('https://ads.example/other.js')).action).toBe('block');
    // redirect-rule alone never blocks.
    expect(e.match(req('https://free.example/lib.js')).action).toBe('none');
    // Redirect disabled: still blocked, not redirected.
    expect(e.match(req('https://ga.example/x.js')).action).toBe('block');
  });
  it('collects removeparam and csp with exceptions', () => {
    const e = engine(
      [
        '$removeparam=utm_source',
        '$removeparam=/^utm_/',
        '||keep.example^$removeparam',
        '@@||keep.example^$removeparam',
        '@@||semi.example^$removeparam=utm_source',
        "||csp.example^$csp=script-src 'none'",
        '||csp.example^$csp=worker-src none',
        '@@||csp.example/ok$csp=worker-src none',
      ].join('\n'),
    );
    const doc = (url: string): FilterRequest => ({ url, type: 'document' });
    expect(e.removeParams(doc('https://x.test/?utm_source=a'))?.names).toEqual(['utm_source']);
    expect(e.removeParams(doc('https://x.test/'))?.patterns).toHaveLength(1);
    expect(e.removeParams(doc('https://keep.example/'))).toBeNull();
    expect(e.removeParams(doc('https://semi.example/'))?.names).toEqual([]);
    expect(e.cspDirectives(doc('https://csp.example/')).directives).toEqual([
      "script-src 'none'",
      'worker-src none',
    ]);
    expect(e.cspDirectives(doc('https://csp.example/ok')).directives).toEqual(["script-src 'none'"]);
  });
  it('reports cosmetic exemptions', () => {
    const e = engine(['@@||g.example^$generichide', '@@||s.example^$specifichide'].join('\n'));
    expect(e.cosmeticExemptions('https://www.g.example/')).toMatchObject({
      generichide: true,
      elemhide: false,
    });
    expect(e.cosmeticExemptions('https://s.example/')).toMatchObject({ specifichide: true });
  });
  it('does not treat modifier exceptions as allow rules', () => {
    const e = engine(['||ads.example^', '@@||ads.example^$removeparam', '@@||ads.example^$ghide'].join('\n'));
    expect(e.match(req('https://ads.example/x.js')).action).toBe('block');
  });
});

describe('$urlskip', () => {
  const doc = (url: string): FilterRequest => ({ url, type: 'document' });
  const all = () => true;
  it('skips trusted redirects on pages, not when blocked (unless -blocked), not with an exception', () => {
    const e = engine(
      '||r.example/out?$urlskip=?u\n||r.example/b?$urlskip=?u\n||r.example/b?u=\n||r.example/x?$urlskip=?u -blocked',
    );
    const u = 'https://r.example/out?u=https%3A%2F%2Fa.example%2F';
    expect(e.urlSkip(doc(u), false, all)?.url).toBe('https://a.example/');
    expect(e.urlSkip(doc(u), false, () => false)).toBeNull();
    expect(e.urlSkip({ ...doc(u), type: 'script' }, false, all)).toBeNull();
    expect(e.urlSkip(doc('https://r.example/out?v=1'), false, all)).toBeNull();
    expect(e.urlSkip(doc('https://r.example/b?u=https://a.example/'), true, all)).toBeNull();
    expect(e.urlSkip(doc('https://r.example/x?u=https://a.example/'), true, all)?.url).toBe(
      'https://a.example/',
    );
    const ex = engine('||r.example/out?$urlskip=?u', '@@||r.example^$urlskip');
    expect(ex.urlSkip(doc(u), false, all)).toBeNull();
  });
});

describe('lists left out of one decision (a site mode)', () => {
  const parse = (text: string, listId: string) =>
    parseList(text, { listId, layer: 'subscription', env }).network;
  const e = new FilterEngine([
    ...parse('||ads.example^\n||cdn.example^$removeparam=utm_x', 'base'),
    ...parse('||tracker.example^\n@@||ads.example/ok.js', 'strong-only'),
  ]);

  it('ignores the rules of skipped lists, blocks and exceptions alike', () => {
    expect(e.match(req('https://tracker.example/t.js')).action).toBe('block');
    expect(e.match(req('https://tracker.example/t.js'), new Set(['strong-only'])).action).toBe('none');
    expect(e.match(req('https://ads.example/ok.js')).action).toBe('allow');
    expect(e.match(req('https://ads.example/ok.js'), new Set(['strong-only'])).action).toBe('block');
    // An unknown list name changes nothing; the next call sees every list again.
    expect(e.match(req('https://tracker.example/t.js'), new Set(['nope'])).action).toBe('block');
    expect(e.match(req('https://tracker.example/t.js')).action).toBe('block');
  });

  it('applies to $removeparam too', () => {
    const r = req('https://cdn.example/a?utm_x=1', 'document');
    expect(e.removeParams(r)?.names).toEqual(['utm_x']);
    expect(e.removeParams(r, new Set(['base']))).toBeNull();
  });
});
