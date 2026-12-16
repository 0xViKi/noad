import type { ProtectionSettings } from './config.ts';

/** What the enforcement backend is doing right now. */
export interface BackendStatus {
  kind: 'dnr' | 'webrequest';
  /** False while the engine is loading (webRequest) or after a failure. */
  ready: boolean;
  /** Ruleset / list ids currently enforced. Empty when protection is off. */
  active: string[];
  /** Network rules enforced (webRequest), or null when the browser does not say (DNR). */
  rules: number | null;
  error: string | null;
}

export interface ProtectionState {
  settings: ProtectionSettings;
  backend: BackendStatus;
  /**
   * How site settings find a page's site: `engine` (exact: Firefox, Chromium
   * Full), `top` (DNR top-level site) or `initiator` (DNR, older Chromium: the
   * frame that made the request, so other sites' frames on the page are missed).
   */
  siteScope: 'engine' | 'top' | 'initiator';
}
