/**
 * The filter-list catalogue: what NoAd bundles, where each list comes from,
 * its licence, and the protection mode that turns it on.
 *
 * Keep this file free of package imports (relative imports only): build
 * scripts execute it directly with Node.
 */
import { MODES, type ProtectionMode } from '../../shared-types/src/config.ts';
import type { BlockCategory } from '../../shared-types/src/stats.ts';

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

const UASSETS = 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters';
const EASYLIST = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages';

export const CATALOG: readonly CatalogEntry[] = [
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
    minMode: 'strong',
    url: `${UASSETS}/badware.txt`,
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
];

/**
 * Rules NoAd generates for Aggressive mode: block third-party scripts and
 * frames everywhere (uBO's "medium mode"). User exceptions and site pauses
 * still win.
 */
export const AGGRESSIVE_RULES = {
  id: 'noad-aggressive',
  title: 'NoAd – block third-party scripts and frames',
  text: '*$script,third-party\n*$subdocument,third-party\n',
} as const;

const RANK = new Map<ProtectionMode, number>(MODES.map((m, i) => [m, i]));

export function listsForMode(mode: ProtectionMode): CatalogEntry[] {
  const r = RANK.get(mode) ?? 0;
  return CATALOG.filter((e) => (RANK.get(e.minMode) ?? 0) <= r);
}

/** Ruleset ids (catalogue lists plus generated ones) enabled in a mode. */
export function rulesetIdsForMode(mode: ProtectionMode): string[] {
  const ids = listsForMode(mode).map((e) => e.id);
  if (mode === 'aggressive') ids.push(AGGRESSIVE_RULES.id);
  return ids;
}

/**
 * Redirect rules (`$redirect=`) live in a ruleset of their own per list,
 * enabled only with all-sites access: Chromium ignores a redirect it has no
 * host access for and does not fall back to a lower-priority block, so
 * without access the list's own ruleset blocks those requests instead.
 */
export const REDIRECT_RULESET_SUFFIX = '-redirects';

export const redirectRulesetId = (listId: string): string => `${listId}${REDIRECT_RULESET_SUFFIX}`;

/** The list a DNR ruleset belongs to. */
export function listOfRuleset(rulesetId: string): string {
  return rulesetId.endsWith(REDIRECT_RULESET_SUFFIX) &&
    isCatalogList(rulesetId.slice(0, -REDIRECT_RULESET_SUFFIX.length))
    ? rulesetId.slice(0, -REDIRECT_RULESET_SUFFIX.length)
    : rulesetId;
}

/** The user's choices on top of the mode: catalogue lists turned off, custom lists turned on. */
export interface ListSelection {
  disabled: readonly string[];
  /** Enabled custom list ids. */
  custom: readonly string[];
}

export const DEFAULT_SELECTION: ListSelection = { disabled: [], custom: [] };

/** Catalogue lists a mode uses, without those the user turned off. */
export function catalogIdsFor(mode: ProtectionMode, sel: ListSelection = DEFAULT_SELECTION): string[] {
  return listsForMode(mode)
    .map((e) => e.id)
    .filter((id) => !sel.disabled.includes(id));
}

/** Every list the full engine loads: catalogue lists, custom lists, then generated rules. */
export function engineListIds(mode: ProtectionMode, sel: ListSelection = DEFAULT_SELECTION): string[] {
  const ids = [...catalogIdsFor(mode, sel), ...sel.custom];
  if (mode === 'aggressive') ids.push(AGGRESSIVE_RULES.id);
  return ids;
}

/**
 * Lists allowed to use the scriptlets uBlock Origin reserves for trusted
 * sources: uBO's own lists, as in uBO.
 */
export function trustsScriptlets(id: string): boolean {
  return id.startsWith('ubo-') && isCatalogList(id);
}

export function isCatalogList(id: string): boolean {
  return CATALOG.some((e) => e.id === id);
}

const CATEGORY_BY_LIST = new Map(CATALOG.map((e) => [e.id, e.category]));

/** Which statistics bucket a block decided by a rule from `listId` counts in. */
export function blockCategory(listId: string): BlockCategory {
  const category = CATEGORY_BY_LIST.get(listId);
  if (category === 'ads') return 'ads';
  if (category === 'privacy') return 'trackers';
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
