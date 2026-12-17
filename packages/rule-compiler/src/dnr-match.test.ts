import { describe, expect, it } from 'vitest';
import { matchDnr, urlFilterRegExp, type SourcedDnrRule } from './dnr-match.ts';

const rule = (id: number, priority: number, type: string, condition: SourcedDnrRule['condition']) =>
  ({ id, priority, action: { type }, condition }) as SourcedDnrRule;

describe('DNR matching model', () => {
  it('reads urlFilter syntax like Chromium', () => {
    const t = (f: string, url: string) => urlFilterRegExp(f, false).test(url);
    expect(t('||ads.example^', 'https://ads.example/x')).toBe(true);
    expect(t('||ads.example^', 'https://cdn.ads.example/x')).toBe(true);
    expect(t('||ads.example^', 'https://badads.example/x')).toBe(false);
    expect(t('||ads.example^', 'https://ads.example.org/')).toBe(false);
    expect(t('||ads.example^', 'https://ads.example')).toBe(true); // ^ matches the end
    expect(t('|https://a.test/x|', 'https://a.test/x')).toBe(true);
    expect(t('|https://a.test/x|', 'https://a.test/xy')).toBe(false);
    expect(t('/banner*.gif', 'https://a.test/img/banner-1.gif')).toBe(true);
    expect(t('/Banner', 'https://a.test/banner')).toBe(true); // case-insensitive by default
    expect(urlFilterRegExp('/Banner', true).test('https://a.test/banner')).toBe(false);
    expect(t('a.test^x', 'https://a.test/x')).toBe(true);
    expect(t('a.test^x', 'https://a.testax')).toBe(false);
    // '|' inside the pattern is a plain character.
    expect(t('/addyn|*|adtech;', 'https://a.test/addyn|3.0|adtech;x')).toBe(true);
    expect(t('/addyn|*|adtech;', 'https://example.org/assets/app.js')).toBe(false);
  });

  it('applies conditions: types, domains, party, methods', () => {
    const r = rule(1, 1, 'block', {
      urlFilter: '||t.test^',
      resourceTypes: ['script'],
      initiatorDomains: ['news.test'],
      excludedInitiatorDomains: ['ok.news.test'],
      domainType: 'thirdParty',
      requestMethods: ['get'],
    });
    const base = { url: 'https://t.test/a.js', type: 'script' as const, initiator: 'https://www.news.test' };
    expect(matchDnr([r], base).action).toBe('block');
    expect(matchDnr([r], { ...base, type: 'image' }).action).toBe('none');
    expect(matchDnr([r], { ...base, initiator: 'https://ok.news.test' }).action).toBe('none');
    expect(matchDnr([r], { ...base, initiator: 'https://other.test' }).action).toBe('none');
    expect(matchDnr([r], { ...base, method: 'POST' }).action).toBe('none');
    expect(
      matchDnr([r], { ...base, url: 'https://www.t.test/a.js', initiator: 'https://www.t.test' }).action,
    ).toBe('none');
    // No resource types: every type but main_frame.
    const any = rule(2, 1, 'block', { urlFilter: '||t.test^' });
    expect(matchDnr([any], { url: 'https://t.test/', type: 'main_frame' }).action).toBe('none');
    expect(matchDnr([any], { url: 'https://t.test/', type: 'image' }).action).toBe('block');
  });

  it('picks the highest priority, then allow over block over redirect', () => {
    const req = { url: 'https://t.test/a.js', type: 'script' as const, initiator: 'https://p.test' };
    const block = rule(1, 2, 'block', { urlFilter: '||t.test^' });
    const allow = rule(2, 2, 'allow', { urlFilter: '||t.test^' });
    const redirect = rule(3, 2, 'redirect', { urlFilter: '||t.test^' });
    const strong = rule(4, 5, 'block', { urlFilter: 'a.js' });
    expect(matchDnr([block, redirect], req).rule?.id).toBe(1);
    expect(matchDnr([block, allow, redirect], req).rule?.id).toBe(2);
    expect(matchDnr([block, allow, strong], req).rule?.id).toBe(4);
    expect(matchDnr([block, allow, strong], req).matched.map((r) => r.id)).toEqual([4, 2, 1]);
  });

  it('allowAllRequests on the frame allows its requests at that priority', () => {
    const page = rule(1, 3, 'allowAllRequests', { urlFilter: '||p.test^', resourceTypes: ['main_frame'] });
    const block = rule(2, 2, 'block', { urlFilter: '||t.test^' });
    const strong = rule(3, 4, 'block', { urlFilter: '||t.test^' });
    const req = { url: 'https://t.test/a.js', type: 'script' as const, initiator: 'https://p.test' };
    expect(matchDnr([page, block], req).action).toBe('allowAllRequests');
    expect(matchDnr([page, block, strong], req).action).toBe('block');
    expect(matchDnr([page], { url: 'https://p.test/', type: 'main_frame' }).action).toBe('allowAllRequests');
  });

  it('regexFilter, and a regex Chromium would reject never matches', () => {
    const r = rule(1, 1, 'block', { regexFilter: '^https://t\\.test/[0-9]+\\.js' });
    expect(matchDnr([r], { url: 'https://t.test/12.js', type: 'script' }).action).toBe('block');
    expect(matchDnr([r], { url: 'https://t.test/x.js', type: 'script' }).action).toBe('none');
    const bad = rule(2, 1, 'block', { regexFilter: '(' });
    expect(matchDnr([bad], { url: 'https://t.test/(', type: 'script' }).action).toBe('none');
  });
});
