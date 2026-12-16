import type { DnrRule } from '@noad/rule-compiler';
import { describe, expect, it } from 'vitest';
import { domainRuleFor } from './dnr-lookup.ts';

const rule = (id: number, priority: number, type: string, condition: DnrRule['condition']): DnrRule =>
  ({ id, priority, action: { type }, condition }) as DnrRule;

describe('domainRuleFor', () => {
  const block = rule(1, 1, 'block', { urlFilter: '||ads.example^' });
  const blockDoc = rule(2, 1, 'block', {
    requestDomains: ['track.example'],
    resourceTypes: ['main_frame', 'script'],
  });
  it('finds whole-domain rules for subdomains, by use', () => {
    expect(domainRuleFor([block], 'x.ads.example', 'thirdParty')).toBe(block);
    // No resourceTypes: DNR leaves main_frame out.
    expect(domainRuleFor([block], 'ads.example', 'page')).toBeNull();
    expect(domainRuleFor([blockDoc], 'track.example', 'page')).toBe(blockDoc);
    expect(domainRuleFor([block], 'notads.example', 'thirdParty')).toBeNull();
  });
  it('ignores rules on paths, patterns, initiators and tabs', () => {
    const rules = [
      rule(3, 1, 'block', { urlFilter: '||ads.example/banner' }),
      rule(4, 1, 'block', { regexFilter: 'ads' }),
      rule(5, 1, 'block', { urlFilter: '||ads.example^', initiatorDomains: ['news.test'] }),
      rule(6, 1, 'block', { requestDomains: ['ads.example'], tabIds: [1] }),
    ];
    expect(domainRuleFor(rules, 'ads.example', 'thirdParty')).toBeNull();
  });
  it('takes the highest priority, and an allow at equal priority', () => {
    const allow = rule(7, 1, 'allow', { requestDomains: ['ads.example'] });
    const high = rule(8, 5, 'block', { requestDomains: ['ads.example'] });
    expect(domainRuleFor([block, allow], 'ads.example', 'thirdParty')).toBe(allow);
    expect(domainRuleFor([block, allow, high], 'ads.example', 'thirdParty')).toBe(high);
    const excluded = rule(9, 1, 'block', {
      requestDomains: ['example'],
      excludedRequestDomains: ['ads.example'],
    });
    expect(domainRuleFor([excluded], 'ads.example', 'thirdParty')).toBeNull();
  });
  it('respects first- and third-party conditions', () => {
    const tp = rule(10, 1, 'block', {
      requestDomains: ['ads.example'],
      domainType: 'thirdParty',
      resourceTypes: ['main_frame', 'script'],
    });
    expect(domainRuleFor([tp], 'ads.example', 'page')).toBeNull();
    expect(domainRuleFor([tp], 'ads.example', 'thirdParty')).toBe(tp);
  });
});
