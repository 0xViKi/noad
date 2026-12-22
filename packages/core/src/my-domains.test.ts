import { describe, expect, it } from 'vitest';
import { MY_DOMAIN_LISTS, blockCategory, myDomainRules } from '@noad/catalog';
import { domainsOfRules, normalizeDomain, parseDomainText } from './my-domains.ts';

describe('blocked domains input', () => {
  it('accepts host names, addresses, hosts lines and domain rules', () => {
    const ok = (s: string) => {
      const c = normalizeDomain(s);
      return c.ok ? c.domain : null;
    };
    expect(ok(' Ads.Example.COM ')).toBe('ads.example.com');
    expect(ok('https://cdn.ads.example:8443/a.js?x=1')).toBe('cdn.ads.example');
    expect(ok('||clickadu.tech^')).toBe('clickadu.tech');
    expect(ok('*.tracker.example')).toBe('tracker.example');
    expect(ok('bücher.example')).toBe('xn--bcher-kva.example');
    expect(ok('203.0.113.9')).toBe('203.0.113.9');
    for (const bad of [
      '',
      'com',
      'co.uk',
      'github.io',
      'localhost',
      '0.0.0.0',
      '999.1.1.1',
      'a b.example',
      'x..y',
    ]) {
      expect(ok(bad), bad).toBeNull();
    }
  });

  it('reads imported text and the rules it writes', () => {
    const r = parseDomainText(
      '! c\n# c\n0.0.0.0 a.example b.example # note\n||c.example^\nd.example\nnope\n',
      100,
    );
    expect(r).toEqual({ domains: ['a.example', 'b.example', 'c.example', 'd.example'], refused: ['nope'] });
    expect(parseDomainText('a.example\nb.example\nc.example', 2).domains).toEqual(['a.example', 'b.example']);
    const rules = [...myDomainRules('a.example', 'ads'), ...myDomainRules('m.example', 'malware')].join('\n');
    expect(domainsOfRules(rules)).toEqual(['a.example', 'm.example']);
  });

  it('rules and statistics follow the kind', () => {
    expect(myDomainRules('a.example', 'privacy')).toEqual(['||a.example^$~document', '||a.example^$popup']);
    expect(myDomainRules('a.example', 'malware')).toEqual(['||a.example^$all']);
    expect(blockCategory(MY_DOMAIN_LISTS.ads.id)).toBe('ads');
    expect(blockCategory(MY_DOMAIN_LISTS.privacy.id)).toBe('trackers');
    expect(blockCategory(MY_DOMAIN_LISTS.malware.id)).toBe('threats');
  });
});
