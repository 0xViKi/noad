import * as v from 'valibot';

/**
 * Persisted user configuration.
 *
 * Every change to this shape requires a new schema version and a migration in
 * `@noad/storage` (see `CONFIG_MIGRATIONS`). Never edit a released version's
 * schema in place.
 */
export const CONFIG_SCHEMA_VERSION = 1;

export const ThemePreference = v.picklist(['system', 'light', 'dark']);
export const UiMode = v.picklist(['simple', 'advanced']);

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

export type Config = v.InferOutput<typeof ConfigV1Schema>;
export type ThemePreference = v.InferOutput<typeof ThemePreference>;
export type UiMode = v.InferOutput<typeof UiMode>;

export function defaultConfig(): Config {
  return {
    schemaVersion: 1,
    onboarding: { completedAt: null },
    ui: { theme: 'system', mode: 'simple' },
    stats: { retentionDays: 30, perSiteBreakdown: false },
    storage: { budgetMB: 200 },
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
