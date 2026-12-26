/**
 * Keeps NoAd's user-script registrations (scriptlets at document start) in
 * step with the enabled lists and paused sites. The `userScripts` API exists
 * only when the user allows it (Chromium: "Allow User Scripts" on the
 * extension's details page; Firefox: the optional permission); without it,
 * scriptlets are injected when a frame commits, which can be too late for a
 * page's first scripts.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import type { UserScriptPlan, UserScriptRegistration } from '@noad/scriptlets';

interface UserScriptsApi {
  register(scripts: UserScriptRegistration[]): Promise<void>;
  unregister(filter?: { ids?: string[] }): Promise<void>;
  getScripts(filter?: { ids?: string[] }): Promise<{ id: string }[]>;
}

export const USER_SCRIPT_PREFIX = 'noad-';

export type UserScriptState = 'active' | 'off' | 'unavailable' | 'error';

export interface UserScriptStatus {
  state: UserScriptState;
  /** Scriptlets registered. */
  scriptlets: number;
  error: string | null;
}

/** The API if the browser exposes it now (Chromium throws while it is not allowed). */
function userScriptsApi(api: ExtensionApi): UserScriptsApi | null {
  try {
    const us = (api as unknown as { userScripts?: Partial<UserScriptsApi> }).userScripts;
    return us?.register && us.unregister && us.getScripts ? (us as UserScriptsApi) : null;
  } catch {
    return null;
  }
}

/** At most this many register calls per change (see #apply). */
const MAX_REGISTER_CALLS = 3;

/** The scriptlet a registration id belongs to (`noad-<digest>.<shard>-<name>`). */
const nameOf = (id: string) => id.slice(id.indexOf('-', USER_SCRIPT_PREFIX.length) + 1);

/** One registration per id: Chromium refuses a whole batch for a duplicate id. */
function dedupe(scripts: readonly UserScriptRegistration[]): UserScriptRegistration[] {
  const seen = new Set<string>();
  return scripts.filter((s) => !seen.has(s.id) && seen.add(s.id) !== undefined);
}

/** A plan, or how to build it when it is needed. */
export type UserScriptPlanSource = UserScriptPlan | (() => Promise<UserScriptPlan>);

export class UserScriptSync {
  readonly #api: ExtensionApi;
  #queue: Promise<void> = Promise.resolve();
  #wanted: UserScriptPlanSource | null = null;
  /** The plan registered, and its scriptlets that registered. */
  #active: { plan: UserScriptPlan; names: Set<string> } | null = null;
  #status: UserScriptStatus = { state: 'off', scriptlets: 0, error: null };
  #lastProbe = 0;

  constructor(api: ExtensionApi) {
    this.#api = api;
  }

  status(): UserScriptStatus {
    return { ...this.#status };
  }

  /** Calls (JSON) the registrations run in a frame of `hostname`; commit-time injection skips them. */
  covered(hostname: string): ReadonlySet<string> {
    const a = this.#active;
    return a === null ? new Set() : a.plan.covered(hostname, a.names);
  }

  /** Installs `plan` (null: none), replacing NoAd's other registrations. */
  sync(plan: UserScriptPlanSource | null): Promise<void> {
    this.#wanted = plan;
    const run = this.#queue.then(() => this.#apply());
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /**
   * After the user allows user scripts, nothing tells the extension: check
   * again now and then (on navigation) while they are unavailable.
   */
  probe(now = Date.now(), force = false): void {
    if (this.#status.state !== 'unavailable' || this.#wanted === null) return;
    if (!force && now - this.#lastProbe < 10_000) return;
    this.#lastProbe = now;
    if (userScriptsApi(this.#api)) void this.sync(this.#wanted).catch(() => undefined);
  }

  async #apply(): Promise<void> {
    const wanted = this.#wanted;
    const us = userScriptsApi(this.#api);
    if (!us) {
      this.#active = null;
      this.#status = { state: wanted === null ? 'off' : 'unavailable', scriptlets: 0, error: null };
      return;
    }
    try {
      const plan = typeof wanted === 'function' ? await wanted() : wanted;
      const ours = (await us.getScripts()).map((s) => s.id).filter((id) => id.startsWith(USER_SCRIPT_PREFIX));
      const want = dedupe(plan?.scripts ?? []);
      const wantIds = new Set(want.map((s) => s.id));
      // Ids carry a digest of the content: a kept id is an unchanged registration.
      const remove = ours.filter((id) => !wantIds.has(id));
      let add = want.filter((s) => !ours.includes(s.id));
      if (remove.length === 0 && add.length === 0) {
        this.#active = plan === null ? null : { plan, names: new Set(want.map((s) => nameOf(s.id))) };
        this.#status = {
          state: plan === null ? 'off' : 'active',
          scriptlets: this.#active?.names.size ?? 0,
          error: null,
        };
        return;
      }
      // Commit-time injection covers the gap.
      this.#active = null;
      if (remove.length > 0) await us.unregister({ ids: remove });
      // Each register call makes Chromium rebuild its index of every registered
      // pattern (seconds with the bundled lists) while page loads wait, so the
      // calls are few: one, and after a refusal at most two more without the
      // scriptlet it names (the batch is all or nothing). Never one per script.
      const refused = new Set<string>();
      let error: string | null = null;
      for (let call = 0; add.length > 0 && call < MAX_REGISTER_CALLS; call++) {
        try {
          await us.register(add);
          error = null;
          add = [];
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
          const named = /ID '([^']+)'/.exec(error)?.[1];
          if (named === undefined || !add.some((s) => s.id === named)) break;
          refused.add(nameOf(named));
          add = add.filter((s) => !refused.has(nameOf(s.id)));
          if (add.length === 0) error = null;
        }
      }
      // What is registered now; a scriptlet counts only if all its shards are.
      const now = new Set(
        (await us.getScripts()).map((s) => s.id).filter((id) => id.startsWith(USER_SCRIPT_PREFIX)),
      );
      const failed = new Set(want.filter((s) => !now.has(s.id)).map((s) => nameOf(s.id)));
      const names = new Set(want.map((s) => nameOf(s.id)).filter((n) => !failed.has(n)));
      this.#active = plan === null ? null : { plan, names };
      if (error !== null && names.size === 0) {
        this.#status = { state: 'error', scriptlets: 0, error };
        return;
      }
      // A refusal stays reported (Diagnostics) next to what did register.
      this.#status = {
        state: plan === null ? 'off' : 'active',
        scriptlets: this.#active?.names.size ?? 0,
        error,
      };
    } catch (err) {
      this.#active = null;
      this.#status = {
        state: 'error',
        scriptlets: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
