import { ANNOYANCE_KINDS, type AnnoyanceKind } from '@noad/shared-types';
import * as v from 'valibot';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigSchema,
  UI_V19_REPLACEMENTS,
  type PopupPolicy,
  defaultPrivacySettings,
  defaultPrivacyV12Additions,
  defaultUiV16Additions,
  SESSION_RECORDER_LIST_ID,
  HAGEZI_PRO_LIST_ID,
  defaultNotificationPrefs,
  defaultReaderSettings,
  isDefaultReaderSite,
  MAX_READER_SITES,
  type ReaderPrefsPatch,
  type ReaderSite,
  type ReaderSitePatch,
  type PrivacyPatch,
  defaultProfiles,
  MAX_PAUSE_MS,
  MAX_SITE_POLICIES,
  coversHost,
  defaultSitePolicy,
  type SitePolicy,
  isDefaultSitePolicy,
  type SitePolicyPatch,
  DEFAULT_MODE,
  MAX_PAUSED_SITES,
  defaultConfig,
  defaultListSettings,
  type ListSettings,
  type Config,
  type ConfigPatch,
  type Diagnostic,
  type ProtectionPatch,
} from '@noad/shared-types';
import type { KeyValueArea } from '@noad/browser-adapters';
import { assertMigrationChain, migrate, type Migration } from './migrations.ts';

export const CONFIG_KEY = 'config';
export const CONFIG_BACKUP_PREFIX = 'config.backup.';
export const MAX_CONFIG_BACKUPS = 5;

