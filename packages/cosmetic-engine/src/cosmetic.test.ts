import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CosmeticIndex,
  compileListCosmetics,
  isSafeDeclarations,
  isSafeSelector,
  lowGenericKey,
  parseProcedural,
} from './index.ts';

const compile = (text: string, id = 'test') => compileListCosmetics(id, text, 'chromium');

describe('stylesheet safety', () => {
  it('accepts ordinary selectors', () => {
    for (const s of ['.ad', '#banner > div', 'a[href*="ads"]', 'div:not(.x):nth-child(2)', '[data-a="}{"]']) {
      expect(isSafeSelector(s), s).toBe(true);
    }
  });
  it('refuses selectors that could escape their rule', () => {
    for (const s of [
      '.a{color:red}',
      '.a}',
      '.a /*',
      '*/ .b',
      '.a;',
      '[a="x',
      '.a(',
      '.a)',
      '.a\\',
      '@import "x"',
      '.a\n.b',
    ]) {
      expect(isSafeSelector(s), s).toBe(false);
    }
  });
  it('refuses declarations that load resources or escape', () => {
    expect(isSafeDeclarations('display: none !important')).toBe(true);
    expect(isSafeDeclarations('margin-top: 0 !important; height: calc(1px + 2px)')).toBe(true);
    for (const d of [
      'background: url(https://x/)',
      'background:image-set("a" 1x)',
      'a:b}',
      '@import x',
      'x: /* */',
      'a: \\75rl(x)',
    ]) {
      expect(isSafeDeclarations(d), d).toBe(false);
    }
  });
  it('keys generic selectors by their leading class or id', () => {
    expect(lowGenericKey('.ad > img')).toBe('.ad');
    expect(lowGenericKey('#top-banner')).toBe('#top-banner');
    expect(lowGenericKey('div.ad')).toBeNull();
    expect(lowGenericKey('.a, .b')).toBeNull();
  });
});

describe('procedural parser', () => {
  it('parses operator chains, aliases and actions', () => {
    const r = parseProcedural('div.post:has-text(/sponsored/i):upward(2) > .x:style(opacity: 0 !important)');
    expect(r).toEqual({
      ok: true,
      filter: {
        css: 'div.post',
        tasks: [
          { op: 'has-text', p: { re: 'sponsored', flags: 'i' } },
          { op: 'upward', n: 2 },
          { op: 'spath', css: '> .x' },
        ],
        action: { type: 'style', decls: 'opacity: 0 !important' },
      },
    });
    const abp = parseProcedural('div:-abp-has(span:-abp-contains(Ad))');
    expect(abp.ok && abp.filter.tasks[0]).toEqual({
      op: 'has',
      not: false,
      sub: { css: 'span', tasks: [{ op: 'has-text', p: { re: 'Ad', flags: '' } }] },
    });
  });
  it('keeps native :has() and :not() as CSS', () => {
    const r = parseProcedural('div:has(> .ad):not(.keep):has-text(x)');
    expect(r.ok && r.filter.css).toBe('div:has(> .ad):not(.keep)');
  });
  it('treats :not() with a procedural argument as a filter', () => {
    const r = parseProcedural('li:not(:has-text(keep))');
    expect(r.ok && r.filter.tasks).toEqual([
      { op: 'has', not: true, sub: { css: '', tasks: [{ op: 'has-text', p: { re: 'keep', flags: '' } }] } },
    ]);
  });
  it('handles regexes with parentheses and literal escaping', () => {
    const r = parseProcedural('p:has-text(/\\(ad\\)|promo/)');
    expect(r.ok && r.filter.tasks[0]).toEqual({ op: 'has-text', p: { re: '\\(ad\\)|promo', flags: '' } });
    const lit = parseProcedural('p:has-text(a.b*c)');
    expect(lit.ok && lit.filter.tasks[0]).toEqual({ op: 'has-text', p: { re: 'a\\.b\\*c', flags: '' } });
  });
  it('refuses what it cannot run safely', () => {
    for (const body of [
      'div:others()',
      'div:matches-prop(x)',
      'div:style(background: url(x))',
      'div:remove():has-text(x)',
      'div:has-text(/[/)',
      'div:upward(0)',
      'div:has-text(x',
      'div{x}:has-text(y)',
    ]) {
      expect(parseProcedural(body).ok, body).toBe(false);
    }
  });
});

