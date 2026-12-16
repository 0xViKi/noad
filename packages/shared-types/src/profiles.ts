import * as v from 'valibot';
import {
  type Config,
  MAX_PROTECTION_PROFILES,
  MAX_SITE_PROFILES,
  ProfileNameSchema,
  type ProtectionProfile,
  type ProtectionSetup,
  ProtectionSetupSchema,
  type SiteProfile,
  SiteSettingsSchema,
} from './config.ts';

/** What the Profiles section shows. */
export interface ProfilesView {
  protection: ProtectionProfile[];
  /** The protection profile applied last. */
  active: string | null;
  /** True when the current setup differs from the active profile (changed since it was applied). */
  modified: boolean;
  /** The setup in force now. */
  current: ProtectionSetup;
  /** Site profiles, with the sites that use each. */
  site: (SiteProfile & { hosts: string[] })[];
}

/** The setup in force: what a protection profile saves and restores. */
export function currentSetup(config: Config): ProtectionSetup {
  return {
    mode: config.protection.mode,
    disabledLists: [...config.lists.disabled].sort(),
    customLists: config.lists.custom
      .filter((c) => c.enabled)
      .map((c) => c.id)
      .sort(),
    allowlistOnly: {
      enabled: config.protection.allowlistOnly?.enabled ?? false,
      hosts: [...(config.protection.allowlistOnly?.hosts ?? [])].sort(),
    },
  };
}

export function sameSetup(a: ProtectionSetup, b: ProtectionSetup): boolean {
  const norm = (s: ProtectionSetup) =>
    JSON.stringify([
      s.mode,
      [...s.disabledLists].sort(),
      [...s.customLists].sort(),
      s.allowlistOnly.enabled,
      [...s.allowlistOnly.hosts].sort(),
    ]);
  return norm(a) === norm(b);
}

export function profilesView(config: Config): ProfilesView {
  const current = currentSetup(config);
  const active = config.profiles.protection.find((p) => p.id === config.profiles.active) ?? null;
  return {
    protection: config.profiles.protection,
    active: active?.id ?? null,
    modified: active !== null && !sameSetup(active.setup, current),
    current,
    site: config.profiles.site.map((p) => ({
      ...p,
      hosts: (config.protection.sites ?? []).filter((s) => s.profile === p.id).map((s) => s.host),
    })),
  };
}

export const PROFILES_EXPORT_FORMAT = 'noad-profiles';

/** The export file: profiles without ids (new ones are made on import). */
export const ProfilesExportSchema = v.strictObject({
  format: v.literal(PROFILES_EXPORT_FORMAT),
  version: v.literal(1),
  exportedAt: v.optional(v.string()),
  protection: v.pipe(
    v.array(v.strictObject({ name: ProfileNameSchema, setup: ProtectionSetupSchema })),
    v.maxLength(MAX_PROTECTION_PROFILES),
  ),
  site: v.pipe(
    v.array(v.strictObject({ name: ProfileNameSchema, settings: SiteSettingsSchema })),
    v.maxLength(MAX_SITE_PROFILES),
  ),
});
export type ProfilesExport = v.InferOutput<typeof ProfilesExportSchema>;

export function profilesToJson(config: Config, now: Date): string {
  const out: ProfilesExport = {
    format: PROFILES_EXPORT_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    protection: config.profiles.protection.map(({ name, setup }) => ({ name, setup })),
    site: config.profiles.site.map(({ name, settings }) => ({ name, settings })),
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** Parses an export file; throws a readable error for anything else. At most 1 MiB. */
export function parseProfilesJson(text: string): ProfilesExport {
  if (text.length > 1024 * 1024) throw new Error('The file is too large for a profiles export.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The file is not JSON.');
  }
  const r = v.safeParse(ProfilesExportSchema, raw);
  if (!r.success) {
    const first = r.issues[0];
    throw new Error(
      `Not a NoAd profiles export (${first ? `${v.getDotPath(first) ?? 'file'}: ${first.message}` : 'invalid'}).`,
    );
  }
  return r.output;
}

/** A name not used yet: "Work", then "Work (2)"… */
export function uniqueName(name: string, taken: readonly string[]): string {
  const base = name.trim().slice(0, 54);
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) {
    const n = `${base} (${i})`;
    if (!taken.includes(n)) return n;
  }
}
