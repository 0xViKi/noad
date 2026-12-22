import { describe, expect, it } from 'vitest';
import { MAX_LOADED_DOMAINS, thirdPartyHosts } from './page-loaded.ts';

describe('thirdPartyHosts', () => {
  it('keeps other sites only, most loads first', () => {
    expect(
      thirdPartyHosts('www.news.co.uk', [
        ['static.news.co.uk', 9],
        ['news.co.uk', 1],
        ['cdn.example.com', 2],
        ['fonts.gstatic.com', 5],
        ['a.example.com', 2],
      ]),
    ).toEqual([
      { domain: 'fonts.gstatic.com', count: 5 },
      { domain: 'a.example.com', count: 2 },
      { domain: 'cdn.example.com', count: 2 },
    ]);
  });
  it('drops malformed entries from the page and caps the list', () => {
    const pairs = [
      ['bad host!', 3],
      [42, 1],
      ['x.test', 'many'],
    ] as unknown as [string, number][];
    expect(thirdPartyHosts('site.test', pairs)).toEqual([]);
    const many = Array.from({ length: 150 }, (_, i) => [`h${i}.other.test`, 1] as [string, number]);
    expect(thirdPartyHosts('site.test', many)).toHaveLength(MAX_LOADED_DOMAINS);
  });
});
