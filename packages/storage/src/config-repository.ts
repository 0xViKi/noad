import * as v from 'valibot';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigV3Schema,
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
];
assertMigrationChain(CONFIG_MIGRATIONS, CONFIG_SCHEMA_VERSION);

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
      schema: opts.schema ?? ConfigV3Schema,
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
    }));
  }

  /** Global switch and mode. */
  updateProtection(patch: ProtectionPatch): Promise<Config> {
    return this.#mutate((current) => ({
      ...current,
      protection: { ...current.protection, ...stripUndefined(patch) },
    }));
  }

  /**
   * Pauses or resumes a site (a lowercase hostname; it also covers subdomains).
   * Resuming removes the hostname and any parent entry that covers it, so
   * "resume" always takes effect on the site the user is looking at.
   */
  setSitePaused(hostname: string, paused: boolean): Promise<Config> {
    return this.#mutate((current) => {
      const covers = (entry: string): boolean => hostname === entry || hostname.endsWith(`.${entry}`);
      let sites = current.protection.pausedSites;
      if (paused) {
        if (!sites.some(covers)) {
          if (sites.length >= MAX_PAUSED_SITES)
            throw new Error(`At most ${MAX_PAUSED_SITES} sites can be paused.`);
          sites = [...sites, hostname].sort();
        }
      } else {
        sites = sites.filter((entry) => !covers(entry));
      }
      return { ...current, protection: { ...current.protection, pausedSites: sites } };
    });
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
