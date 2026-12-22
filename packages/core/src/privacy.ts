/**
 * Privacy controls (P6.2): the page guards NoAd registers in the page's own
 * world, the URL-cleaning list switch, and the browser's own privacy
 * settings (optional `privacy` permission).
 */
import {
  getHostAccess,
  readBrowserPrivacy,
  writeBrowserPrivacy,
  type ExtensionApi,
} from '@noad/browser-adapters';
import { SESSION_RECORDER_RULES, URL_CLEANING_RULES } from '@noad/catalog';
import type { ConfigRepository } from '@noad/storage';
import type {
  BrowserPrivacyId,
  BrowserPrivacyValue,
  Config,
  GuardStatus,
  PrivacyPatch,
  PrivacyView,
} from '@noad/shared-types';

export const GUARD_PREFIX = 'noad-guard-';

/** The page guards and the setting that turns each on. */
const GUARDS = [
  {
    id: 'notifications',
    file: 'guards/notifications.js',
    on: (c: Config) => c.privacy.blockNotificationPrompts,
  },
  { id: 'fingerprint', file: 'guards/fingerprint.js', on: (c: Config) => c.privacy.fingerprintGuard },
  {
    id: 'fingerprint-plus',
    file: 'guards/fingerprint-plus.js',
    on: (c: Config) => c.privacy.fingerprintGuard && c.privacy.fingerprintStrong,
  },
  { id: 'scam', file: 'guards/scam.js', on: (c: Config) => c.privacy.scamGuard },
  { id: 'clipboard', file: 'guards/clipboard.js', on: (c: Config) => c.privacy.clipboardGuard },
  // NoAd's own script world: the page cannot see or undo it.
  {
    id: 'copylinks',
    file: 'guards/copylinks.js',
    on: (c: Config) => c.privacy.cleanCopiedLinks,
    world: 'ISOLATED',
  },
] as const;

export interface ContentScriptRegistration {
  id: string;
  js: string[];
  matches: string[];
  excludeMatches?: string[];
  allFrames: boolean;
  runAt: 'document_start';
  world: 'MAIN' | 'ISOLATED';
  persistAcrossSessions: boolean;
}

interface ScriptingRegistry {
  registerContentScripts(scripts: ContentScriptRegistration[]): Promise<void>;
  unregisterContentScripts(filter?: { ids?: string[] }): Promise<void>;
  getRegisteredContentScripts(filter?: { ids?: string[] }): Promise<{ id: string }[]>;
}

function registry(api: ExtensionApi): ScriptingRegistry | null {
  const s = api.scripting as Partial<ScriptingRegistry> | undefined;
  return s?.registerContentScripts && s.unregisterContentScripts && s.getRegisteredContentScripts
    ? (s as ScriptingRegistry)
    : null;
}

/** Match patterns for a paused site and its subdomains (no port: Firefox rejects one). */
export function pausedSitePatterns(sites: readonly string[]): string[] {
  return sites.flatMap((h) => (h.startsWith('[') ? [] : [`*://${h}/*`, `*://*.${h}/*`]));
}

/** The registrations a configuration asks for (none while protection is off). */
export function guardRegistrations(config: Config): ContentScriptRegistration[] {
  if (!config.protection.enabled) return [];
  const exclude = pausedSitePatterns(config.protection.pausedSites);
  return GUARDS.filter((g) => g.on(config)).map((g) => ({
    id: `${GUARD_PREFIX}${g.id}`,
    js: [g.file],
    matches: ['http://*/*', 'https://*/*'],
    ...(exclude.length > 0 ? { excludeMatches: exclude } : {}),
    allFrames: true,
    runAt: 'document_start',
    world: 'world' in g ? g.world : 'MAIN',
    persistAcrossSessions: true,
  }));
}

export interface PrivacyDeps {
  api: ExtensionApi;
  config: ConfigRepository;
  /** Sites on the password-warning list. */
  passwordSites?: () => Promise<number>;
  /** Turns a list (here: URL cleaning) on or off and re-applies protection. */
  setListEnabled: (id: string, enabled: boolean) => Promise<unknown>;
}

export class PrivacyService {
  readonly #d: PrivacyDeps;
  #queue: Promise<void> = Promise.resolve();
  #status: GuardStatus = { state: 'off', error: null };
  /** What is registered now (JSON), so unchanged settings cost nothing. */
  #registered: string | null = null;
  /** A sync has finished at least once. */
  #synced = false;

