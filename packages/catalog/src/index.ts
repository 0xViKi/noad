/**
 * The filter-list catalogue: what NoAd bundles, where each list comes from,
 * its licence, and the protection mode that turns it on.
 *
 * Keep this file free of package imports (relative imports only): build
 * scripts execute it directly with Node.
 */
import {
  DEFAULT_OFF_LISTS,
  HAGEZI_PRO_LIST_ID,
  MODES,
  type ProtectionMode,
  SESSION_RECORDER_LIST_ID,
} from '../../shared-types/src/config.ts';
import type { BlockCategory } from '../../shared-types/src/stats.ts';
import { DOMAIN_KINDS, type DomainKind } from '../../shared-types/src/my-domains.ts';
import { SESSION_RECORDERS } from '../../shared-types/src/recorders.ts';
import {
  isNoAdList,
  NOAD_FILTERS_PAGE,
  NOAD_FILTERS_URL,
  NOAD_LISTS,
  NOAD_LIST_KINDS,
  NOAD_LIST_LICENSE,
  NOAD_REPO,
} from './noad-lists.ts';

export type ListCategory = 'ads' | 'privacy' | 'annoyances' | 'security' | 'hosts' | 'unbreak';

export interface CatalogEntry {
  /** Stable id; also the DNR ruleset id and the snapshot file name. */
  id: string;
  title: string;
  category: ListCategory;
  /** Lowest mode that enables the list; every stronger mode enables it too. */
  minMode: ProtectionMode;
  url: string;
  homepage: string;
  /** SPDX expression. */
  license: string;
  /** Where the licence is stated. */
  licenseUrl: string;
  /**
   * The licence line the list's own header carries (checked against every
   * snapshot by `licenses.test.ts` and `pnpm lists:update`), or null when the
   * list does not state one and the licence comes from its repository.
   */
  licenseHeader: string | null;
  /**
   * Optional lists are off until the user turns them on (their id is in
   * DEFAULT_OFF_LISTS, so `lists.disabled` holds it by default). The text says
   * what turning it on costs; the Lists section shows it.
   */
  optional?: string;
}

const UASSETS_LICENSE = {
  license: 'GPL-3.0',
  licenseUrl: 'https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE',
  licenseHeader: 'https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE',
} as const;
const EASYLIST_LICENSE = {
  license: 'GPL-3.0 OR CC-BY-SA-3.0',
  licenseUrl: 'https://easylist.to/pages/licence.html',
  licenseHeader: 'https://easylist.to/pages/licence.html',
} as const;

const MALWARE_FILTER = 'https://malware-filter.gitlab.io/malware-filter';

const UASSETS = 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters';
const EASYLIST = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages';

/**
 * NoAd's own lists (`filters/` in this repository): on in every mode, first
 * in the list, downloaded every 24 hours (see noad-lists.ts).
 */
const NOAD_OWN_LISTS: CatalogEntry[] = NOAD_LIST_KINDS.map((k) => ({
  id: NOAD_LISTS[k].id,
  title: NOAD_LISTS[k].title,
  category: NOAD_LISTS[k].category,
  minMode: 'light',
  url: `${NOAD_FILTERS_URL}/${NOAD_LISTS[k].file}`,
  homepage: NOAD_FILTERS_PAGE,
  license: NOAD_LIST_LICENSE,
  licenseUrl: `${NOAD_REPO}/blob/main/LICENSE`,
  licenseHeader: NOAD_LIST_LICENSE,
}));

