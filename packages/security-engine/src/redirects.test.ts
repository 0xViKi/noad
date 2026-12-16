import { describe, expect, it } from 'vitest';
import { analyzeRedirects } from './redirects.ts';

const codes = (chain: string[]) => analyzeRedirects(chain).findings.map((f) => `${f.code}:${f.confidence}`);

describe('analyzeRedirects', () => {
  it('counts hops and cross-site hops', () => {
    const a = analyzeRedirects([
      'https://a.example/',
      'https://www.a.example/',
      'https://b.example/',
      'https://c.example/',
    ]);
    expect(a.hops).toBe(3);
    expect(a.crossSiteHops).toBe(2);
    expect(a.sites).toEqual(['a.example', 'a.example', 'b.example', 'c.example']);
    expect(a.final?.hostname).toBe('c.example');
  });

  it('gives nothing for a single URL', () => {
    expect(analyzeRedirects(['https://a.example/']).findings).toEqual([]);
    expect(analyzeRedirects([]).hops).toBe(0);
  });

  it('notes long chains, many sites and shorteners at low confidence', () => {
    expect(
      codes([
        'https://bit.ly/x',
        'https://a.example/',
        'https://b.example/',
        'https://c.example/',
        'https://d.example/',
        'https://e.example/',
      ]),
    ).toEqual(['redirect-many-hops:low', 'redirect-cross-site:low', 'redirect-shortener:low']);
  });

  it('flags a downgrade from HTTPS to HTTP', () => {
    expect(codes(['https://a.example/', 'http://b.example/'])).toEqual(['redirect-downgrade:medium']);
  });

  it('flags a chain that ends on a lookalike', () => {
    expect(codes(['https://news.example/', 'https://paypal.com.account-check.xyz/'])).toEqual([
      'redirect-lookalike-end:high',
    ]);
  });

  it('skips URLs it cannot parse', () => {
    expect(analyzeRedirects(['nope', 'https://a.example/']).hops).toBe(0);
  });
});