/** Migrations from v1 onward. Each released schema version keeps its migration forever. */
export const CONFIG_MIGRATIONS: readonly Migration[] = [
  {
    from: 1,
    describe:
      'Add protection settings (on/off, mode, paused sites); protection starts on in the default mode.',
    migrate: (input) => ({
      ...input,
      schemaVersion: 2,
      protection: { enabled: true, mode: DEFAULT_MODE, pausedSites: [] },
    }),
  },
  {
    from: 2,
    describe: 'Add list settings: automatic updates on, no lists turned off, no custom lists.',
    migrate: (input) => ({ ...input, schemaVersion: 3, lists: defaultListSettings() }),
  },
  {
    from: 3,
    describe: 'Add per-site settings and temporary pauses: none set.',
    migrate: (input) => ({
      ...input,
      schemaVersion: 4,
      protection: { ...(input['protection'] as object), pauseUntil: {}, sites: [] },
    }),
  },
  {
    from: 4,
    describe: 'Add profiles (none saved) and Allowlist-only (off, no trusted hosts).',
    migrate: (input) => ({
      ...input,
      schemaVersion: 5,
      protection: { ...(input['protection'] as object), allowlistOnly: { enabled: false, hosts: [] } },
      profiles: defaultProfiles(),
    }),
  },
  {
    from: 5,
    describe: 'Add CNAME uncloaking (Firefox only): off.',
    migrate: (input) => ({
      ...input,
      schemaVersion: 6,
      protection: { ...(input['protection'] as object), cnameUncloak: false },
    }),
  },
  {
    from: 6,
    describe: 'Add privacy guards (notification prompts, fingerprint guard): both off.',
    migrate: (input) => ({ ...input, schemaVersion: 7, privacy: defaultPrivacySettings() }),
  },
  {
    from: 7,
    describe: 'Add Reader view settings: default preferences, no per-site settings.',
    migrate: (input) => ({ ...input, schemaVersion: 8, reader: defaultReaderSettings() }),
  },
  {
    from: 8,
    describe:
      'Add notification preferences: security warnings and list failures on (they need the permission).',
    migrate: (input) => ({ ...input, schemaVersion: 9, notifications: defaultNotificationPrefs() }),
  },
  {
    from: 9,
    describe: 'Add list recommendations: off (opt-in).',
    migrate: (input) => ({ ...input, schemaVersion: 10, recommendations: { enabled: false } }),
  },
  {
    from: 10,
    describe: 'Dark becomes the default theme: "system" (the old default) changes to "dark".',
    migrate: (input) => {
      const ui = input['ui'] as { theme?: unknown } | undefined;
      return {
        ...input,
        schemaVersion: 11,
        ...(ui && ui.theme === 'system' ? { ui: { ...ui, theme: 'dark' } } : {}),
      };
    },
  },
  {
    from: 11,
    describe:
      'Add the privacy and security additions: scam-page and clipboard guards, clean copied links, password warning on; session recorders: warn; stronger fingerprint guard, HTTPS upgrade and forgetting sites off.',
    migrate: (input) => {
      const privacy = (input['privacy'] ?? {}) as Record<string, unknown>;
      const lists = (input['lists'] ?? {}) as { disabled?: unknown };
      const disabled = Array.isArray(lists.disabled) ? (lists.disabled as unknown[]) : [];
      return {
        ...input,
        schemaVersion: 12,
        privacy: { ...privacy, ...defaultPrivacyV12Additions() },
        // The session-recorder list is opt-in.
        ...(input['lists'] !== undefined
          ? { lists: { ...lists, disabled: [...new Set([...disabled, SESSION_RECORDER_LIST_ID])] } }
          : {}),
      };
    },
  },
  {
    from: 12,
    describe: 'Add per-site annoyance hiding (none set).',
    migrate: (input) => ({ ...input, schemaVersion: 13, hiding: { annoyances: [] } }),
  },
  {
    from: 13,
    describe: 'Display settings: mode picker style and site controls layout.',
    migrate: (input) => {
      const ui = typeof input['ui'] === 'object' && input['ui'] !== null ? input['ui'] : {};
      return { ...input, schemaVersion: 14, ui: { ...ui, modePicker: 'chip', siteLayout: 'cards' } };
    },
  },
  {
    from: 14,
    describe:
      'HaGeZi Multi PRO joins the catalogue as an optional list: off, also in saved protection profiles.',
    migrate: (input) => {
      const off = (list: unknown): unknown =>
        Array.isArray(list) ? [...new Set([...(list as unknown[]), HAGEZI_PRO_LIST_ID])] : list;
      const out: Record<string, unknown> = { ...input, schemaVersion: 15 };
      const lists = input['lists'];
      if (typeof lists === 'object' && lists !== null) {
        const l = lists as Record<string, unknown>;
        out['lists'] = { ...l, disabled: off(l['disabled']) };
      }
      const profiles = input['profiles'];
      if (typeof profiles === 'object' && profiles !== null) {
        const p = profiles as Record<string, unknown>;
        if (Array.isArray(p['protection'])) {
          out['profiles'] = {
            ...p,
            protection: (p['protection'] as unknown[]).map((entry) => {
              if (typeof entry !== 'object' || entry === null) return entry;
              const e = entry as Record<string, unknown>;
              const setup = e['setup'];
              if (typeof setup !== 'object' || setup === null) return entry;
              const s = setup as Record<string, unknown>;
              return { ...e, setup: { ...s, disabledLists: off(s['disabledLists']) } };
            }),
          };
        }
      }
      return out;
    },
  },
  {
    from: 15,
    describe:
      'Display settings for 3.0.0 (accent, font, shape, power and motion styles, popup size and start tab) at their defaults; a timed "off on all sites".',
    migrate: (input) => {
      const ui = typeof input['ui'] === 'object' && input['ui'] !== null ? input['ui'] : {};
      return { ...input, schemaVersion: 16, ui: { ...ui, ...defaultUiV16Additions() } };
    },
  },
  {
    from: 16,
    describe: 'Per-site pop-up policy (none set) and the blocked pop-up notice (on).',
    migrate: (input) => {
      const obj = (k: string) =>
        typeof input[k] === 'object' && input[k] !== null ? (input[k] as Record<string, unknown>) : {};
      return {
        ...input,
        schemaVersion: 17,
        hiding: { ...obj('hiding'), popups: [] },
        notifications: { ...obj('notifications'), popups: true },
      };
    },
  },
  {
    from: 17,
    describe:
      'One popup size and layout: drops the popup width and style; existing users open in the Advanced view on their start tab.',
    migrate: (input) => {
      const ui =
        typeof input['ui'] === 'object' && input['ui'] !== null
          ? (input['ui'] as Record<string, unknown>)
          : {};
      const { siteLayout: _layout, popupWidth: _width, ...rest } = ui;
      return { ...input, schemaVersion: 18, ui: { ...rest, popupView: 'advanced', popupOpens: 'last' } };
    },
  },
  {
    from: 18,
    describe:
      'The 3.7.0 display choices: removed accents, fonts, shapes and mode pickers become the nearest kept one; one motion level replaces the per-animation choices; switches start in the Segmented style.',
    migrate: (input) => {
      const ui =
        typeof input['ui'] === 'object' && input['ui'] !== null
          ? (input['ui'] as Record<string, unknown>)
          : {};
      const { motionFx: _fx, ...rest } = ui;
      const out: Record<string, unknown> = { ...rest, switchStyle: 'segmented' };
      for (const [key, map] of Object.entries(UI_V19_REPLACEMENTS)) {
        const value = out[key];
        if (typeof value === 'string' && Object.hasOwn(map, value))
          out[key] = (map as Record<string, string>)[value];
      }
      return { ...input, schemaVersion: 19, ui: out };
    },
  },
  {
    from: 19,
    describe:
      'The pop-up notice starts in the Card style; the popup opens on the view used last (it was Site); the tours count as seen for existing users.',
    migrate: (input) => {
      const ui =
        typeof input['ui'] === 'object' && input['ui'] !== null
          ? (input['ui'] as Record<string, unknown>)
          : {};
      return {
        ...input,
        schemaVersion: 20,
        ui: { ...ui, notice: 'card', popupStart: ui['popupStart'] === 'site' ? 'last' : ui['popupStart'] },
        tours: { popup: true, dashboard: true, advanced: true },
      };
    },
  },
  {
    from: 20,
    describe:
      'The new power button looks: Keycap, Slide bolt and Rotary dial are gone and become the Hex ring; Hex ring and Reactor core stay.',
    migrate: (input) => {
      const ui =
        typeof input['ui'] === 'object' && input['ui'] !== null
          ? (input['ui'] as Record<string, unknown>)
          : {};
      const gone = ['keycap', 'slide', 'dial'].includes(String(ui['powerStyle']));
      return { ...input, schemaVersion: 21, ui: { ...ui, ...(gone ? { powerStyle: 'hex' } : {}) } };
    },
  },
  {
    from: 21,
    describe:
      'The High contrast theme is gone and becomes Dark; Messages in the popup, and opening the popup by itself, start on.',
    migrate: (input) => {
      const obj = (key: string) =>
        typeof input[key] === 'object' && input[key] !== null ? (input[key] as Record<string, unknown>) : {};
      const ui = obj('ui');
      return {
        ...input,
        schemaVersion: 22,
        ui: { ...ui, ...(ui['theme'] === 'contrast' ? { theme: 'dark' } : {}) },
        notifications: { ...obj('notifications'), messages: true, openPopup: true },
      };
    },
  },
];
assertMigrationChain(CONFIG_MIGRATIONS, CONFIG_SCHEMA_VERSION);