export const CATALOG: readonly CatalogEntry[] = [
  ...NOAD_OWN_LISTS,
  {
    id: 'ubo-unbreak',
    title: 'uBlock filters – Unbreak',
    category: 'unbreak',
    minMode: 'light',
    url: `${UASSETS}/unbreak.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'ubo-quick-fixes',
    title: 'uBlock filters – Quick fixes',
    category: 'unbreak',
    minMode: 'light',
    url: `${UASSETS}/quick-fixes.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'easylist',
    title: 'EasyList',
    category: 'ads',
    minMode: 'light',
    url: `${EASYLIST}/easylist.txt`,
    homepage: 'https://easylist.to/',
    ...EASYLIST_LICENSE,
  },
  {
    id: 'ubo-filters',
    title: 'uBlock filters – Ads',
    category: 'ads',
    minMode: 'light',
    url: `${UASSETS}/filters.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'easyprivacy',
    title: 'EasyPrivacy',
    category: 'privacy',
    minMode: 'medium',
    url: `${EASYLIST}/easyprivacy.txt`,
    homepage: 'https://easylist.to/',
    ...EASYLIST_LICENSE,
  },
  {
    id: 'ubo-privacy',
    title: 'uBlock filters – Privacy',
    category: 'privacy',
    minMode: 'medium',
    url: `${UASSETS}/privacy.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'ubo-badware',
    title: 'uBlock filters – Badware risks',
    category: 'security',
    minMode: 'medium',
    url: `${UASSETS}/badware.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'urlhaus',
    title: 'Online Malicious URL Blocklist (URLhaus)',
    category: 'security',
    minMode: 'light',
    // The domain-level edition: the full edition lists ~200,000 single URLs, too many for Chromium's rule budget.
    url: `${MALWARE_FILTER}/urlhaus-filter-agh-online.txt`,
    homepage: 'https://gitlab.com/malware-filter/urlhaus-filter',
    license: 'CC0-1.0 AND MIT',
    licenseUrl: 'https://gitlab.com/malware-filter/urlhaus-filter#license',
    licenseHeader: 'https://gitlab.com/malware-filter/urlhaus-filter#license',
  },
  {
    id: 'phishing-filter',
    title: 'Phishing URL Blocklist (PhishTank, OpenPhish, IPThreat)',
    category: 'security',
    minMode: 'light',
    url: `${MALWARE_FILTER}/phishing-filter-agh.txt`,
    homepage: 'https://gitlab.com/malware-filter/phishing-filter',
    license: 'CC0-1.0 AND MIT',
    licenseUrl: 'https://gitlab.com/malware-filter/phishing-filter#license',
    licenseHeader: 'https://gitlab.com/malware-filter/phishing-filter#license',
  },
  {
    id: 'hagezi-fake',
    title: "HaGeZi's Fake (scams, fake shops, traps)",
    category: 'security',
    minMode: 'medium',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt',
    homepage: 'https://github.com/hagezi/dns-blocklists',
    license: 'GPL-3.0',
    licenseUrl: 'https://github.com/hagezi/dns-blocklists/blob/main/LICENSE',
    licenseHeader: 'https://github.com/hagezi/dns-blocklists/blob/main/LICENSE',
  },
  {
    id: 'scam-blocklist',
    title: 'Scam Blocklist by DurableNapkin',
    category: 'security',
    minMode: 'medium',
    url: 'https://raw.githubusercontent.com/durablenapkin/scamblocklist/master/adguard.txt',
    homepage: 'https://github.com/durablenapkin/scamblocklist',
    license: 'MIT',
    licenseUrl: 'https://github.com/durablenapkin/scamblocklist/blob/master/LICENSE',
    licenseHeader: 'MIT (https://mit-license.org/)',
  },
  {
    id: 'nocoin',
    title: 'NoCoin (cryptomining scripts)',
    category: 'security',
    minMode: 'medium',
    url: 'https://raw.githubusercontent.com/hoshsadiq/adblock-nocoin-list/master/nocoin.txt',
    homepage: 'https://github.com/hoshsadiq/adblock-nocoin-list',
    license: 'MIT',
    licenseUrl: 'https://github.com/hoshsadiq/adblock-nocoin-list/blob/master/LICENSE',
    licenseHeader: 'https://mit-license.org/',
  },
  {
    id: 'adguard-url-tracking',
    title: 'AdGuard URL Tracking (tracking parameters)',
    category: 'privacy',
    minMode: 'strong',
    // The uBlock Origin edition AdGuard builds (uBO uses it too).
    url: 'https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/17.txt',
    homepage: 'https://github.com/AdguardTeam/AdguardFilters',
    license: 'GPL-3.0',
    licenseUrl: 'https://github.com/AdguardTeam/AdguardFilters/blob/master/LICENSE',
    licenseHeader: 'https://github.com/AdguardTeam/AdguardFilters/blob/master/LICENSE',
  },
  {
    id: 'ubo-lan',
    title: 'uBlock filters – Block outsider intrusion into LAN',
    category: 'security',
    minMode: 'strong',
    url: `${UASSETS}/lan-block.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'ubo-cookies',
    title: 'uBlock filters – Cookie notices',
    category: 'annoyances',
    minMode: 'strong',
    url: `${UASSETS}/annoyances-cookies.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'ubo-annoyances',
    title: 'uBlock filters – Other annoyances',
    category: 'annoyances',
    minMode: 'strong',
    url: `${UASSETS}/annoyances-others.txt`,
    homepage: 'https://github.com/uBlockOrigin/uAssets',
    ...UASSETS_LICENSE,
  },
  {
    id: 'fanboy-annoyance',
    title: "Fanboy's Annoyance List",
    category: 'annoyances',
    minMode: 'strong',
    url: `${EASYLIST}/fanboy-annoyance.txt`,
    homepage: 'https://easylist.to/',
    ...EASYLIST_LICENSE,
  },
  {
    id: 'stevenblack-hosts',
    title: 'StevenBlack unified hosts',
    category: 'hosts',
    minMode: 'aggressive',
    url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
    homepage: 'https://github.com/StevenBlack/hosts',
    license: 'MIT',
    licenseUrl: 'https://github.com/StevenBlack/hosts/blob/master/license.txt',
    licenseHeader: null,
  },
  {
    id: HAGEZI_PRO_LIST_ID,
    title: "HaGeZi's Multi PRO (ads, trackers, telemetry, scams)",
    category: 'hosts',
    // Every mode once turned on.
    minMode: 'light',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt',
    homepage: 'https://github.com/hagezi/dns-blocklists',
    license: 'GPL-3.0',
    licenseUrl: 'https://github.com/hagezi/dns-blocklists/blob/main/LICENSE',
    licenseHeader: 'https://github.com/hagezi/dns-blocklists/blob/main/LICENSE',
    optional:
      'About 240,000 domains (about 130,000 that the other lists miss). It adds about 1 second to each filter rebuild and 16 MB of filter data; blocking stays as fast.',
  },
];

/** A list NoAd writes itself, built in (never downloaded). */
export interface GeneratedList {
  id: string;
  title: string;
  category: ListCategory;
  /** Lowest mode that enables the list. */
  minMode: ProtectionMode;
  text: string;
}

/**
 * Rules NoAd generates for Aggressive mode: block third-party scripts and
 * frames everywhere (uBO's "medium mode"). User exceptions and site pauses
 * still win.
 */
export const AGGRESSIVE_RULES: GeneratedList = {
  id: 'noad-aggressive',
  title: 'NoAd – block third-party scripts and frames',
  category: 'ads',
  minMode: 'aggressive',
  text: '*$script,third-party\n*$subdocument,third-party\n',
};

export { TRACKING_PARAMS } from './tracking-params.ts';
import { TRACKING_PARAMS } from './tracking-params.ts';

/** URL cleaning: removes TRACKING_PARAMS from page and frame addresses (`$removeparam`). */
/** Link wrappers that record your click before sending you on (`$urlskip`, as in uBO Privacy). */
const TRACKING_REDIRECTS = [
  '||www.google.com/url?q=$urlskip=?q',
  '||www.google.com/url?*q=$urlskip=?q',
  '||l.facebook.com/l.php?u=$doc,urlskip=?u',
  '||lm.facebook.com/l.php?u=$doc,urlskip=?u',
  '||l.instagram.com/?u=$doc,urlskip=?u',
  '||youtube.com/redirect?*^q=http$urlskip=?q +https',
  '||safelinks.protection.outlook.com/?url=$urlskip=?url',
];

export const URL_CLEANING_RULES: GeneratedList = {
  id: 'noad-url-cleaning',
  title: 'NoAd – remove tracking parameters from links',
  category: 'privacy',
  minMode: 'light',
  text:
    TRACKING_PARAMS.map((p) => `$removeparam=${p}\n`).join('') +
    `! Tracking redirects: go straight to the link (from uBO Privacy, so Light mode has them too)\n${TRACKING_REDIRECTS.join('\n')}\n`,
};

/**
 * Session recorders (P8): off unless the user picks "Block" in Dashboard →
 * Privacy (the list's id is in `lists.disabled` by default). Third-party
 * requests only, so the vendors' own sites work.
 */
export const SESSION_RECORDER_RULES: GeneratedList = {
  id: SESSION_RECORDER_LIST_ID,
  title: 'NoAd – session recorders',
  category: 'privacy',
  minMode: 'light',
  text: SESSION_RECORDERS.map(
    (r) => `! ${r.name}\n${r.domains.map((d) => `||${d}^$third-party,~document\n`).join('')}`,
  ).join(''),
};

/** Built-in lists, in load order. */
export const GENERATED_LISTS: readonly GeneratedList[] = [
  URL_CLEANING_RULES,
  SESSION_RECORDER_RULES,
  AGGRESSIVE_RULES,
];

export function generatedList(id: string): GeneratedList | undefined {
  return GENERATED_LISTS.find((g) => g.id === id);
}

const RANK = new Map<ProtectionMode, number>(MODES.map((m, i) => [m, i]));
const inMode = (minMode: ProtectionMode, mode: ProtectionMode): boolean =>
  (RANK.get(minMode) ?? 0) <= (RANK.get(mode) ?? 0);

export function listsForMode(mode: ProtectionMode): CatalogEntry[] {
  return CATALOG.filter((e) => inMode(e.minMode, mode));
}

/** Generated lists a mode uses. */
export function generatedForMode(mode: ProtectionMode): GeneratedList[] {
  return GENERATED_LISTS.filter((g) => inMode(g.minMode, mode));
}

/** Ruleset ids (catalogue lists plus generated ones) enabled in a mode. */
export function rulesetIdsForMode(mode: ProtectionMode): string[] {
  return [...listsForMode(mode).map((e) => e.id), ...generatedForMode(mode).map((g) => g.id)];
}

/**
 * Redirect rules (`$redirect=`) live in a ruleset of their own per list,
 * enabled only with all-sites access: Chromium ignores a redirect it has no
 * host access for and does not fall back to a lower-priority block, so
 * without access the list's own ruleset blocks those requests instead.
 */
export const REDIRECT_RULESET_SUFFIX = '-redirects';

export const redirectRulesetId = (listId: string): string => `${listId}${REDIRECT_RULESET_SUFFIX}`;

/**
 * Lists that get a redirect ruleset: every catalogue and built-in list except
 * NoAd's own lists (they hold only domain blocks; the lint refuses redirects).
 * Chromium enables at most 50 static rulesets at once.
 */
export function hasRedirectRuleset(listId: string): boolean {
  return (isCatalogList(listId) || generatedList(listId) !== undefined) && !isNoAdList(listId);
}

/** The list a DNR ruleset belongs to. */
export function listOfRuleset(rulesetId: string): string {
  const base = rulesetId.slice(0, -REDIRECT_RULESET_SUFFIX.length);
  return rulesetId.endsWith(REDIRECT_RULESET_SUFFIX) &&
    (isCatalogList(base) || generatedList(base) !== undefined)
    ? base
    : rulesetId;
}

/** The user's choices on top of the mode: catalogue lists turned off, custom lists turned on. */
export interface ListSelection {
  disabled: readonly string[];
  /** Enabled custom list ids. */
  custom: readonly string[];
}

/** As a new install: only the opt-in lists (session recorders, optional catalogue lists) are off. */
export const DEFAULT_SELECTION: ListSelection = { disabled: DEFAULT_OFF_LISTS, custom: [] };

/** Catalogue lists a mode uses, without those the user turned off. */
export function catalogIdsFor(mode: ProtectionMode, sel: ListSelection = DEFAULT_SELECTION): string[] {
  return listsForMode(mode)
    .map((e) => e.id)
    .filter((id) => !sel.disabled.includes(id));
}

/** Every list the full engine loads: catalogue lists, custom lists, then generated rules. */
export function engineListIds(mode: ProtectionMode, sel: ListSelection = DEFAULT_SELECTION): string[] {
  const generated = generatedForMode(mode)
    .map((g) => g.id)
    .filter((id) => !sel.disabled.includes(id));
  return [...catalogIdsFor(mode, sel), ...sel.custom, ...generated];
}

/**
 * Lists allowed to use the scriptlets uBlock Origin reserves for trusted
 * sources: uBO's own lists, as in uBO.
 */
export function trustsScriptlets(id: string): boolean {
  return id.startsWith('ubo-') && isCatalogList(id);
}

/** Lists whose `$urlskip` rules count: uBO's own and NoAd's built-in lists (uBO trusts only its own). */
export function trustsUrlSkip(id: string): boolean {
  return trustsScriptlets(id) || generatedList(id) !== undefined;
}

const BY_ID = new Map(CATALOG.map((e) => [e.id, e]));

/** The catalogue entry with this id. */
export function catalogEntry(id: string): CatalogEntry | undefined {
  return BY_ID.get(id);
}

export function isCatalogList(id: string): boolean {
  return BY_ID.has(id);
}

const CATEGORY_BY_LIST = new Map<string, ListCategory>([
  ...CATALOG.map((e) => [e.id, e.category] as const),
  ...GENERATED_LISTS.map((g) => [g.id, g.category] as const),
]);

/** The category of a catalogue or generated list (undefined for custom lists). */
export function listCategory(listId: string): ListCategory | undefined {
  return CATEGORY_BY_LIST.get(listId);
}

/**
 * The user's blocked domains: one NoAd-managed custom list per kind, so a
 * block counts in the kind's statistics category and the logger names it.
 */
export const MY_DOMAIN_LISTS: Readonly<
  Record<DomainKind, { id: string; title: string; category: ListCategory }>
> = {
  ads: { id: 'custom-mydomainads', title: 'My blocked domains – ads', category: 'ads' },
  privacy: { id: 'custom-mydomainprv', title: 'My blocked domains – privacy', category: 'privacy' },
  malware: { id: 'custom-mydomainmal', title: 'My blocked domains – malware', category: 'security' },
};

/** The kind of a "My blocked domains" list id, or undefined for any other list. */
export function myDomainKind(listId: string): DomainKind | undefined {
  return DOMAIN_KINDS.find((k) => MY_DOMAIN_LISTS[k].id === listId);
}

/**
 * The rules for a blocked domain (and its subdomains). Ads and privacy: every
 * request from any site, and pop-ups to it. Malware: opening it too, which
 * shows NoAd's blocked page.
 */
export function myDomainRules(domain: string, kind: DomainKind): string[] {
  return kind === 'malware' ? [`||${domain}^$all`] : [`||${domain}^$~document`, `||${domain}^$popup`];
}

/** Which statistics bucket a block decided by a rule from `listId` counts in. */
export function blockCategory(listId: string): BlockCategory {
  const kind = myDomainKind(listId);
  const category = kind === undefined ? CATEGORY_BY_LIST.get(listId) : MY_DOMAIN_LISTS[kind].category;
  if (category === 'ads') return 'ads';
  if (category === 'privacy') return 'trackers';
  if (category === 'security') return 'threats';
  return 'other';
}

/** The licence a list's header states (`! License:` / `! Licence:`), from its first 50 lines. */
export function licenseHeaderOf(text: string): string | null {
  for (const line of text.split(/\r?\n/, 50)) {
    const m = /^[!#]\s*Licen[cs]e:\s*(\S.*?)\s*$/i.exec(line);
    if (m) return m[1] ?? null;
  }
  return null;
}

/** Null when the header agrees with the catalogue, else what is wrong. */
export function checkListLicense(entry: CatalogEntry, text: string): string | null {
  const found = licenseHeaderOf(text);
  if (found === entry.licenseHeader) return null;
  return entry.licenseHeader === null
    ? `${entry.id}: the list now states a licence (${found}); review it and update the catalogue.`
    : `${entry.id}: expected licence "${entry.licenseHeader}", found ${found === null ? 'none' : `"${found}"`}.`;
}

export * from './noad-lists.ts';
export { COOKIE_LIST, REGIONAL_LISTS, type RecommendedList } from './recommended.ts';
