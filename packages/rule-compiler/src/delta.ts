/**
 * Runtime list updates on Chromium Standard (ARCHITECTURE §5.5). Static
 * rulesets are fixed at build time, so an updated list is enforced as a delta
 * against its bundled ruleset: static rules the list no longer has are
 * disabled (`updateStaticRules`), rules it gained become dynamic rules. Custom
 * lists have no ruleset: all their rules are "gained".
 *
 * The dynamic pool is shared and small, so deltas are allocated against a
 * budget in a fixed order (catalogue order, then custom lists; within a list,
 * highest priority first). What does not fit is dropped and reported.
 */
import type { DnrAction, DnrRule } from './dnr-types.ts';

export type DnrRuleBody = Omit<DnrRule, 'id'>;

export interface DnrDelta {
  listId: string;
  /** Static rule ids of the list's ruleset that the new version no longer has. */
  disable: number[];
  /** Rules the bundled ruleset lacks, highest priority first. */
  add: DnrRuleBody[];
  /**
   * The new version's redirects to bundled resources, all of them: they
   * replace the list's redirect ruleset, and are installed only with
   * all-sites access.
   */
  redirects?: DnrRuleBody[];
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) out[k] = canonical((value as Record<string, unknown>)[k]);
    return out;
  }
  return value;
}

/** Identity of a rule without its id (key order does not matter). */
export function dnrRuleKey(rule: DnrRuleBody | DnrRule): string {
  return JSON.stringify(canonical([rule.priority, rule.action, rule.condition]));
}

export function computeDnrDelta(
  listId: string,
  staticRules: readonly DnrRule[],
  next: readonly DnrRule[],
): DnrDelta {
  const nextKeys = new Set(next.map(dnrRuleKey));
  const staticKeys = new Set<string>();
  const disable: number[] = [];
  for (const r of staticRules) {
    const key = dnrRuleKey(r);
    staticKeys.add(key);
    if (!nextKeys.has(key)) disable.push(r.id);
  }
  const add = next
    .filter((r) => !staticKeys.has(dnrRuleKey(r)))
    .map(({ priority, action, condition }) => ({ priority, action, condition }))
    .sort((a, b) => b.priority - a.priority);
  return { listId, disable: disable.sort((a, b) => a - b), add };
}

/** Chromium counts redirect and header rules against a smaller "unsafe" pool. */
export function isUnsafeAction(action: DnrAction): boolean {
  return action.type === 'redirect' || action.type === 'modifyHeaders';
}

export interface DeltaBudget {
  /** Dynamic rules list deltas may use. */
  rules: number;
  unsafe: number;
  regex: number;
  /** Static rules that may be disabled, across rulesets. */
  disabledStatic: number;
}

/**
 * Chromium's limits are 30,000 dynamic rules (5,000 unsafe), 1,000 regex rules
 * and 5,000 disabled static rules. List deltas leave room for the pause rule,
 * user rules and temporary allows.
 */
export const DEFAULT_DELTA_BUDGET: DeltaBudget = {
  rules: 25_000,
  unsafe: 4_000,
  regex: 800,
  disabledStatic: 5_000,
};

/** Dynamic rule ids at and above this belong to list deltas. */
export const DELTA_ID_BASE = 1_000_000;

export interface DeltaAllocation {
  addRules: DnrRule[];
  /** Static rule ids to disable, per ruleset. */
  disable: Map<string, number[]>;
  /** Dynamic rule id → list it came from. */
  owner: Map<number, string>;
  report: DeltaReport[];
  used: { rules: number; unsafe: number; regex: number; disabledStatic: number };
}

export interface DeltaReport {
  listId: string;
  added: number;
  /** Rules the budget had no room for (not enforced). */
  dropped: number;
  disabled: number;
  /** Removed rules that stay active because the disable budget ran out. */
  notDisabled: number;
}

export function allocateDeltas(
  deltas: readonly DnrDelta[],
  budget: DeltaBudget = DEFAULT_DELTA_BUDGET,
): DeltaAllocation {
  const addRules: DnrRule[] = [];
  const disable = new Map<string, number[]>();
  const owner = new Map<number, string>();
  const report: DeltaReport[] = [];
  const used = { rules: 0, unsafe: 0, regex: 0, disabledStatic: 0 };
  let nextId = DELTA_ID_BASE;
  for (const d of deltas) {
    const r: DeltaReport = { listId: d.listId, added: 0, dropped: 0, disabled: 0, notDisabled: 0 };
    for (const rule of d.add) {
      const unsafe = isUnsafeAction(rule.action);
      const regex = rule.condition.regexFilter !== undefined;
      if (
        used.rules >= budget.rules ||
        (unsafe && used.unsafe >= budget.unsafe) ||
        (regex && used.regex >= budget.regex)
      ) {
        r.dropped++;
        continue;
      }
      used.rules++;
      if (unsafe) used.unsafe++;
      if (regex) used.regex++;
      const id = nextId++;
      addRules.push({ id, ...rule });
      owner.set(id, d.listId);
      r.added++;
    }
    const room = Math.max(0, budget.disabledStatic - used.disabledStatic);
    const ids = d.disable.slice(0, room);
    if (ids.length > 0) disable.set(d.listId, ids);
    used.disabledStatic += ids.length;
    r.disabled = ids.length;
    r.notDisabled = d.disable.length - ids.length;
    report.push(r);
  }
  return { addRules, disable, owner, report, used };
}