describe('cosmetic index', () => {
  const index = new CosmeticIndex([
    compile(
      [
        '##.ad-box',
        '##.ad-box > img',
        '###top-ad',
        '##div[id^="ad-"]',
        '##.allowed-elsewhere',
        'example.com##.site-ad',
        'example.com,~shop.example.com##.promo',
        'example.*##.entity-ad',
        '~example.com##.not-on-example',
        'example.com##.card:has-text(Sponsored)',
        'example.com##.sticky:style(position: static !important)',
        'example.com##.gone:remove()',
        'example.com##+js(set-constant, x, 1)',
        'news.example.org##.x { remove: true; }',
        '##.bad{color:red}',
      ].join('\n'),
      'a',
    ),
    compile(
      [
        '#@#.allowed-elsewhere',
        'example.com#@#.ad-box',
        'example.com#@#.promo',
        '@@||quiet.example^$generichide',
        '@@||nothing.example^$elemhide',
        '@@||nospecific.example.com^$specifichide',
      ].join('\n'),
      'b',
    ),
  ]);

  it('serves domain-scoped and high-generic rules per page, with exceptions from any list', () => {
    const p = index.page('https://www.example.com/', 'www.example.com');
    expect(p.hide).toContain('.site-ad');
    expect(p.hide).toContain('.entity-ad');
    expect(p.hide).toContain('div[id^="ad-"]');
    expect(p.hide).not.toContain('.promo'); // excepted by list b
    expect(p.hide).not.toContain('.not-on-example');
    expect(p.styles).toEqual([['.sticky', 'position: static !important']]);
    expect(p.procedural.map((f) => f.action.type).sort()).toEqual(['hide', 'remove']);
    expect(p.scriptlets).toEqual([['set-constant.js', 'x', '1']]);
    expect(p.generic).toBe(true);
    expect(index.page('https://shop.example.com/', 'shop.example.com').hide).not.toContain('.promo');
    expect(index.page('https://other.test/', 'other.test').hide).toContain('.not-on-example');
    expect(index.page('https://example.co.uk/', 'example.co.uk').hide).toContain('.entity-ad');
    expect(index.page('https://news.example.org/', 'news.example.org').procedural[0]?.action).toEqual({
      type: 'remove',
    });
  });

  it('serves low-generic rules for reported classes and ids only', () => {
    const sel = index
      .generic('https://other.test/', 'other.test', ['.ad-box', '#top-ad', '.unrelated'])
      .sort();
    expect(sel).toEqual(['#top-ad', '.ad-box', '.ad-box > img']);
    expect(index.generic('https://other.test/', 'other.test', ['.allowed-elsewhere'])).toEqual([]);
    // example.com#@#.ad-box
    expect(index.generic('https://example.com/', 'example.com', ['.ad-box'])).toEqual(['.ad-box > img']);
  });

  it('honours $generichide, $elemhide and $specifichide', () => {
    const quiet = index.page('https://quiet.example/', 'quiet.example');
    expect(quiet.generic).toBe(false);
    expect(quiet.hide).toEqual([]);
    expect(index.generic('https://quiet.example/', 'quiet.example', ['.ad-box'])).toEqual([]);
    const nothing = index.page('https://nothing.example/', 'nothing.example');
    expect(nothing.hide).toEqual([]);
    expect(nothing.generic).toBe(false);
    const nospec = index.page('https://nospecific.example.com/', 'nospecific.example.com');
    expect(nospec.hide).not.toContain('.site-ad');
    expect(nospec.hide).toContain('div[id^="ad-"]');
  });

  it('normalises scriptlets, honours exceptions and keeps trusted ones to trusted lists', () => {
    const rules = [
      'example.com##+js(set-constant, x, 1)',
      'example.com##+js(ubo-set-constant.js, y, 2)',
      'example.com##+js(aopr, z)',
      'example.com##+js(trusted-set-constant, t, 3)',
      'example.com##+js(no-such-scriptlet)',
    ].join('\n');
    const p = (lists: ReturnType<typeof compile>[]) =>
      new CosmeticIndex(lists).page('https://example.com/', 'example.com');
    expect(p([compile(rules)]).scriptlets).toEqual([
      ['set-constant.js', 'x', '1'],
      ['set-constant.js', 'y', '2'],
      ['abort-on-property-read.js', 'z'],
    ]);
    expect(compile(rules).dropped).toMatchObject({
      'scriptlet "trusted-set-constant.js" needs a trusted list': 1,
      'unknown scriptlet "no-such-scriptlet"': 1,
    });
    const trusted = compileListCosmetics('ubo-filters', rules, 'chromium', { trustedScriptlets: true });
    expect(
      new CosmeticIndex([trusted]).page('https://example.com/', 'example.com').scriptlets,
    ).toContainEqual(['trusted-set-constant.js', 't', '3']);
    // An exception names the scriptlet in any spelling; `#@#+js()` turns all of them off.
    expect(
      p([compile(rules), compile('example.com#@#+js(abort-on-property-read, z)')]).scriptlets,
    ).toHaveLength(2);
    expect(p([compile(rules), compile('example.com#@#+js()')]).scriptlets).toEqual([]);
  });

  it('drops unsafe rules with a reason', () => {
    const b = compile('##.bad{color:red}\nexample.com##div:others()\n##div:has-text(x)');
    expect(b.high).toEqual([]);
    expect(b.dropped).toMatchObject({ ':others() is not supported': 1, 'generic procedural rule': 1 });
  });

  it('compiles the bundled lists', () => {
    const dir = new URL('../../../apps/extension/lists/', import.meta.url);
    const b = compileListCosmetics(
      'easylist',
      readFileSync(new URL('easylist.txt', dir), 'utf8'),
      'chromium',
    );
    expect(b.low.length).toBeGreaterThan(10_000);
    const idx = new CosmeticIndex([b]);
    expect(idx.page('https://example.com/', 'example.com').hide.length).toBeGreaterThan(100);
    // Everything that reached the bundle is stylesheet-safe.
    for (const [, s] of b.low) expect(isSafeSelector(s)).toBe(true);
    for (const s of b.high) expect(isSafeSelector(s)).toBe(true);
  });
});
