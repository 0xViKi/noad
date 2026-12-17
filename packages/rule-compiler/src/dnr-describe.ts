/** A DNR rule (as in a ruleset file or `getDynamicRules`), in words. */
export function describeDnrRule(rule: {
  action?: { type?: string; redirect?: object };
  condition?: object;
}): string {
  const c = (rule.condition ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof c['urlFilter'] === 'string') parts.push(c['urlFilter']);
  else if (typeof c['regexFilter'] === 'string') parts.push(`/${c['regexFilter']}/`);
  const list = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]).map(String) : null);
  const fmt = (xs: string[]) =>
    xs.length > 5 ? `${xs.slice(0, 5).join(', ')} +${xs.length - 5}` : xs.join(', ');
  const req = list('requestDomains');
  if (req) parts.push(`to ${fmt(req)}`);
  const init = list('initiatorDomains');
  if (init) parts.push(`on ${fmt(init)}`);
  const exInit = list('excludedInitiatorDomains');
  if (exInit) parts.push(`not on ${fmt(exInit)}`);
  const types = list('resourceTypes');
  if (types) parts.push(fmt(types));
  if (c['domainType'] === 'thirdParty') parts.push('third-party');
  if (c['domainType'] === 'firstParty') parts.push('first-party');
  const type = rule.action?.type ?? 'block';
  const redirect = rule.action?.redirect as { extensionPath?: string; transform?: unknown } | undefined;
  const path = redirect?.extensionPath;
  if (redirect?.transform !== undefined) return `remove parameters: ${parts.join(' · ') || 'all requests'}`;
  return `${type}${path ? ` → ${path.slice(path.lastIndexOf('/') + 1)}` : ''}: ${parts.join(' · ') || 'all requests'}`;
}
