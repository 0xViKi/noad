/**
 * Extension audit (S3). Judges the other extensions installed in this browser
 * from what `management.getAll()` reports: what they may do (permissions and
 * site access), how they were installed and whether they update from a store.
 * It does not read their code, so it flags power and origin, not malice.
 */
import type { Confidence } from '@noad/shared-types';

/** The part of `management.ExtensionInfo` the audit uses. */
export interface ExtensionFacts {
  id: string;
  name: string;
  type?: string;
  enabled: boolean;
  installType?: string;
  permissions?: string[];
  hostPermissions?: string[];
  updateUrl?: string;
  mayDisable?: boolean;
}

export interface ExtensionRisk {
  code: string;
  confidence: Confidence;
  message: string;
}

export interface ExtensionAudit {
  id: string;
  name: string;
  enabled: boolean;
  installType: string;
  /** Highest confidence among the risks, or null when there are none. */
  level: Confidence | null;
  risks: ExtensionRisk[];
}

/** Permissions that give an extension broad power, with what they allow. */
const POWERFUL: Record<string, [Confidence, string]> = {
  debugger: ['high', 'can control pages through the debugger (read and change everything)'],
  nativeMessaging: ['medium', 'can talk to programs installed on your computer'],
  proxy: ['medium', 'can send all your traffic through a server of its choice'],
  webRequestBlocking: ['medium', 'can block and change network requests'],
  cookies: ['medium', 'can read and change your cookies, including sign-ins'],
  history: ['low', 'can read your browsing history'],
  management: ['low', 'can turn other extensions on and off'],
  clipboardRead: ['low', 'can read your clipboard'],
  downloads: ['low', 'can start and open downloads'],
  privacy: ['low', 'can change the browser’s privacy settings'],
  declarativeNetRequestWithHostAccess: ['low', 'can redirect requests on the sites it can access'],
  scripting: ['low', 'can run scripts in the sites it can access'],
};

const STORE_UPDATE =
  /^https:\/\/(?:clients2\.google\.com\/service\/update2\/crx|edge\.microsoft\.com\/extensionwebstorebase\/|addons\.mozilla\.org\/|versioncheck\.addons\.mozilla\.org\/)/;
const ALL_SITES = /^(?:<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*|\*:\/\/\*\/|file:\/\/\/\*)$/;

const RANK: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };

export function auditExtension(e: ExtensionFacts): ExtensionAudit {
  const risks: ExtensionRisk[] = [];
  const perms = new Set(e.permissions ?? []);
  const hosts = e.hostPermissions ?? [];
  const allSites = hosts.some((h) => ALL_SITES.test(h));
  if (allSites) {
    risks.push({
      code: 'all-sites',
      // With scripts or request changes, all-sites access is the power to read every page.
      confidence:
        perms.has('scripting') || perms.has('webRequestBlocking') || perms.has('debugger') ? 'medium' : 'low',
      message: 'Can read and change all sites you visit.',
    });
  } else if (hosts.length > 0) {
    risks.push({
      code: 'some-sites',
      confidence: 'low',
      message: `Has access to ${hosts.length} site pattern(s).`,
    });
  }
  for (const [p, [confidence, what]] of Object.entries(POWERFUL)) {
    if (perms.has(p)) risks.push({ code: `perm-${p}`, confidence, message: `Permission "${p}": ${what}.` });
  }
  const installType = e.installType ?? 'unknown';
  if (installType === 'development') {
    risks.push({
      code: 'unpacked',
      confidence: 'low',
      message: 'Loaded unpacked (developer mode): no store review, no automatic updates.',
    });
  } else if (installType === 'sideload') {
    risks.push({
      code: 'sideload',
      confidence: 'medium',
      message: 'Installed by another program, not by you from a store.',
    });
  } else if (installType === 'admin') {
    risks.push({
      code: 'admin',
      confidence: 'low',
      message: 'Installed by policy (your administrator); you cannot remove it.',
    });
  } else if (e.updateUrl !== undefined && e.updateUrl !== '' && !STORE_UPDATE.test(e.updateUrl)) {
    risks.push({
      code: 'off-store',
      confidence: 'medium',
      message: 'Updates from a server that is not a browser store.',
    });
  }
  risks.sort((a, b) => RANK[b.confidence] - RANK[a.confidence]);
  return {
    id: e.id,
    name: e.name,
    enabled: e.enabled,
    installType,
    level: risks[0]?.confidence ?? null,
    risks,
  };
}

/** Audits extensions (not themes or apps, not NoAd itself), riskiest first. */
export function auditExtensions(all: readonly ExtensionFacts[], selfId: string): ExtensionAudit[] {
  const score = (a: ExtensionAudit) =>
    a.risks.reduce((s, r) => s + RANK[r.confidence] ** 2, 0) + (a.enabled ? 100 : 0);
  return all
    .filter((e) => e.id !== selfId && (e.type === undefined || e.type === 'extension'))
    .map(auditExtension)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}
