/** Build target. One extension package is produced per target. */
/**
 * `chromium`: Chromium Standard (declarativeNetRequest, loads unpacked).
 * `chromium-full`: Chromium Full engine (blocking webRequest; needs policy install, ADR-0012).
 * `firefox`: Firefox (blocking webRequest).
 */
export type BuildTarget = 'chromium' | 'chromium-full' | 'firefox';

/**
 * How well a capability works in the running browser.
 *
 * - `full`: the API is present and NoAd can rely on it.
 * - `partial`: present, with documented limits (see `detail`).
 * - `needs-permission`: present, but needs an optional permission the user hasn't granted.
 * - `not-requested`: this build doesn't declare the permission yet (feature not implemented yet).
 * - `unsupported`: the browser does not offer it.
 * - `unknown`: couldn't be determined at runtime.
 */
export type SupportLevel =
  'full' | 'partial' | 'needs-permission' | 'not-requested' | 'unsupported' | 'unknown';

export type CapabilityId =
  | 'dnr'
  | 'dnr.ruleMatchedDebug'
  | 'webRequest.blocking'
  | 'webRequest.filterResponseData'
  | 'webRequest.securityInfo'
  | 'dns.resolve'
  | 'cosmetic'
  | 'scripting.mainWorld'
  | 'userScripts'
  | 'logger'
  | 'contentSettings'
  | 'privacy'
  | 'downloads'
  | 'notifications'
  | 'hostAccess';

export interface CapabilityEntry {
  id: CapabilityId;
  label: string;
  level: SupportLevel;
  /** Human-readable explanation of the level, including the browser limitation if any. */
  detail: string;
}

export interface DnrLimits {
  maxStaticRulesets: number | null;
  maxEnabledStaticRulesets: number | null;
  guaranteedMinimumStaticRules: number | null;
  maxDynamicRules: number | null;
  maxUnsafeDynamicRules: number | null;
  maxSessionRules: number | null;
  maxRegexRules: number | null;
}

export interface HostAccessState {
  /** True only if `<all_urls>` (or equivalent) is currently granted. */
  allSites: boolean;
  /** Origins granted individually, as reported by `permissions.getAll()`. */
  origins: string[];
}

export interface BrowserInfo {
  /** Best-effort name; derived from `runtime.getBrowserInfo` (Firefox) or user-agent brands (Chromium). */
  name: string;
  /** Major version, or null if unknown. */
  majorVersion: number | null;
  /**
   * Major version of the browser engine (Chromium or Gecko): what API
   * availability depends on. Differs from `majorVersion` in browsers with
   * their own numbering (Vivaldi 7 runs Chromium 13x, Opera 11x Chromium 13x).
   */
  engineVersion: number | null;
}

export interface CapabilityReport {
  generatedAt: number;
  target: BuildTarget;
  extensionVersion: string;
  browser: BrowserInfo;
  /** Null when the DNR API isn't available. Values are read from the browser, not hard-coded. */
  dnrLimits: DnrLimits | null;
  hostAccess: HostAccessState;
  entries: CapabilityEntry[];
}
