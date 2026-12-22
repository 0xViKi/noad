import { defaultSitePolicy, type SitePolicy, sitePolicyFor } from '@noad/shared-types';
import type { DnrRule } from '@noad/rule-compiler';
import { describe, expect, it } from 'vitest';
import {
  ALLOWLIST_ONLY_RULE_ID,
  SCRIPTS_OFF_CSP,
  allowlistOnlyRule,
  SITE_RULE_ID_BASE,
  describeSiteBlock,
  scriptsOffFor,
  siteBlockFor,
  siteRuleInfo,
  siteRules,
  siteModeRules,
  isTopFrameQuirk,
  MODE_RULE_ID_BASE,
} from './site-policy.ts';

const site = (host: string, p: Partial<SitePolicy>): SitePolicy => ({ ...defaultSitePolicy(host), ...p });

describe('site policies', () => {
  const sites = [
    site('news.test', { scripts: true, images: true }),
    site('live.news.test', { frames: true }),
    site('bad.test', { deny: true }),
    site('shop.test', { thirdParty: true }),
  ];

  it('applies the most specific site, whole', () => {
    expect(sitePolicyFor(sites, 'www.news.test')?.host).toBe('news.test');
    expect(sitePolicyFor(sites, 'a.live.news.test')?.host).toBe('live.news.test');
    expect(sitePolicyFor(sites, 'other.test')).toBeNull();
    expect(sitePolicyFor(sites, 'xnews.test')).toBeNull();
  });

  it('decides requests on the engine path', () => {
    const req = (host: string, type: Parameters<typeof siteBlockFor>[1]['type'], top: string | null) =>
      siteBlockFor(sites, { host, type, initiatorHost: top, topHost: top });
    expect(req('cdn.test', 'script', 'news.test')).toEqual({ site: 'news.test', setting: 'scripts' });
    expect(req('news.test', 'image', 'www.news.test')).toEqual({ site: 'news.test', setting: 'images' });
    expect(req('cdn.test', 'stylesheet', 'news.test')).toBeNull();
    // The subdomain's own policy replaces its parent's: scripts allowed, frames blocked.
    expect(req('cdn.test', 'script', 'live.news.test')).toBeNull();
    expect(req('cdn.test', 'subdocument', 'live.news.test')).toEqual({
      site: 'live.news.test',
      setting: 'frames',
    });
    // Denylist: wherever the site loads, also as a page.
    expect(req('x.bad.test', 'document', null)).toEqual({ site: 'bad.test', setting: 'deny' });
    expect(req('bad.test', 'image', 'other.test')).toEqual({ site: 'bad.test', setting: 'deny' });
    // Third-party: other sites only.
    expect(req('cdn.other', 'xmlhttprequest', 'shop.test')).toEqual({
      site: 'shop.test',
      setting: 'thirdParty',
    });
    expect(req('img.shop.test', 'image', 'shop.test')).toBeNull();
    expect(req('cdn.test', 'script', null)).toBeNull();
    expect(siteBlockFor([], { host: 'a', type: 'script', initiatorHost: 'b', topHost: 'b' })).toBeNull();
    expect(scriptsOffFor(sites, 'www.news.test')).toBe(true);
    expect(scriptsOffFor(sites, 'live.news.test')).toBe(false);
    expect(describeSiteBlock({ site: 'news.test', setting: 'scripts' })).toBe(
      'Site setting on news.test: block scripts',
    );
  });

  it('compiles DNR rules, with subdomain entries excluded from their parent', () => {
    const top = siteRules(sites, 'top');
    expect(top.every((r) => r.priority === 7000)).toBe(true);
    expect(top.map((r) => r.id)).toEqual(top.map((_, i) => SITE_RULE_ID_BASE + i));
    const scripts = top.find((r) => r.condition.resourceTypes?.join() === 'script')!;
    expect(scripts.condition).toEqual({
      topDomains: ['news.test'],
      excludedTopDomains: ['live.news.test'],
      resourceTypes: ['script'],
    });
    const csp = top.find((r) => r.action.type === 'modifyHeaders')!;
    expect(csp).toMatchObject({
      action: {
        responseHeaders: [{ header: 'Content-Security-Policy', operation: 'append', value: SCRIPTS_OFF_CSP }],
      },
      condition: {
        requestDomains: ['news.test'],
        excludedRequestDomains: ['live.news.test'],
        resourceTypes: ['main_frame', 'sub_frame'],
      },
    });
    const deny = top.find((r) => r.condition.requestDomains?.[0] === 'bad.test')!;
    expect(deny.condition.resourceTypes).toContain('main_frame');
    const third = top.find((r) => r.condition.domainType === 'thirdParty')!;
    expect(third.condition.topDomains).toEqual(['shop.test']);
    expect(third.condition.resourceTypes).not.toContain('main_frame');

    const init = siteRules(sites, 'initiator');
    expect(init.find((r) => r.condition.resourceTypes?.join() === 'script')?.condition).toEqual({
      initiatorDomains: ['news.test'],
      excludedInitiatorDomains: ['live.news.test'],
      resourceTypes: ['script'],
    });
    expect(siteRules([], 'top')).toEqual([]);
  });

  it('maps a matched rule id back to its setting', () => {
    const rules = siteRules(sites, 'top');
    const info = rules.map((r) => siteRuleInfo(sites, r.id, 'top'));
    expect(info).toEqual([
      { site: 'news.test', setting: 'scripts' },
      { site: 'news.test', setting: 'scripts' },
      { site: 'news.test', setting: 'images' },
      { site: 'live.news.test', setting: 'frames' },
      { site: 'bad.test', setting: 'deny' },
      { site: 'shop.test', setting: 'thirdParty' },
    ]);
    expect(siteRuleInfo(sites, 5, 'top')).toBeNull();
    expect(siteRuleInfo(sites, SITE_RULE_ID_BASE + 99, 'top')).toBeNull();
  });

  it('Allowlist-only blocks third-party requests except to trusted hosts', () => {
    const a = { enabled: true, hosts: ['cdn.test'] };
    const req = (host: string, init: string, type: 'script' | 'document' = 'script') =>
      siteBlockFor([], { host, type, initiatorHost: type === 'document' ? null : init, topHost: init }, a);
    expect(req('ads.other', 'news.test')).toEqual({ site: '*', setting: 'allowlistOnly' });
    expect(req('img.cdn.test', 'news.test')).toBeNull();
    expect(req('static.news.test', 'news.test')).toBeNull();
    expect(req('other.test', 'news.test', 'document')).toBeNull();
    expect(
      siteBlockFor(
        [],
        { host: 'x.test', type: 'script', initiatorHost: 'y.test', topHost: 'y.test' },
        { enabled: false, hosts: [] },
      ),
    ).toBeNull();
    expect(describeSiteBlock({ site: '*', setting: 'allowlistOnly' })).toMatch(/Allowlist-only/);
    expect(allowlistOnlyRule({ enabled: false, hosts: [] })).toBeNull();
    expect(allowlistOnlyRule(a)).toMatchObject({
      id: ALLOWLIST_ONLY_RULE_ID,
      priority: 7000,
      action: { type: 'block' },
      condition: { domainType: 'thirdParty', excludedRequestDomains: ['cdn.test'] },
    });
  });
});

