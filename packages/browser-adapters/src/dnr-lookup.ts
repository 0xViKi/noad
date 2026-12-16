/**
 * What DNR rules say about a whole domain (Chromium Standard: the DNS view
 * and the blocked page's reason when no match was reported). Only rules on the
 * whole domain are considered: `requestDomains` or a `||domain^` filter with no
 * path, no initiator condition. Rules on paths or patterns are not checked.
 */
import type { DnrRule } from '@noad/rule-compiler';
import { coversHost } from '@noad/shared-types';

export type DomainUse = 'page' | 'thirdParty';

const DOMAIN_FILTER = /^\|\|([a-z0-9.-]+)\^?$/;

function typeApplies(rule: DnrRule, use: DomainUse): boolean {
  const c = rule.condition;
  const want = use === 'page' ? 'main_frame' : 'script';
  if (c.resourceTypes) return c.resourceTypes.includes(want);
  // Without resourceTypes, DNR matches every type except main_frame.
  return use !== 'page';
}

function domainApplies(rule: DnrRule, host: string): boolean {
  const c = rule.condition;
  if (c.regexFilter !== undefined) return false;
  let named = false;
  if (c.urlFilter !== undefined) {
    const m = DOMAIN_FILTER.exec(c.urlFilter);
    if (!m || !coversHost(m[1]!, host)) return false;
    named = true;
  }
  if (c.requestDomains) {
    if (!c.requestDomains.some((d) => coversHost(d, host))) return false;
    named = true;
  }
  if (!named) return false;
  return !(c.excludedRequestDomains ?? []).some((d) => coversHost(d, host));
}

/**
 * The deciding rule for the domain loaded as a page, or as a third-party
 * script on another site: highest priority first; at equal priority an allow
 * beats a block (DNR's order).
 */
export function domainRuleFor(rules: Iterable<DnrRule>, host: string, use: DomainUse): DnrRule | null {
  let best: DnrRule | null = null;
  const rank = (r: DnrRule) => (r.action.type === 'block' ? 0 : r.action.type === 'redirect' ? -1 : 1);
  for (const r of rules) {
    const t = r.action.type;
    if (t !== 'block' && t !== 'allow' && t !== 'allowAllRequests' && t !== 'redirect') continue;
    if (t === 'redirect' && !('extensionPath' in r.action.redirect)) continue;
    const c = r.condition;
    if (c.initiatorDomains || c.topDomains || c.tabIds) continue;
    if (use === 'page' && c.domainType === 'thirdParty') continue;
    if (use === 'thirdParty' && c.domainType === 'firstParty') continue;
    if (!typeApplies(r, use) || !domainApplies(r, host)) continue;
    if (
      best === null ||
      r.priority > best.priority ||
      (r.priority === best.priority && rank(r) > rank(best))
    ) {
      best = r;
    }
  }
  return best;
}