/**
 * Settings from a file (backup, CLI) brought to the current version and
 * checked, as stored settings are. Throws a readable error otherwise.
 */
export function migrateConfigData(data: unknown): { config: Config; migratedFrom: number } {
  const outcome = migrate(data, {
    migrations: CONFIG_MIGRATIONS,
    targetVersion: CONFIG_SCHEMA_VERSION,
    schema: ConfigSchema,
  });
  if (outcome.status === 'ok') {
    const from = (data as { schemaVersion: number }).schemaVersion;
    return { config: outcome.value, migratedFrom: from };
  }
  if (outcome.status === 'newer') throw new Error('The file was made by a newer version of NoAd.');
  throw new Error(`The file has no valid NoAd settings${'reason' in outcome ? `: ${outcome.reason}` : '.'}`);
}

export interface LoadedConfig {
  config: Config;
  diagnostics: Diagnostic[];
  /** True when stored data is from a newer NoAd version: we must not overwrite it. */
  readOnly: boolean;
}

export interface ConfigRepositoryOptions {
  now?: () => number;
  migrations?: readonly Migration[];
  targetVersion?: number;
  schema?: v.GenericSchema<unknown, Config>;
  defaults?: () => Config;
}

/**
 * Owns the persisted configuration. Only the background uses this.
 *
 * Guarantees:
 *  - Unreadable or unmigratable data is backed up before defaults are written.
 *  - Data from a newer schema version is never overwritten (read-only mode).
 *  - Writes are serialised, so concurrent updates cannot interleave.
 */
