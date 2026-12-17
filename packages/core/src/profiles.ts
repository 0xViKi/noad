/**
 * Profiles (P5.5b).
 *
 *  - A protection profile saves the global setup (mode, lists, Allowlist-only)
 *    and restores it when the user applies it. It applies to every site.
 *  - A site profile is a named set of site settings. Sites that use it get its
 *    settings; changing the profile changes them all.
 */
import {
  type AllowlistOnly,
  type Config,
  MAX_PROTECTION_PROFILES,
  MAX_SITE_PROFILES,
  type ProfilesView,
  type SiteSettings,
  currentSetup,
  defaultSitePolicy,
  isDefaultSitePolicy,
  parseProfilesJson,
  profilesToJson,
  profilesView,
  uniqueName,
} from '@noad/shared-types';
import type { ConfigRepository } from '@noad/storage';

export interface ProfileServiceDeps {
  config: Pick<ConfigRepository, 'load' | 'transform' | 'changeWithBackup'>;
  /** Enforces the stored settings again. */
  sync(): Promise<void>;
  now?: () => number;
  /** Random id characters (tests). */
  random?: () => string;
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

export class ProfileService {
  readonly #d: ProfileServiceDeps;

  constructor(deps: ProfileServiceDeps) {
    this.#d = deps;
  }

  async view(): Promise<ProfilesView> {
    return profilesView((await this.#d.config.load()).config);
  }

  #id(prefix: 'p' | 's', taken: readonly { id: string }[]): string {
    for (;;) {
      const id = `${prefix}-${(this.#d.random ?? randomId)()}`;
      if (!taken.some((x) => x.id === id)) return id;
    }
  }

  async #change(
    change: (c: Config) => Config,
    enforce: boolean,
    restorePoint = false,
  ): Promise<ProfilesView> {
    // Bulk changes keep a restore point first (Dashboard → Import/Export).
    const next = restorePoint
      ? (await this.#d.config.changeWithBackup(change)).config
      : await this.#d.config.transform(change);
    if (enforce) await this.#d.sync();
    return profilesView(next);
  }

  /** Saves the current setup: as a new profile, or over `id`. It becomes the active one. */
  saveProtection(name: string, id?: string): Promise<ProfilesView> {
    return this.#change((c) => {
      const list = [...c.profiles.protection];
      const setup = currentSetup(c);
      if (id !== undefined) {
        const i = list.findIndex((p) => p.id === id);
        if (i < 0) throw new Error('That profile no longer exists.');
        list[i] = { ...list[i]!, setup };
        return { ...c, profiles: { ...c.profiles, protection: list, active: id } };
      }
      if (list.length >= MAX_PROTECTION_PROFILES) {
        throw new Error(`At most ${MAX_PROTECTION_PROFILES} protection profiles.`);
      }
      const newId = this.#id('p', list);
      list.push({
        id: newId,
        name: uniqueName(
          name,
          list.map((p) => p.name),
        ),
        setup,
      });
      return { ...c, profiles: { ...c.profiles, protection: list, active: newId } };
    }, false);
  }

