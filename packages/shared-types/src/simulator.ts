/** The rule simulator (Dashboard → Rules, `noad test-url`): what each NoAd build does with one request. */
import * as v from 'valibot';
import { RESOURCE_TYPES, type ResourceType } from './ir.ts';

/** The three enforcement paths. */
export type SimTarget = 'firefox' | 'chromium-full' | 'chromium-standard';
export const SIM_TARGETS: readonly SimTarget[] = ['firefox', 'chromium-full', 'chromium-standard'];

/** Draft rules tested without saving: at most this many characters. */
export const MAX_DRAFT_CHARS = 64 * 1024;

export const SimRequestSchema = v.strictObject({
  url: v.pipe(v.string(), v.maxLength(8192), v.regex(/^(https?|wss?):\/\//i)),
  type: v.picklist(RESOURCE_TYPES),
  /** The page (or frame) that made the request; empty for a top-level navigation. */
  initiator: v.optional(v.pipe(v.string(), v.maxLength(8192), v.regex(/^https?:\/\//i))),
  method: v.optional(v.pipe(v.string(), v.maxLength(16), v.regex(/^[A-Za-z]+$/))),
});
export type SimRequest = {
  url: string;
  type: ResourceType;
  initiator?: string | undefined;
  method?: string | undefined;
};

/** A filter rule as the simulator reports it. */
export interface SimRule {
  raw: string;
  listId: string;
  /** 1-based line in the list (0 when unknown). */
  line: number;
  /** Precedence tier (`docs/ARCHITECTURE.md` §5). */
  tier: string;
}

/** The engine's verdict (Firefox and Chromium Full). */
export interface EngineVerdict {
  action: 'none' | 'allow' | 'block' | 'redirect';
  rule: SimRule | null;
  /** Redirect resource, for `redirect`. */
  redirect: string | null;
  /** Other matching rules, best tier first (the explanation trace). */
  overridden: SimRule[];
  /** Query parameters `$removeparam` would strip (`*` = all). */
  removeParams: string[];
  /** CSP directives `$csp` would add (documents and frames only). */
  csp: string[];
}

/** Chromium Standard's verdict: its declarative rules. */
export interface DnrVerdict {
  action: 'none' | 'allow' | 'allowAllRequests' | 'block' | 'redirect' | 'modifyHeaders';
  /** The deciding rule: its ruleset (list), id, priority and a readable form. */
  rule: { rulesetId: string; id: number; priority: number; text: string } | null;
  /** `browser`: Chromium answered (`testMatchOutcome`); `model`: NoAd's DNR model (CLI, draft rules). */
  source: 'browser' | 'model';
}

/** Why a build differs, or what limits it (per rule). */
export interface SimNote {
  target: SimTarget;
  code: string;
  text: string;
  rule: string | null;
}

export interface SimulationResult {
  request: SimRequest;
  /** Firefox (and Chromium Full: the same engine, Chromium's list variants). */
  engine: Partial<Record<'firefox' | 'chromium-full', EngineVerdict>>;
  chromium: DnrVerdict | null;
  notes: SimNote[];
  /** Draft rules tested without saving: how many parsed, and the problems found. */
  draft: { rules: number; problems: { line: number; code: string; message: string }[] } | null;
  /** Things that apply before any list (pause, site settings), in the extension only. */
  before: { kind: 'paused' | 'site-setting' | 'disabled' | 'temporary'; text: string } | null;
}
