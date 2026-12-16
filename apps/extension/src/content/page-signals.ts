/**
 * Two cheap facts about the top page, for opt-in list recommendations (the
 * background ignores them unless the user turned recommendations on):
 * whether a common cookie-consent banner is on the page, and the page language.
 */

/** Containers of widely used consent-management platforms. */
export const CONSENT_SELECTORS = [
  '#onetrust-banner-sdk',
  '#onetrust-consent-sdk',
  '#CybotCookiebotDialog',
  '.fc-consent-root',
  '#didomi-host',
  '#qc-cmp2-container',
  '#usercentrics-root',
  '#truste-consent-track',
  '.cc-window',
  '#cookie-law-info-bar',
  '#cmplz-cookiebanner-container',
  '#sp_message_container',
  '.osano-cm-window',
  '#iubenda-cs-banner',
  '#axeptio_overlay',
  '#tarteaucitronRoot',
] as const;

const CONSENT_QUERY = CONSENT_SELECTORS.join(',');

export function hasConsentBanner(doc: Document): boolean {
  return doc.querySelector(CONSENT_QUERY) !== null;
}

/** The page's primary language subtag ("de" for "de-AT"), or undefined. */
export function pageLanguage(doc: Document): string | undefined {
  const raw = doc.documentElement.getAttribute('lang') ?? doc.documentElement.getAttribute('xml:lang') ?? '';
  const primary = raw.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return /^[a-z]{2,3}$/.test(primary) ? primary : undefined;
}