  /** Restores a profile's setup. Custom lists it names that no longer exist are skipped. */
  applyProtection(id: string): Promise<ProfilesView> {
    return this.#change(
      (c) => {
        const p = c.profiles.protection.find((x) => x.id === id);
        if (!p) throw new Error('That profile no longer exists.');
        return {
          ...c,
          protection: {
            ...c.protection,
            mode: p.setup.mode,
            allowlistOnly: {
              enabled: p.setup.allowlistOnly.enabled,
              hosts: [...p.setup.allowlistOnly.hosts],
            },
          },
          lists: {
            ...c.lists,
            disabled: [...p.setup.disabledLists],
            custom: c.lists.custom.map((l) => ({ ...l, enabled: p.setup.customLists.includes(l.id) })),
          },
          profiles: { ...c.profiles, active: id },
        };
      },
      true,
      true,
    );
  }

  rename(id: string, name: string): Promise<ProfilesView> {
    return this.#change((c) => {
      const names = (xs: { id: string; name: string }[]) => xs.filter((x) => x.id !== id).map((x) => x.name);
      const renamed = <T extends { id: string; name: string }>(xs: T[]): T[] =>
        xs.map((x) => (x.id === id ? { ...x, name: uniqueName(name, names(xs)) } : x));
      if (![...c.profiles.protection, ...c.profiles.site].some((x) => x.id === id)) {
        throw new Error('That profile no longer exists.');
      }
      return {
        ...c,
        profiles: {
          ...c.profiles,
          protection: renamed(c.profiles.protection),
          site: renamed(c.profiles.site),
        },
      };
    }, false);
  }

  duplicate(id: string): Promise<ProfilesView> {
    return this.#change((c) => {
      const pp = c.profiles.protection.find((x) => x.id === id);
      if (pp) {
        if (c.profiles.protection.length >= MAX_PROTECTION_PROFILES) {
          throw new Error(`At most ${MAX_PROTECTION_PROFILES} protection profiles.`);
        }
        const copy = {
          id: this.#id('p', c.profiles.protection),
          name: uniqueName(
            `${pp.name} copy`,
            c.profiles.protection.map((p) => p.name),
          ),
          setup: structuredClone(pp.setup),
        };
        return { ...c, profiles: { ...c.profiles, protection: [...c.profiles.protection, copy] } };
      }
      const sp = c.profiles.site.find((x) => x.id === id);
      if (!sp) throw new Error('That profile no longer exists.');
      if (c.profiles.site.length >= MAX_SITE_PROFILES)
        throw new Error(`At most ${MAX_SITE_PROFILES} site profiles.`);
      const copy = {
        id: this.#id('s', c.profiles.site),
        name: uniqueName(
          `${sp.name} copy`,
          c.profiles.site.map((p) => p.name),
        ),
        settings: { ...sp.settings },
      };
      return { ...c, profiles: { ...c.profiles, site: [...c.profiles.site, copy] } };
    }, false);
  }

  /** Deletes a profile. Sites that used a site profile go back to their own settings. */
  remove(id: string): Promise<ProfilesView> {
    return this.#change(
      (c) => ({
        ...c,
        protection: {
          ...c.protection,
          sites: (c.protection.sites ?? [])
            .map((s) => {
              if (s.profile !== id) return s;
              const { profile: _gone, ...own } = s;
              return own;
            })
            .filter((s) => !isDefaultSitePolicy(s)),
        },
        profiles: {
          protection: c.profiles.protection.filter((p) => p.id !== id),
          active: c.profiles.active === id ? null : c.profiles.active,
          site: c.profiles.site.filter((p) => p.id !== id),
        },
      }),
      true,
    );
  }

  /** Creates a site profile, or changes the settings of `id` (every site using it follows). */
  saveSite(name: string, settings: SiteSettings, id?: string): Promise<ProfilesView> {
    return this.#change((c) => {
      const list = [...c.profiles.site];
      if (id !== undefined) {
        const i = list.findIndex((p) => p.id === id);
        if (i < 0) throw new Error('That profile no longer exists.');
        list[i] = { ...list[i]!, settings: { ...settings } };
      } else {
        if (list.length >= MAX_SITE_PROFILES) throw new Error(`At most ${MAX_SITE_PROFILES} site profiles.`);
        list.push({
          id: this.#id('s', list),
          name: uniqueName(
            name,
            list.map((p) => p.name),
          ),
          settings: { ...settings },
        });
      }
      return { ...c, profiles: { ...c.profiles, site: list } };
    }, id !== undefined);
  }

  /** Makes a site use a site profile (null: its own settings again). */
  assign(host: string, id: string | null): Promise<ProfilesView> {
    return this.#change((c) => {
      if (id !== null && !c.profiles.site.some((p) => p.id === id))
        throw new Error('That profile no longer exists.');
      const sites = [...(c.protection.sites ?? [])];
      const i = sites.findIndex((s) => s.host === host);
      const before = i >= 0 ? sites[i]! : defaultSitePolicy(host);
      const { profile: _old, ...own } = before;
      const next = id === null ? own : { ...own, profile: id };
      if (i >= 0) sites.splice(i, 1);
      if (!isDefaultSitePolicy(next)) {
        sites.push(next);
        sites.sort((a, b) => (a.host < b.host ? -1 : a.host > b.host ? 1 : 0));
      }
      return { ...c, protection: { ...c.protection, sites } };
    }, true);
  }

  async exportJson(): Promise<string> {
    return profilesToJson((await this.#d.config.load()).config, new Date((this.#d.now ?? Date.now)()));
  }

  /** Adds the profiles of an export file (new ids; names made unique). Applies nothing. */
  async importJson(text: string): Promise<ProfilesView & { imported: number }> {
    const file = parseProfilesJson(text);
    return await this.#change(
      (c) => {
        const protection = [...c.profiles.protection];
        const site = [...c.profiles.site];
        if (protection.length + file.protection.length > MAX_PROTECTION_PROFILES) {
          throw new Error(`At most ${MAX_PROTECTION_PROFILES} protection profiles: delete some first.`);
        }
        if (site.length + file.site.length > MAX_SITE_PROFILES) {
          throw new Error(`At most ${MAX_SITE_PROFILES} site profiles: delete some first.`);
        }
        for (const p of file.protection) {
          protection.push({
            id: this.#id('p', protection),
            name: uniqueName(
              p.name,
              protection.map((x) => x.name),
            ),
            setup: p.setup,
          });
        }
        for (const p of file.site) {
          site.push({
            id: this.#id('s', site),
            name: uniqueName(
              p.name,
              site.map((x) => x.name),
            ),
            settings: p.settings,
          });
        }
        return { ...c, profiles: { ...c.profiles, protection, site } };
      },
      false,
      true,
    ).then((view) => ({ ...view, imported: file.protection.length + file.site.length }));
  }

  /** Allowlist-only: on/off and the trusted hosts. */
  setAllowlistOnly(patch: Partial<AllowlistOnly>): Promise<Config> {
    return this.#d.config.transform((c) => {
      const cur = c.protection.allowlistOnly ?? { enabled: false, hosts: [] };
      const hosts = patch.hosts === undefined ? cur.hosts : [...new Set(patch.hosts)].sort();
      return {
        ...c,
        protection: { ...c.protection, allowlistOnly: { enabled: patch.enabled ?? cur.enabled, hosts } },
      };
    });
  }
}
