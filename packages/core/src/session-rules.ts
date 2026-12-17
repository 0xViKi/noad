/**
 * Temporary rules (tier 1, session overrides): allow or block made from the
 * logger that apply until the browser closes. They are kept in
 * `storage.session` (survives a service-worker restart, not a browser restart)
 * and never go into backups or My filters.
 */
import { browserStorageArea, type ExtensionApi } from '@noad/browser-adapters';
import { FilterEngine } from '@noad/filter-engine';
import { parseCosmeticFilter, parseNetworkFilter } from '@noad/rule-parser';
import type { NetworkRule, ResourceType, TempRule } from '@noad/shared-types';

export const SESSION_LIST_ID = 'session-rules';
export const MAX_SESSION_RULES = 200;
const KEY = 'sessionRules';

const origin = (line: number) => ({ listId: SESSION_LIST_ID, line, layer: 'user' }) as const;

/** A plain network allow/block rule, or why it cannot be temporary. */
export function checkTempRule(text: string): { ok: true; rule: NetworkRule } | { ok: false; error: string } {
  const filter = text.trim();
  if (filter === '') return { ok: false, error: 'The rule is empty.' };
  if (/[\r\n]/.test(filter)) return { ok: false, error: 'Write one rule only.' };
  if (filter.length > 2048) return { ok: false, error: 'The rule is too long.' };
  if (filter.startsWith('!') || filter.startsWith('['))
    return { ok: false, error: 'This is a comment, not a rule.' };
  if (parseCosmeticFilter(filter, origin(1)) !== null)
    return { ok: false, error: 'Temporary rules are network rules (allow or block).' };
  const { rule } = parseNetworkFilter(filter, origin(1));
  if (rule === null) return { ok: false, error: 'NoAd cannot read this rule.' };
  if (rule.pattern.kind === 'regex')
    return { ok: false, error: 'Temporary rules cannot use regular expressions.' };
  if (
    rule.redirect ||
    rule.removeparam !== undefined ||
    rule.csp !== undefined ||
    rule.badfilter ||
    rule.cosmeticExemption
  ) {
    return { ok: false, error: 'Temporary rules only allow or block. Save other rules to My filters.' };
  }
  return { ok: true, rule };
}

export interface SessionRuleDeps {
  api: ExtensionApi;
  /** Installs the rules (DNR session rules, or the engine's session segment). */
  apply?: (rules: readonly NetworkRule[]) => Promise<void>;
  now?: () => number;
}

export class SessionRules {
  readonly #d: SessionRuleDeps;
  #memory: TempRule[] = [];
  #engine: FilterEngine | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(d: SessionRuleDeps) {
    this.#d = d;
  }

  get supported(): boolean {
    return this.#d.apply !== undefined;
  }

  async list(): Promise<TempRule[]> {
    const area = this.#d.api.storage.session;
    if (!area) return [...this.#memory];
    const stored = await browserStorageArea(area).get<TempRule[]>(KEY);
    return Array.isArray(stored) ? stored.filter((r) => typeof r?.filter === 'string') : [];
  }

  /** Re-installs the stored rules (service-worker start). */
  restore(): Promise<TempRule[]> {
    return this.#serial(async () => {
      const rules = await this.list();
      await this.#install(rules);
      return rules;
    });
  }

  add(filter: string): Promise<TempRule[]> {
    return this.#serial(async () => {
      if (!this.supported) throw new Error('This browser cannot keep temporary rules.');
      const check = checkTempRule(filter);
      if (!check.ok) throw new Error(check.error);
      const text = filter.trim();
      const rules = await this.list();
      if (rules.some((r) => r.filter === text)) return rules;
      if (rules.length >= MAX_SESSION_RULES)
        throw new Error(`At most ${MAX_SESSION_RULES} temporary rules. Remove one first.`);
      const next = [...rules, { filter: text, at: (this.#d.now ?? Date.now)() }];
      await this.#install(next);
      await this.#store(next);
      return next;
    });
  }

  remove(filter: string): Promise<TempRule[]> {
    return this.#serial(async () => {
      const next = (await this.list()).filter((r) => r.filter !== filter);
      await this.#install(next);
      await this.#store(next);
      return next;
    });
  }

  clear(): Promise<TempRule[]> {
    return this.#serial(async () => {
      await this.#install([]);
      await this.#store([]);
      return [];
    });
  }

  /** The temporary rule that decides a request, if one does (simulator, logger). */
  decide(req: { url: string; type: ResourceType; initiator?: string | undefined }): {
    action: 'allow' | 'block';
    filter: string;
  } | null {
    const d = this.#engine?.match({
      url: req.url,
      type: req.type,
      ...(req.initiator ? { initiator: req.initiator } : {}),
    });
    if (!d || !d.decidedBy || (d.action !== 'allow' && d.action !== 'block')) return null;
    return { action: d.action, filter: d.decidedBy.rule.raw };
  }

  async #install(rules: readonly TempRule[]): Promise<void> {
    const parsed: NetworkRule[] = [];
    for (const [i, r] of rules.entries()) {
      const check = checkTempRule(r.filter);
      if (check.ok) parsed.push({ ...check.rule, origin: origin(i + 1) });
    }
    await this.#d.apply?.(parsed);
    this.#engine = parsed.length > 0 ? new FilterEngine(parsed) : null;
  }

  async #store(rules: TempRule[]): Promise<void> {
    const area = this.#d.api.storage.session;
    if (area) await browserStorageArea(area).set(KEY, rules);
    else this.#memory = rules;
  }

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}
