/** Opt-in local list recommendations (Dashboard → Lists and Settings). */

/** Pages with a cookie-consent banner before NoAd suggests the cookie-notice list. */
export const RECOMMEND_CONSENT_MIN = 5;
/** Pages in one language, and that language's share of all pages, before NoAd suggests its list. */
export const RECOMMEND_LANGUAGE_MIN = 10;
export const RECOMMEND_LANGUAGE_SHARE = 0.2;
/** Languages counted, at most (the rest are dropped). */
export const RECOMMEND_MAX_LANGUAGES = 40;

export interface RecommendationItem {
  /** The suggestion's id (not a list id). */
  id: string;
  title: string;
  category: string;
  url: string;
  homepage: string;
  license: string;
  /** Why NoAd suggests it, in plain words. */
  reason: string;
}

export interface RecommendationsView {
  enabled: boolean;
  /** Pages counted (top frames of http and https pages) since the counts started. */
  pages: number;
  /** Of those, pages with a cookie-consent banner. */
  consentPages: number;
  /** Page languages counted, most first. */
  languages: { lang: string; pages: number }[];
  items: RecommendationItem[];
  /** Page languages that are common in the counts but have no list NoAd knows. */
  noListFor: string[];
}