describe('site modes on Chromium Standard (Aggressive rules)', () => {
  const cond = (r: DnrRule) => r.condition;

  it('leaves the static ruleset in charge while no site has a mode', () => {
    expect(
      siteModeRules({ mode: 'aggressive', sites: [site('a.test', { images: true })] }, 'top'),
    ).toBeNull();
  });

  it('global Aggressive: blocks third-party scripts and frames except on sites set lower', () => {
    const rules = siteModeRules(
      {
        mode: 'aggressive',
        sites: [site('calm.test', { mode: 'medium' }), site('x.calm.test', { mode: 'aggressive' })],
      },
      'top',
    )!;
    expect(rules.map((r) => r.id)).toEqual([0, 1, 2, 3].map((i) => MODE_RULE_ID_BASE + i));
    expect(cond(rules[0]!)).toEqual({
      excludedTopDomains: ['calm.test'],
      domainType: 'thirdParty',
      resourceTypes: ['script'],
    });
    expect(cond(rules[1]!)).toMatchObject({ resourceTypes: ['sub_frame'] });
    // A subdomain set back to Aggressive under a calmer site.
    expect(cond(rules[2]!)).toEqual({
      topDomains: ['x.calm.test'],
      domainType: 'thirdParty',
      resourceTypes: ['script'],
    });
  });

  it('global Medium: blocks them only on sites set to Aggressive, minus their own exceptions', () => {
    const rules = siteModeRules(
      {
        mode: 'medium',
        sites: [site('hard.test', { mode: 'aggressive' }), site('ok.hard.test', { mode: 'light' })],
      },
      'initiator',
    )!;
    expect(rules).toHaveLength(2);
    expect(cond(rules[0]!)).toEqual({
      initiatorDomains: ['hard.test'],
      excludedInitiatorDomains: ['ok.hard.test'],
      domainType: 'thirdParty',
      resourceTypes: ['script'],
    });
    expect(siteModeRules({ mode: 'medium', sites: [site('a.test', { mode: 'light' })] }, 'top')).toEqual([]);
  });
});

describe('top-frame quirk', () => {
  it('recognises a page in a tab reported as a frame', () => {
    expect(isTopFrameQuirk({ type: 'sub_frame', frameId: 0, tabId: 4 })).toBe(true);
    expect(isTopFrameQuirk({ type: 'sub_frame', frameId: 12, tabId: 4 })).toBe(false);
    expect(isTopFrameQuirk({ type: 'main_frame', frameId: 0, tabId: 4 })).toBe(false);
    expect(isTopFrameQuirk({ type: 'sub_frame', frameId: 0, tabId: -1 })).toBe(false);
  });

  it('drops the frame rules, keeps the script rules', () => {
    const rules = siteModeRules({ mode: 'aggressive' }, 'top', { noFrames: true })!;
    expect(rules.map((r) => r.condition.resourceTypes)).toEqual([['script']]);
  });
});
