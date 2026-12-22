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

export class UserScriptSync {
  readonly #api: ExtensionApi;
  #queue: Promise<void> = Promise.resolve();
  #wanted: UserScriptPlan | null = null;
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
  sync(plan: UserScriptPlan | null): Promise<void> {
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
    const plan = this.#wanted;
    const us = userScriptsApi(this.#api);
    if (!us) {
      this.#active = null;
      this.#status = { state: plan === null ? 'off' : 'unavailable', scriptlets: 0, error: null };
      return;
    }
    try {
      const ours = (await us.getScripts()).map((s) => s.id).filter((id) => id.startsWith(USER_SCRIPT_PREFIX));
      const want = plan?.scripts ?? [];
      const same = ours.length === want.length && want.every((s) => ours.includes(s.id));
      const nameOf = (id: string) => id.slice(id.indexOf('-', USER_SCRIPT_PREFIX.length) + 1);
      if (same) {
        this.#active = plan === null ? null : { plan, names: new Set(want.map((s) => nameOf(s.id))) };
      } else {
        // Commit-time injection covers the gap.
        this.#active = null;
        if (ours.length > 0) await us.unregister({ ids: ours });
        const done = new Set<string>();
        try {
          if (want.length > 0) await us.register(want);
          for (const s of want) done.add(s.id);
        } catch {
          // One bad registration fails the batch: register them one by one.
          for (const s of want) {
            await us.register([s]).then(
              () => done.add(s.id),
              () => undefined,
            );
          }
        }
        // A scriptlet counts only if all its shards registered.
        const failed = new Set(want.filter((s) => !done.has(s.id)).map((s) => nameOf(s.id)));
        const names = new Set(want.map((s) => nameOf(s.id)).filter((n) => !failed.has(n)));
        this.#active = plan === null ? null : { plan, names };
      }
      this.#status = {
        state: plan === null ? 'off' : 'active',
        scriptlets: this.#active?.names.size ?? 0,
        error: null,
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
