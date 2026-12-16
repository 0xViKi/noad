import * as v from 'valibot';

/**
 * Persisted user configuration.
 *
 * Every change to this shape requires a new schema version and a migration in
 * `@noad/storage` (see `CONFIG_MIGRATIONS`). Never edit a released version's
 * schema in place.
 */
export const CONFIG_SCHEMA_VERSION = 3;

export const ThemePreference = v.picklist(['system', 'light', 'dark']);
export const UiMode = v.picklist(['simple', 'advanced']);

/** Protection strength (ADR-0010). Each mode adds lists to the one before. */
export const MODES = ['light', 'medium', 'strong', 'aggressive'] as const;
export const ProtectionMode = v.picklist(MODES);
export const DEFAULT_MODE = 'medium';
export const MAX_PAUSED_SITES = 1000;

/** Lowercase ASCII hostname (punycode), as the URL parser produces it. */
export const HostnameSchema = v.pipe(
  v.string(),
  v.maxLength(253),
  v.regex(/^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*|\[[0-9a-f:.]+\])$/),
);

export const ConfigV1Schema = v.strictObject({
  schemaVersion: v.literal(1),
  onboarding: v.strictObject({
    /** Set when the user finished or dismissed onboarding. Host access is *not* stored here: it is always read live from the permissions API. */
    completedAt: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
  }),
  ui: v.strictObject({
    theme: ThemePreference,
    mode: UiMode,
  }),
  stats: v.strictObject({
    retentionDays: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(365)),
    perSiteBreakdown: v.boolean(),
  }),
  storage: v.strictObject({
    /** Statistics/activity are pruned oldest-first when total usage exceeds this. */
    budgetMB: v.pipe(v.number(), v.integer(), v.minValue(10), v.maxValue(4096)),
  }),
});

export type ConfigV1 = v.InferOutput<typeof ConfigV1Schema>;

const ProtectionSchema = v.strictObject({
  /** Global switch (tier 0). */
  enabled: v.boolean(),
  mode: ProtectionMode,
  /** Sites where protection is paused (tier 0). A paused site also covers its subdomains. */
  pausedSites: v.pipe(v.array(HostnameSchema), v.maxLength(MAX_PAUSED_SITES)),
});

export const ConfigV2Schema = v.strictObject({
  ...ConfigV1Schema.entries,
  schemaVersion: v.literal(2),
  protection: ProtectionSchema,
});

export const MAX_CUSTOM_LISTS = 20;

/** Ids of catalogue lists (lowercase words joined by hyphens). */
export const ListIdSchema = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9-]{0,63}$/));

/** HTTPS, or plain HTTP to a loopback host (local list servers). No credentials in the URL. */
export const ListUrlSchema = v.pipe(
  v.string(),
  v.maxLength(2048),
  v.regex(/^(?:https:\/\/[^\s/@]+|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?)(?:\/[^\s]*)?$/),
);

export const CustomListSchema = v.strictObject({
  id: v.pipe(v.string(), v.regex(/^custom-[a-z0-9]{1,16}$/)),
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(120)),
  /** Download address; null for a list imported from a file. */
  url: v.nullable(ListUrlSchema),
  enabled: v.boolean(),
  addedAt: v.pipe(v.number(), v.integer(), v.minValue(0)),
});

const ListsSchema = v.strictObject({
  /** Check subscribed lists for updates on their schedule. */
  autoUpdate: v.boolean(),
  /** Catalogue lists the user turned off (they stay off in every mode). */
  disabled: v.pipe(v.array(ListIdSchema), v.maxLength(100)),
  /** Lists the user added: every mode uses them while enabled. */
  custom: v.pipe(v.array(CustomListSchema), v.maxLength(MAX_CUSTOM_LISTS)),
});

export const ConfigV3Schema = v.strictObject({
  ...ConfigV2Schema.entries,
  schemaVersion: v.literal(3),
  lists: ListsSchema,
});

export type Config = v.InferOutput<typeof ConfigV3Schema>;
export type CustomList = v.InferOutput<typeof CustomListSchema>;
export type ListSettings = v.InferOutput<typeof ListsSchema>;

export function defaultListSettings(): ListSettings {
  return { autoUpdate: true, disabled: [], custom: [] };
}
export type ProtectionMode = v.InferOutput<typeof ProtectionMode>;
export type ProtectionSettings = v.InferOutput<typeof ProtectionSchema>;
export type ThemePreference = v.InferOutput<typeof ThemePreference>;
export type UiMode = v.InferOutput<typeof UiMode>;

export function defaultConfig(): Config {
  return {
    schemaVersion: 3,
    onboarding: { completedAt: null },
    ui: { theme: 'system', mode: 'simple' },
    stats: { retentionDays: 30, perSiteBreakdown: false },
    storage: { budgetMB: 200 },
    protection: { enabled: true, mode: DEFAULT_MODE, pausedSites: [] },
    lists: defaultListSettings(),
  };
}

/** The subset of configuration the UI may change through `config.update`. */
export const ConfigPatchSchema = v.strictObject({
  ui: v.optional(v.partial(v.strictObject({ theme: ThemePreference, mode: UiMode }))),
  stats: v.optional(
    v.partial(
      v.strictObject({
        retentionDays: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(365)),
        perSiteBreakdown: v.boolean(),
      }),
    ),
  ),
  storage: v.optional(
    v.partial(
      v.strictObject({ budgetMB: v.pipe(v.number(), v.integer(), v.minValue(10), v.maxValue(4096)) }),
    ),
  ),
});
export type ConfigPatch = v.InferOutput<typeof ConfigPatchSchema>;

/** Changes to protection settings; paused sites change through `protection.pauseSite`. */
export const ProtectionPatchSchema = v.partial(
  v.strictObject({ enabled: v.boolean(), mode: ProtectionMode }),
);
export type ProtectionPatch = v.InferOutput<typeof ProtectionPatchSchema>;
