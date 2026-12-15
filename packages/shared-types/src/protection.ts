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
}
