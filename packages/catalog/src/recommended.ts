/**
 * Lists NoAd may suggest (opt-in local recommendations), not bundled: the user
 * subscribes to one by URL, like any custom list. Every address is on a host
 * the bundled lists already use, so no new permission is needed.
 *
 * Keep this file free of package imports (relative imports only).
 */
import type { ListCategory } from './index.ts';

export interface RecommendedList {
  /** Stable id for the suggestion (not a list id). */
  id: string;
  title: string;
  category: ListCategory;
  url: string;
  homepage: string;
  /** SPDX expression. */
  license: string;
  licenseUrl: string;
  /** Page languages (ISO 639-1, lower case) the list is for; empty for a list chosen by another signal. */
  languages: readonly string[];
}

const ADGUARD = 'https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters';
const ADGUARD_LICENSE = {
  homepage: 'https://github.com/AdguardTeam/AdguardFilters',
  license: 'GPL-3.0',
  licenseUrl: 'https://github.com/AdguardTeam/AdguardFilters/blob/master/LICENSE',
} as const;

/** Suggested for pages with a cookie-consent banner (the same list Strong mode turns on). */
export const COOKIE_LIST: RecommendedList = {
  id: 'cookies',
  title: 'uBlock filters – Cookie notices',
  category: 'annoyances',
  url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-cookies.txt',
  homepage: 'https://github.com/uBlockOrigin/uAssets',
  license: 'GPL-3.0',
  licenseUrl: 'https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE',
  languages: [],
};

/** Regional ad lists, by page language. */
export const REGIONAL_LISTS: readonly RecommendedList[] = [
  {
    id: 'adguard-german',
    title: 'AdGuard German filter',
    category: 'ads',
    url: `${ADGUARD}/filter_6_German/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['de'],
  },
  {
    id: 'liste-fr',
    title: 'Liste FR',
    category: 'ads',
    url: 'https://raw.githubusercontent.com/easylist/listefr/master/liste_fr.txt',
    homepage: 'https://github.com/easylist/listefr',
    license: 'CC-BY-SA-3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
    languages: ['fr'],
  },
  {
    id: 'adguard-spanish-portuguese',
    title: 'AdGuard Spanish/Portuguese filter',
    category: 'ads',
    url: `${ADGUARD}/filter_9_Spanish/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['es', 'pt'],
  },
  {
    id: 'adguard-dutch',
    title: 'AdGuard Dutch filter',
    category: 'ads',
    url: `${ADGUARD}/filter_8_Dutch/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['nl'],
  },
  {
    id: 'adguard-russian',
    title: 'AdGuard Russian filter',
    category: 'ads',
    url: `${ADGUARD}/filter_1_Russian/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['ru', 'uk', 'be'],
  },
  {
    id: 'adguard-turkish',
    title: 'AdGuard Turkish filter',
    category: 'ads',
    url: `${ADGUARD}/filter_13_Turkish/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['tr'],
  },
  {
    id: 'adguard-japanese',
    title: 'AdGuard Japanese filter',
    category: 'ads',
    url: `${ADGUARD}/filter_7_Japanese/filter.txt`,
    ...ADGUARD_LICENSE,
    languages: ['ja'],
  },
  {
    id: 'easylist-china',
    title: 'EasyList China',
    category: 'ads',
    url: 'https://raw.githubusercontent.com/easylist/easylistchina/master/easylistchina.txt',
    homepage: 'https://github.com/easylist/easylistchina',
    license: 'GPL-3.0 OR CC-BY-SA-3.0',
    licenseUrl: 'https://easylist.to/pages/licence.html',
    languages: ['zh'],
  },
];
