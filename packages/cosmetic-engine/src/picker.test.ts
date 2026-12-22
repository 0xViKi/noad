import { describe, expect, it } from 'vitest';
import {
  annoyanceCss,
  CHAT_SELECTORS,
  checkPickerFilter,
  isSafeSelector,
  NEWSLETTER_SELECTORS,
  networkFilterFor,
} from './index.ts';
import { looksRandom } from './content/picker.ts';

describe('checkPickerFilter', () => {
  const host = 'www.news.example';
  it('accepts hiding filters for the site or a parent domain', () => {
    expect(checkPickerFilter(' news.example##.ad ', host)).toEqual({
      ok: true,
      kind: 'cosmetic',
      filter: 'news.example##.ad',
      selector: '.ad',
      procedural: false,
    });
    expect(checkPickerFilter('www.news.example##div:has-text(Sponsored)', host)).toMatchObject({
      ok: true,
      procedural: true,
    });
    expect(checkPickerFilter('||ads.example/x.png', host)).toEqual({
      ok: true,
      kind: 'network',
      filter: '||ads.example/x.png',
    });
  });
  it.each([
    ['', /empty/],
    ['a##.x\nb##.y', /one filter/],
    ['! comment', /comment/],
    ['##.ad', /every site/],
    ['other.example##.ad', /not this site/],
    ['news.example,other.example##.ad', /not this site/],
    ['news.example#@#.ad', /exceptions/],
    ['news.example##+js(set-constant, a, 1)', /hiding filters only/],
    ['news.example##body:style(color: red)', /hiding filters only/],
    ['news.example##.a{}', /unsafe|cannot read|hiding filters only/],
    ['news.example##div:has-text(/(/)', /Invalid selector/],
    ['@@||ads.example^', /exceptions/],
    [`news.example##.${'a'.repeat(2100)}`, /too long/],
  ])('refuses %j', (text, error) => {
    const r = checkPickerFilter(text, host);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(error);
  });
});

describe('picker helpers', () => {
  it('suggests a blocking filter for a resource', () => {
    expect(networkFilterFor('https://cdn.ads.example/img/b.png?x=1#y')).toBe('||cdn.ads.example/img/b.png');
    expect(networkFilterFor('https://cdn.ads.example/')).toBe('||cdn.ads.example^');
    expect(networkFilterFor('data:image/png;base64,AAAA')).toBeNull();
    expect(networkFilterFor('not a url')).toBeNull();
  });
  it('leaves generated class names out of selectors', () => {
    for (const name of ['css-1q2w3e', 'sc-bdVaJa', 'aB3xY9kq', 'x8f7a6b5c4d3', 'a'.repeat(41)]) {
      expect(looksRandom(name), name).toBe(true);
    }
    for (const name of ['ad-banner', 'top_promo', 'sidebar', 'col-md-4', 'h2']) {
      expect(looksRandom(name), name).toBe(false);
    }
  });
});

describe('checkPickerFilter: all sites', () => {
  it('refuses a filter without a site unless the user chose all sites', () => {
    expect(checkPickerFilter('##.ad-slot', 'example.com').ok).toBe(false);
    expect(checkPickerFilter('##.ad-slot', 'example.com', { allowGeneric: true })).toMatchObject({
      ok: true,
      kind: 'cosmetic',
      filter: '##.ad-slot',
    });
  });
  it('still refuses exceptions and unsafe selectors with all sites', () => {
    expect(checkPickerFilter('#@#.ad-slot', 'example.com', { allowGeneric: true }).ok).toBe(false);
    expect(checkPickerFilter('##div{}', 'example.com', { allowGeneric: true }).ok).toBe(false);
  });
});

describe('annoyanceCss', () => {
  it('hides known chat and sign-up vendors only for the kinds turned on', () => {
    expect(annoyanceCss([])).toBe('');
    expect(annoyanceCss(['sticky', 'floatingVideo'])).toBe('');
    const chat = annoyanceCss(['chat']);
    expect(chat).toContain('#intercom-container');
    expect(chat).not.toContain('.mc-modal');
    expect(chat.trim().endsWith('{display:none!important}')).toBe(true);
    expect(annoyanceCss(['newsletter'])).toContain('.mc-modal');
  });
  it('uses only safe selectors', () => {
    for (const s of [...CHAT_SELECTORS, ...NEWSLETTER_SELECTORS]) expect(isSafeSelector(s), s).toBe(true);
  });
});
