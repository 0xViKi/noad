import type { PrivacySettingsV12 } from './config.ts';
import type { ToolLook } from './hiding.ts';

/** Browser privacy settings NoAd can show and change (`privacy` API). */
export const BROWSER_PRIVACY_IDS = [
  'webrtc',
  'thirdPartyCookies',
  'cookieBehavior',
  'hyperlinkAuditing',
  'networkPrediction',
  'topics',
  'protectedAudience',
  'adMeasurement',
  'trackingProtection',
  'resistFingerprinting',
  'httpsOnly',
] as const;
export type BrowserPrivacyId = (typeof BROWSER_PRIVACY_IDS)[number];
export type BrowserPrivacyValue = boolean | string;

/** Who controls a browser setting, as the browser reports it. */
export type LevelOfControl =
  | 'not_controllable'
  | 'controlled_by_other_extensions'
  | 'controllable_by_this_extension'
  | 'controlled_by_this_extension';

export interface BrowserPrivacySetting {
  id: BrowserPrivacyId;
  label: string;
  detail: string;
  value: BrowserPrivacyValue;
  /** The value NoAd recommends for privacy. */
  privateValue: BrowserPrivacyValue;
  /** Choices for a setting with named values; null for an on/off setting. */
  choices: { value: string; label: string }[] | null;
  levelOfControl: LevelOfControl;
}

/** Whether the page guards run. */
export interface GuardStatus {
  /** `active`: registered; `off`: no guard turned on; `needs-access`: no all-sites access; `error`. */
  state: 'active' | 'off' | 'needs-access' | 'error';
  error: string | null;
}

/** The dashboard Privacy section. */
export interface PrivacyView {
  guards: PrivacySettingsV12;
  guardStatus: GuardStatus;
  /** NoAd's URL-cleaning list is on. */
  urlCleaning: boolean;
  /** The optional `privacy` permission; `unsupported` when the browser has no such API. */
  permission: 'granted' | 'not-granted' | 'unsupported';
  /** The browser's own settings (empty without the permission). */
  browser: BrowserPrivacySetting[];
  /** The optional `browsingData` permission, for "Forget a site". */
  forgetPermission: 'granted' | 'not-granted';
  /** How many sites are on the password-warning list (sites where you used a password). */
  passwordSites: number;
}

/** What "Forget a site" deleted. */
export interface ForgetResult {
  /** The site (registrable domain). */
  domain: string;
  /** How many origins were cleared (Firefox: host names). */
  origins: number;
  /** The kinds of data deleted (cookies, localStorage…). */
  types: string[];
}

/** The password-field warning (S6) for the page the user is about to type a password on. */
export interface PasswordCheck {
  /**
   * - `lookalike`: the site imitates a known brand or a site where you used a password.
   * - `insecure`: the page is not encrypted (http).
   * - `new`: you have not used a password on this site before.
   */
  kind: 'lookalike' | 'insecure' | 'new';
  /** The site (registrable domain, Unicode). */
  site: string;
  /** What it seems to imitate (a brand name or a site), for `lookalike`. */
  imitates: string | null;
  insecure: boolean;
}

/** The password warning for a page's content script, with what its notice needs. */
export interface PasswordNoticeMessage extends Pick<PasswordCheck, 'kind' | 'site' | 'imitates'> {
  noad: 'password-notice';
  /** Proves the notice's buttons come from this notice (`password.notice`). */
  token: string;
  /** Card or Slim (Appearance → Popup → Pop-up notice). */
  style: string;
  look: ToolLook;
}

/** HTTPS upgrade (S4) state, for Dashboard → Privacy. */
export interface HttpsView {
  /** The upgrade rule is in place. */
  active: boolean;
  /** NoAd lacks all-sites access, so the browser does not apply the upgrade. */
  needsAllSites: boolean;
  /** Sites where https failed: NoAd loads them over http. */
  fallbacks: string[];
  error: string | null;
}
