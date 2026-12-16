/**
 * Per-site settings (tier 2 of ARCHITECTURE §5.4): block scripts, images,
 * frames or third-party requests on a site, and the denylist.
 *
 * Scope: a policy covers its site and the site's subdomains. For a page, the
 * most specific listed site's policy applies, whole. The denylist applies to
 * the requested site wherever it loads.
 */
import { isThirdParty } from '@noad/filter-engine';
import { type DnrRule, type DnrResourceType, SITE_POLICY_PRIORITY } from '@noad/rule-compiler';
import {
  type AllowlistOnly,
  type ResourceType,
  type SitePolicy,
  type SiteSwitch,
  coversHost,
  sitePolicyFor,
} from '@noad/shared-types';

/** Dynamic rule ids of per-site settings: [SITE_RULE_ID_BASE, SITE_RULE_ID_END). */
export const SITE_RULE_ID_BASE = 100_000;
export const SITE_RULE_ID_END = 200_000;

/** The page policy for "block scripts": inline scripts too. */
export const SCRIPTS_OFF_CSP = "script-src 'none'";

/** Why a site setting blocked a request. */
export interface SiteBlock {
  /** The listed site whose setting decided. */
  site: string;
  setting: SiteSwitch | 'deny' | 'allowlistOnly';
}

export const SITE_SETTING_LABEL: Readonly<Record<SiteBlock['setting'], string>> = {
  scripts: 'block scripts',
  images: 'block images',
  frames: 'block frames',
  thirdParty: 'block third-party requests',
  deny: 'denylist',
  allowlistOnly: 'Allowlist-only (third-party host not trusted)',
};

/** Human-readable rule text for the logger. */
export function describeSiteBlock(b: SiteBlock): string {
  if (b.setting === 'allowlistOnly') return SITE_SETTING_LABEL.allowlistOnly;
  return `Site setting on ${b.site}: ${SITE_SETTING_LABEL[b.setting]}`;
}

/** Dynamic rule id of the Allowlist-only rule (backend-owned ids are below 1000). */
export const ALLOWLIST_ONLY_RULE_ID = 2;

export interface SiteRequest {
  /** Request hostname. */
  host: string;
  type: ResourceType;
  /** Hostname of the frame that made the request (null for navigations). */
  initiatorHost: string | null;
  /** Hostname of the top-level page (null when unknown). */
  topHost: string | null;
}

/** The engine path (Firefox, Chromium Full): the site setting that blocks this request, if any. */
export function siteBlockFor(
  sites: readonly SitePolicy[] | undefined,
  req: SiteRequest,
  allowlistOnly?: AllowlistOnly,
): SiteBlock | null {
  if (
    allowlistOnly?.enabled === true &&
    req.type !== 'document' &&
    req.initiatorHost !== null &&
    isThirdParty(req.host, req.initiatorHost) &&
    !allowlistOnly.hosts.some((h) => coversHost(h, req.host))
  ) {
    return { site: '*', setting: 'allowlistOnly' };
  }
  if (!sites || sites.length === 0) return null;
  const denied = sitePolicyFor(sites, req.host);
  if (denied?.deny) return { site: denied.host, setting: 'deny' };
  if (req.type === 'document' || req.topHost === null) return null;
  const p = sitePolicyFor(sites, req.topHost);
  if (!p) return null;
  if (p.scripts && req.type === 'script') return { site: p.host, setting: 'scripts' };
  if (p.images && req.type === 'image') return { site: p.host, setting: 'images' };
  if (p.frames && req.type === 'subdocument') return { site: p.host, setting: 'frames' };
  if (p.thirdParty && req.initiatorHost !== null && isThirdParty(req.host, req.initiatorHost)) {
    return { site: p.host, setting: 'thirdParty' };
  }
  return null;
}

/** The engine path: true when the page on `host` must get the "no scripts" policy. */
export function scriptsOffFor(sites: readonly SitePolicy[] | undefined, host: string): boolean {
  return sitePolicyFor(sites, host)?.scripts === true;
}

const SUBRESOURCES: DnrResourceType[] = [
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'webtransport',
  'webbundle',
  'other',
];