export class ConfigRepository {
  readonly #area: KeyValueArea;
  readonly #now: () => number;
  readonly #opts: Required<Omit<ConfigRepositoryOptions, 'now'>>;
  #loaded: Promise<LoadedConfig> | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(area: KeyValueArea, opts: ConfigRepositoryOptions = {}) {
    this.#area = area;
    this.#now = opts.now ?? Date.now;
    this.#opts = {
      migrations: opts.migrations ?? CONFIG_MIGRATIONS,
      targetVersion: opts.targetVersion ?? CONFIG_SCHEMA_VERSION,
      schema: opts.schema ?? ConfigSchema,
      defaults: opts.defaults ?? defaultConfig,
    };
  }

  load(): Promise<LoadedConfig> {
    this.#loaded ??= this.#serial(() => this.#loadFromStorage());
    return this.#loaded;
  }

  async #loadFromStorage(): Promise<LoadedConfig> {
    const raw = await this.#area.get(CONFIG_KEY);
    const outcome = migrate(raw, this.#opts);
    switch (outcome.status) {
      case 'missing': {
        const config = this.#opts.defaults();
        await this.#area.set(CONFIG_KEY, config);
        return { config, diagnostics: [], readOnly: false };
      }
      case 'ok': {
        if (outcome.applied.length > 0) {
          await this.#backup(raw);
          await this.#area.set(CONFIG_KEY, outcome.value);
        }
        return { config: outcome.value, diagnostics: [], readOnly: false };
      }
      case 'newer':
        return {
          config: this.#opts.defaults(),
          diagnostics: [
            {
              code: 'NOAD-C003',
              message: `Stored configuration is schema v${outcome.version}; this build understands v${this.#opts.targetVersion}.`,
            },
          ],
          readOnly: true,
        };
      case 'invalid':
      case 'migration-failed': {
        const backupKey = await this.#backup(raw);
        const config = this.#opts.defaults();
        await this.#area.set(CONFIG_KEY, config);
        return {
          config,
          diagnostics: [
            {
              code: outcome.status === 'invalid' ? 'NOAD-C001' : 'NOAD-C002',
              message: `${outcome.reason} Previous data saved as "${backupKey}".`,
            },
          ],
          readOnly: false,
        };
      }
    }
  }

  /** Applies a validated UI patch. Rejects writes in read-only mode. */
  update(patch: ConfigPatch): Promise<Config> {
    return this.#mutate((current) => ({
      ...current,
      ui: { ...current.ui, ...stripUndefined(patch.ui) },
      stats: { ...current.stats, ...stripUndefined(patch.stats) },
      storage: { ...current.storage, ...stripUndefined(patch.storage) },
      notifications: { ...current.notifications, ...stripUndefined(patch.notifications) },
      recommendations: { ...current.recommendations, ...stripUndefined(patch.recommendations) },
      tours: { ...current.tours, ...stripUndefined(patch.tours) },
    }));
  }

  /** The privacy guards. */
  updatePrivacy(patch: PrivacyPatch): Promise<Config> {
    return this.#mutate((c) => ({ ...c, privacy: { ...c.privacy, ...stripUndefined(patch) } }));
  }

  /** A site's annoyance kinds (none: the site's entry is removed). */
  setAnnoyances(host: string, kinds: readonly AnnoyanceKind[]): Promise<Config> {
    return this.#mutate((c) => {
      const others = c.hiding.annoyances.filter((s) => s.host !== host);
      const unique = ANNOYANCE_KINDS.filter((k) => kinds.includes(k));
      return {
        ...c,
        hiding: {
          ...c.hiding,
          annoyances: unique.length > 0 ? [...others, { host, kinds: unique }] : others,
        },
      };
    });
  }

  /** A site's pop-up policy (null: the site follows the filters and the pop-up guard). */
  setPopupPolicy(host: string, policy: PopupPolicy | null): Promise<Config> {
    return this.#mutate((c) => {
      const others = c.hiding.popups.filter((s) => s.host !== host);
      return { ...c, hiding: { ...c.hiding, popups: policy ? [...others, { host, policy }] : others } };
    });
  }

  /** Default Reader view preferences. */
  updateReaderDefaults(patch: ReaderPrefsPatch): Promise<Config> {
    return this.#mutate((c) => ({
      ...c,
      reader: { ...c.reader, defaults: { ...c.reader.defaults, ...stripUndefined(patch) } },
    }));
  }

  /**
   * Changes one site's Reader view settings. `prefs: null` clears the site's
   * own preferences; `selector: null` clears its selector. An entry that
   * changes nothing is dropped.
   */
  updateReaderSite(host: string, patch: ReaderSitePatch): Promise<Config> {
    return this.#mutate((c) => {
      const sites = c.reader.sites.filter((s) => s.host !== host);
      const old = c.reader.sites.find((s) => s.host === host) ?? { host, auto: false };
      const next: ReaderSite = { host, auto: patch.auto ?? old.auto };
      const selector = patch.selector === undefined ? old.selector : (patch.selector ?? undefined);
      if (selector !== undefined) next.selector = selector;
      const prefs =
        patch.prefs === undefined
          ? old.prefs
          : patch.prefs === null
            ? undefined
            : { ...old.prefs, ...stripUndefined(patch.prefs) };
      if (prefs !== undefined && Object.keys(prefs).length > 0) next.prefs = prefs;
      if (!isDefaultReaderSite(next)) {
        if (sites.length >= MAX_READER_SITES)
          throw new Error(`Reader view keeps settings for ${MAX_READER_SITES} sites at most.`);
        sites.push(next);
      }
      sites.sort((a, b) => a.host.localeCompare(b.host));
      return { ...c, reader: { ...c.reader, sites } };
    });
  }

  /** Removes a site's Reader view settings. */
  resetReaderSite(host: string): Promise<Config> {
    return this.#mutate((c) => ({
      ...c,
      reader: { ...c.reader, sites: c.reader.sites.filter((s) => s.host !== host) },
    }));
  }

  /**
   * Global switch and mode. Turning off with `resumeAfter` sets when NoAd
   * turns on again; any change to `enabled` replaces an earlier time.
   */
  updateProtection(patch: ProtectionPatch): Promise<Config> {
    const { resumeAfter, ...rest } = patch;
    if (resumeAfter !== undefined && patch.enabled !== false)
      return Promise.reject(new Error('A time to turn on again needs NoAd to be turned off.'));
    return this.#mutate((current) => {
      const protection = { ...current.protection, ...stripUndefined(rest) };
      if (patch.enabled !== undefined) {
        delete protection.offUntil;
        if (resumeAfter !== undefined)
          protection.offUntil = resumeAfter === 'restart' ? 'restart' : this.#now() + resumeAfter * 60_000;
      }
      return { ...current, protection };
    });
  }

  /**
   * Turns NoAd on again when a timed "off on all sites" is due: at its time,
   * or at a browser start for `restart`. Returns true when it turned NoAd on.
   */
  async resumeIfDue(browserStart: boolean): Promise<boolean> {
    const { config: current, readOnly } = await this.load();
    const until = current.protection.offUntil;
    if (readOnly || current.protection.enabled || until === undefined) return false;
    const due = until === 'restart' ? browserStart : until <= this.#now();
    if (!due) return false;
    await this.updateProtection({ enabled: true });
    return true;
  }

  /**
   * Pauses or resumes a site (a lowercase hostname; it also covers subdomains).
   * With `until` (ms since epoch) the pause ends then; without it, it stays.
   * Resuming removes the hostname and any parent entry that covers it, so
   * "resume" always takes effect on the site the user is looking at.
   */
  setSitePaused(hostname: string, paused: boolean, until?: number): Promise<Config> {
    return this.#mutate((current) => {
      const covers = (entry: string): boolean => coversHost(entry, hostname);
      let sites = current.protection.pausedSites;
      const pauseUntil = { ...current.protection.pauseUntil };
      if (paused) {
        if (until !== undefined && (until <= this.#now() || until > this.#now() + MAX_PAUSE_MS)) {
          throw new Error('A temporary pause must end within 30 days.');
        }
        const existing = sites.find(covers);
        if (existing === undefined) {
          if (sites.length >= MAX_PAUSED_SITES)
            throw new Error(`At most ${MAX_PAUSED_SITES} sites can be paused.`);
          sites = [...sites, hostname].sort();
        }
        const entry = existing ?? hostname;
        if (until === undefined) delete pauseUntil[entry];
        else pauseUntil[entry] = until;
      } else {
        for (const entry of sites.filter(covers)) delete pauseUntil[entry];
        sites = sites.filter((entry) => !covers(entry));
      }
      return { ...current, protection: { ...current.protection, pausedSites: sites, pauseUntil } };
    });
  }

  /**
   * Ends temporary pauses that are due. Returns the earliest expiry still to
   * come (null when none), so the caller can schedule the next check.
   */
  async expirePauses(): Promise<number | null> {
    const { config: current, readOnly } = await this.load();
    const now = this.#now();
    const pauseUntil = current.protection.pauseUntil ?? {};
    const due = Object.keys(pauseUntil).filter((h) => (pauseUntil[h] ?? 0) <= now);
    if (due.length > 0 && !readOnly) {
      await this.#mutate((c) => {
        const left = { ...c.protection.pauseUntil };
        for (const h of due) delete left[h];
        return {
          ...c,
          protection: {
            ...c.protection,
            pausedSites: c.protection.pausedSites.filter((h) => !due.includes(h)),
            pauseUntil: left,
          },
        };
      });
    }
    const left = Object.entries(pauseUntil)
      .filter(([h]) => !due.includes(h))
      .map(([, t]) => t);
    return left.length > 0 ? Math.min(...left) : null;
  }

  /**
   * Changes one site's own settings. A site whose settings are all back to
   * the defaults is removed. Turning on the denylist ends a pause of that
   * exact site, and pausing a denied site is refused by the caller's UI.
   */
  setSitePolicy(host: string, patch: SitePolicyPatch): Promise<Config> {
    return this.#mutate((current) => {
      const sites = [...(current.protection.sites ?? [])];
      const i = sites.findIndex((p) => p.host === host);
      const before = i >= 0 ? sites[i]! : defaultSitePolicy(host);
      const { mode, ...rest } = patch;
      const next: SitePolicy = { ...before, ...stripUndefined(rest) };
      if (mode === null) delete next.mode;
      else if (mode !== undefined) next.mode = mode;
      if (i >= 0) sites.splice(i, 1);
      if (!isDefaultSitePolicy(next)) {
        if (sites.length >= MAX_SITE_POLICIES) {
          throw new Error(`At most ${MAX_SITE_POLICIES} sites can have their own settings.`);
        }
        sites.push(next);
        sites.sort((a, b) => (a.host < b.host ? -1 : a.host > b.host ? 1 : 0));
      }
      let { pausedSites, pauseUntil } = current.protection;
      if (next.deny && pausedSites.includes(host)) {
        pausedSites = pausedSites.filter((h) => h !== host);
        pauseUntil = { ...pauseUntil };
        delete pauseUntil[host];
      }
      return { ...current, protection: { ...current.protection, sites, pausedSites, pauseUntil } };
    });
  }

  /** Resets a site to the defaults: its own settings and its pause go (subdomain entries stay). */
  resetSite(host: string): Promise<Config> {
    return this.#mutate((current) => {
      const pauseUntil = { ...current.protection.pauseUntil };
      delete pauseUntil[host];
      return {
        ...current,
        protection: {
          ...current.protection,
          sites: (current.protection.sites ?? []).filter((p) => p.host !== host),
          pausedSites: current.protection.pausedSites.filter((h) => h !== host),
          pauseUntil,
        },
      };
    });
  }

  /** Any change to the configuration; the result is validated like every write. */
  transform(change: (current: Config) => Config): Promise<Config> {
    return this.#mutate(change);
  }

  /** List settings; the result is validated like every write. */
  updateLists(change: (lists: ListSettings) => ListSettings): Promise<Config> {
    return this.#mutate((current) => ({ ...current, lists: change(current.lists) }));
  }

  /**
   * A change made on the user's behalf in bulk (a settings import): the
   * current configuration is saved as a backup first, so it can be restored.
   */
  async changeWithBackup(
    change: (current: Config) => Config,
  ): Promise<{ config: Config; backupKey: string }> {
    const { config: current, readOnly } = await this.load();
    if (readOnly) throw new Error('Configuration is read-only: it was written by a newer version of NoAd.');
    const backupKey = await this.#serial(() => this.#backup(current));
    return { config: await this.#mutate(change), backupKey };
  }

  /** Saved configurations, newest first. */
  async backups(): Promise<{ key: string; savedAt: number }[]> {
    const out: { key: string; savedAt: number }[] = [];
    for (const key of await this.#area.keys()) {
      if (!key.startsWith(CONFIG_BACKUP_PREFIX)) continue;
      const stored = await this.#area.get<{ savedAt?: unknown }>(key);
      out.push({ key, savedAt: typeof stored?.savedAt === 'number' ? stored.savedAt : 0 });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  /**
   * Restores a saved configuration. It goes through the same migrations and
   * validation as stored data; the configuration it replaces is saved first.
   */
  async restoreBackup(key: string): Promise<Config> {
    if (!key.startsWith(CONFIG_BACKUP_PREFIX)) throw new Error('Not a configuration backup.');
    const stored = await this.#area.get<{ data?: unknown }>(key);
    if (!stored) throw new Error('That backup no longer exists.');
    const outcome = migrate(stored.data, this.#opts);
    if (outcome.status !== 'ok') {
      throw new Error(
        `That backup cannot be restored (${outcome.status === 'newer' ? 'newer version' : outcome.status}).`,
      );
    }
    const restored = outcome.value;
    return (await this.changeWithBackup(() => restored)).config;
  }

  /**
   * Replaces the configuration with one from a NoAd backup file. It goes
   * through the same migrations and validation as stored data; the current
   * configuration is saved as a backup first. `keep` carries over what the
   * file must not change (for example, onboarding state).
   */
  async importConfig(
    data: unknown,
    keep: (current: Config, imported: Config) => Config = (_c, i) => i,
  ): Promise<{ config: Config; backupKey: string }> {
    const outcome = migrate(data, this.#opts);
    if (outcome.status !== 'ok') {
      throw new Error(
        outcome.status === 'newer'
          ? 'The file was made by a newer version of NoAd.'
          : `The file has no valid NoAd settings${'reason' in outcome ? `: ${outcome.reason}` : '.'}`,
      );
    }
    const imported = outcome.value;
    return this.changeWithBackup((current) => keep(current, imported));
  }

  markOnboardingComplete(): Promise<Config> {
    return this.#mutate((current) => ({ ...current, onboarding: { completedAt: this.#now() } }));
  }

  async #mutate(change: (current: Config) => Config): Promise<Config> {
    const loaded = await this.load();
    return this.#serial(async () => {
      if (loaded.readOnly) {
        throw new Error('Configuration is read-only: it was written by a newer version of NoAd.');
      }
      const next = v.parse(this.#opts.schema, change(loaded.config));
      await this.#area.set(CONFIG_KEY, next);
      loaded.config = next;
      return next;
    });
  }

  async #backup(raw: unknown): Promise<string> {
    const key = `${CONFIG_BACKUP_PREFIX}${this.#now()}`;
    await this.#area.set(key, { savedAt: this.#now(), data: raw });
    const backups = (await this.#area.keys())
      .filter((k) => k.startsWith(CONFIG_BACKUP_PREFIX))
      .sort(
        (a, b) => Number(a.slice(CONFIG_BACKUP_PREFIX.length)) - Number(b.slice(CONFIG_BACKUP_PREFIX.length)),
      );
    for (const old of backups.slice(0, Math.max(0, backups.length - MAX_CONFIG_BACKUPS))) {
      await this.#area.remove(old);
    }
    return key;
  }

  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}

type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

function stripUndefined<T extends object>(obj: T | undefined): Defined<T> {
  if (obj === undefined) return {};
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)) as Defined<T>;
}
