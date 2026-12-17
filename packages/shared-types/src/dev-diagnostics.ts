/** Dashboard → Diagnostics, developer part (P9.4). */
import type { RuleBudget } from './lists.ts';
import type { EngineBuild } from './perf.ts';
import type { BackendStatus } from './protection.ts';

export interface DebugEntry {
  at: number;
  level: 'error' | 'warning';
  /** Where it happened: `rpc:<method>`, `sync`, `session-rules`, … */
  source: string;
  message: string;
}

export interface DevDiagnostics {
  backend: BackendStatus;
  /** Last engine build (webRequest backends). */
  build: EngineBuild | null;
  budget: RuleBudget | null;
  /** What Chromium holds now (DNR backends). */
  dnr: { enabledRulesets: string[]; dynamicRules: number; sessionRules: number } | null;
  temporaryRules: number;
  config: { schemaVersion: number; bytes: number };
  log: DebugEntry[];
}