/**
 * DNR rules for the per-site settings (Chromium Standard).
 *
 * `scope` says how a rule finds the page's site: `top` uses `topDomains`
 * (newer Chromium); `initiator` uses `initiatorDomains`, the frame that made
 * the request, which misses requests from other sites' frames on the page.
 *
 * Each listed site gets its own rules, minus its more specific listed
 * subdomains (they have their own rules), so the most specific policy wins.
 */
export function siteRules(sites: readonly SitePolicy[] | undefined, scope: 'top' | 'initiator'): DnrRule[] {
  const rules: DnrRule[] = [];
  const list = sites ?? [];
  let id = SITE_RULE_ID_BASE;
  const add = (rule: Omit<DnrRule, 'id' | 'priority'>): void => {
    rules.push({ id: id++, priority: SITE_POLICY_PRIORITY, ...rule });
  };
  for (const p of list) {
    const inner = list.filter((o) => o.host !== p.host && coversHost(p.host, o.host)).map((o) => o.host);
    const page =
      scope === 'top'
        ? { topDomains: [p.host], ...(inner.length > 0 ? { excludedTopDomains: inner } : {}) }
        : { initiatorDomains: [p.host], ...(inner.length > 0 ? { excludedInitiatorDomains: inner } : {}) };
    const own = { requestDomains: [p.host], ...(inner.length > 0 ? { excludedRequestDomains: inner } : {}) };
    if (p.deny) {
      add({
        action: { type: 'block' },
        condition: { ...own, resourceTypes: ['main_frame', ...SUBRESOURCES] },
      });
    }
    if (p.scripts) {
      add({ action: { type: 'block' }, condition: { ...page, resourceTypes: ['script'] } });
      add({
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'Content-Security-Policy', operation: 'append', value: SCRIPTS_OFF_CSP },
          ],
        },
        condition: { ...own, resourceTypes: ['main_frame', 'sub_frame'] },
      });
    }
    if (p.images) add({ action: { type: 'block' }, condition: { ...page, resourceTypes: ['image'] } });
    if (p.frames) add({ action: { type: 'block' }, condition: { ...page, resourceTypes: ['sub_frame'] } });
    if (p.thirdParty) {
      add({
        action: { type: 'block' },
        condition: { ...page, domainType: 'thirdParty', resourceTypes: SUBRESOURCES },
      });
    }
  }
  return rules;
}

/** The DNR rule for Allowlist-only (Chromium Standard), or null when it is off. */
export function allowlistOnlyRule(a: AllowlistOnly | undefined): DnrRule | null {
  if (!a?.enabled) return null;
  return {
    id: ALLOWLIST_ONLY_RULE_ID,
    priority: SITE_POLICY_PRIORITY,
    action: { type: 'block' },
    condition: {
      domainType: 'thirdParty',
      resourceTypes: SUBRESOURCES,
      ...(a.hosts.length > 0 ? { excludedRequestDomains: [...a.hosts] } : {}),
    },
  };
}

/** The site setting that a matched DNR rule id stands for (the logger). */
export function siteRuleInfo(
  sites: readonly SitePolicy[] | undefined,
  ruleId: number,
  scope: 'top' | 'initiator',
): SiteBlock | null {
  if (ruleId < SITE_RULE_ID_BASE || ruleId >= SITE_RULE_ID_END) return null;
  const rule = siteRules(sites, scope).find((r) => r.id === ruleId);
  if (!rule) return null;
  const site = (rule.condition.requestDomains ??
    rule.condition.topDomains ??
    rule.condition.initiatorDomains)?.[0];
  if (site === undefined) return null;
  const types = rule.condition.resourceTypes ?? [];
  const setting: SiteBlock['setting'] =
    rule.action.type === 'modifyHeaders'
      ? 'scripts'
      : rule.condition.requestDomains
        ? 'deny'
        : rule.condition.domainType === 'thirdParty'
          ? 'thirdParty'
          : types.includes('script')
            ? 'scripts'
            : types.includes('image')
              ? 'images'
              : 'frames';
  return { site, setting };
}