  constructor(deps: PrivacyDeps) {
    this.#d = deps;
  }

  status(): GuardStatus {
    return { ...this.#status };
  }

  /** Brings the guard registrations in line with the configuration and site access. */
  syncGuards(config?: Config): Promise<void> {
    const run = this.#queue.then(async () => {
      const current = config ?? (await this.#d.config.load()).config;
      const reg = registry(this.#d.api);
      let wanted = guardRegistrations(current);
      if (wanted.length === 0) this.#status = { state: 'off', error: null };
      else if (!reg) {
        this.#status = { state: 'error', error: 'This browser cannot register page scripts.' };
        wanted = [];
      } else if (!(await getHostAccess(this.#d.api)).allSites) {
        // Registered scripts would run nowhere: say so instead of pretending.
        this.#status = { state: 'needs-access', error: null };
        wanted = [];
      }
      this.#synced = true;
      if (!reg) return;
      const key = JSON.stringify(wanted);
      if (key === this.#registered) return;
      try {
        const ours = (await reg.getRegisteredContentScripts())
          .map((s) => s.id)
          .filter((id) => id.startsWith(GUARD_PREFIX));
        if (ours.length > 0) await reg.unregisterContentScripts({ ids: ours });
        if (wanted.length > 0) await reg.registerContentScripts(wanted);
        this.#registered = key;
        if (wanted.length > 0) this.#status = { state: 'active', error: null };
      } catch (e) {
        this.#registered = null;
        this.#status = { state: 'error', error: e instanceof Error ? e.message : String(e) };
      }
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async view(): Promise<PrivacyView> {
    const { config } = await this.#d.config.load();
    // Right after start, the first registration may not have run yet.
    if (!this.#synced) await this.syncGuards(config).catch(() => undefined);
    else await this.#queue;
    const permission = await this.#permission();
    // The list can also be turned on or off in Dashboard → Lists: the list decides.
    const blocking = !config.lists.disabled.includes(SESSION_RECORDER_RULES.id);
    const recorders = config.privacy.sessionRecorders;
    return {
      guards: {
        ...config.privacy,
        sessionRecorders: blocking ? 'block' : recorders === 'block' ? 'warn' : recorders,
      },
      guardStatus: this.status(),
      urlCleaning: !config.lists.disabled.includes(URL_CLEANING_RULES.id),
      permission,
      browser: permission === 'granted' ? await readBrowserPrivacy(this.#d.api) : [],
      forgetPermission: (await this.#d.api.permissions
        .contains({ permissions: ['browsingData'] })
        .catch(() => false))
        ? 'granted'
        : 'not-granted',
      passwordSites: (await this.#d.passwordSites?.().catch(() => 0)) ?? 0,
    };
  }

  async update(patch: PrivacyPatch & { urlCleaning?: boolean | undefined }): Promise<PrivacyView> {
    const { urlCleaning, ...guards } = patch;
    if (urlCleaning !== undefined) await this.#d.setListEnabled(URL_CLEANING_RULES.id, urlCleaning);
    // "Block" turns NoAd's session-recorder list on.
    if (guards.sessionRecorders !== undefined) {
      await this.#d.setListEnabled(SESSION_RECORDER_RULES.id, guards.sessionRecorders === 'block');
    }
    if (Object.values(guards).some((x) => x !== undefined)) {
      await this.syncGuards(await this.#d.config.updatePrivacy(guards));
    }
    return this.view();
  }

  async setBrowser(id: BrowserPrivacyId, value: BrowserPrivacyValue | null): Promise<PrivacyView> {
    if ((await this.#permission()) !== 'granted') {
      throw new Error('NoAd needs the "privacy" permission first (Dashboard → Privacy).');
    }
    await writeBrowserPrivacy(this.#d.api, id, value);
    return this.view();
  }

  async #permission(): Promise<PrivacyView['permission']> {
    const manifest = this.#d.api.runtime.getManifest();
    const declared =
      manifest.permissions?.includes('privacy') === true ||
      manifest.optional_permissions?.includes('privacy') === true;
    if (!declared) return 'unsupported';
    return (await this.#d.api.permissions.contains({ permissions: ['privacy'] })) ? 'granted' : 'not-granted';
  }
}
