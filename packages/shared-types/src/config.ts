import { ANNOYANCE_KINDS, type AnnoyanceKind } from './hiding.ts';
import * as v from 'valibot';

/**
 * Persisted user configuration.
 *
 * Every change to this shape requires a new schema version and a migration in
 * `@noad/storage` (see `CONFIG_MIGRATIONS`). Never edit a released version's
 * schema in place.
 */
export const CONFIG_SCHEMA_VERSION = 22;

/** Themes up to version 15. */
export const ThemePreferenceV1 = v.picklist(['system', 'light', 'dark']);
/** Versions 16 to 21 also had a high-contrast theme. */
export const THEMES = ['system', 'light', 'dark'] as const;
export const ThemePreference = v.picklist(THEMES);
export const UiMode = v.picklist(['simple', 'advanced']);
/** How the popup and Overview show the protection mode (display only). */
export const MODE_PICKER_STYLES_V14 = ['chip', 'pips', 'cards'] as const;
const ModePickerStyleV14 = v.picklist(MODE_PICKER_STYLES_V14);
/** Version 16 adds three styles (Hex cells, Terminal, Threat ladder). */
export const MODE_PICKER_STYLES_V16 = [...MODE_PICKER_STYLES_V14, 'hexcells', 'terminal', 'ladder'] as const;
const ModePickerStyleV16 = v.picklist(MODE_PICKER_STYLES_V16);
/** Version 19: Hex chain replaces Hex cells; Terminal and Threat ladder are gone. */
export const MODE_PICKER_STYLES = [...MODE_PICKER_STYLES_V14, 'hexchain'] as const;
export const ModePickerStyle = v.picklist(MODE_PICKER_STYLES);
/** How the popup shows Site settings and Site broken? (display only). */
export const SITE_LAYOUTS = ['cards', 'tiles', 'chips'] as const;
export const SiteLayout = v.picklist(SITE_LAYOUTS);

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
    theme: ThemePreferenceV1,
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

const ProtectionSchemaV2 = v.strictObject({
  /** Global switch (tier 0). */
  enabled: v.boolean(),
  mode: ProtectionMode,
  /** Sites where protection is paused (tier 0). A paused site also covers its subdomains. */
  pausedSites: v.pipe(v.array(HostnameSchema), v.maxLength(MAX_PAUSED_SITES)),
});

export const ConfigV2Schema = v.strictObject({
  ...ConfigV1Schema.entries,
  schemaVersion: v.literal(2),
  protection: ProtectionSchemaV2,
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

export const MAX_SITE_POLICIES = 500;
/** Longest temporary pause: 30 days. */
export const MAX_PAUSE_MS = 30 * 24 * 60 * 60 * 1000;

/** What a site's own settings block (tier 2 of ARCHITECTURE §5.4). */
export const SITE_SWITCHES = ['scripts', 'images', 'frames', 'thirdParty'] as const;
export type SiteSwitch = (typeof SITE_SWITCHES)[number];

/**
 * One site's own settings. A policy covers the site and its subdomains; for a
 * page, the policy of the most specific listed site applies, whole.
 */
const SitePolicySchemaV4 = v.strictObject({
  host: HostnameSchema,
  /** Block every script (requests, and inline scripts by a page CSP). */
  scripts: v.boolean(),
  /** Block every image. */
  images: v.boolean(),
  /** Block every frame. */
  frames: v.boolean(),
  /** Block every request to another site (third-party). */
  thirdParty: v.boolean(),
  /** Cosmetic filtering (hiding, scriptlets) on this site. */
  cosmetic: v.boolean(),
  /** Denylist: block the site itself, wherever it is loaded. */
  deny: v.boolean(),
});

/** Id of a site profile (`s-` and 8 letters or digits) or protection profile (`p-`…). */
export const SiteProfileIdSchema = v.pipe(v.string(), v.regex(/^s-[a-z0-9]{8}$/));
export const ProtectionProfileIdSchema = v.pipe(v.string(), v.regex(/^p-[a-z0-9]{8}$/));

export const SitePolicySchema = v.strictObject({
  ...SitePolicySchemaV4.entries,
  /**
   * A site profile: while set, its settings replace the switches above (they
   * are kept for when the profile is removed). The denylist stays per site.
   */
  profile: v.optional(SiteProfileIdSchema),
  /**
   * The site's own protection mode; absent: the global mode. Fully applied by
   * the engine backends (Firefox, Chromium Full); on Chromium Standard only
   * to cosmetic filtering, scriptlets and the Aggressive-mode rules.
   */
  mode: v.optional(ProtectionMode),
});
export type SitePolicy = v.InferOutput<typeof SitePolicySchema>;

const ProtectionSchemaV4 = v.strictObject({
  ...ProtectionSchemaV2.entries,
  /** Expiry (ms since epoch) of paused sites that are paused for a time only. */
  pauseUntil: v.optional(
    v.pipe(
      v.record(HostnameSchema, v.pipe(v.number(), v.integer(), v.minValue(0))),
      v.check((r) => Object.keys(r).length <= MAX_PAUSED_SITES, 'Too many temporary pauses.'),
    ),
  ),
  /** Per-site settings (tier 2), sorted by host. */
  sites: v.optional(v.pipe(v.array(SitePolicySchemaV4), v.maxLength(MAX_SITE_POLICIES))),
});

export const ConfigV4Schema = v.strictObject({
  ...ConfigV3Schema.entries,
  schemaVersion: v.literal(4),
  protection: ProtectionSchemaV4,
});

export const MAX_TRUSTED_HOSTS = 1000;
export const MAX_PROTECTION_PROFILES = 20;
export const MAX_SITE_PROFILES = 50;
export const ProfileNameSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, 'A profile needs a name.'),
  v.maxLength(60, 'A profile name has at most 60 characters.'),
);

/**
 * Allowlist-only: every third-party request is blocked, except to trusted
 * hosts (and their subdomains). First-party requests follow the lists.
 */
export const AllowlistOnlySchema = v.strictObject({
  enabled: v.boolean(),
  hosts: v.pipe(v.array(HostnameSchema), v.maxLength(MAX_TRUSTED_HOSTS)),
});
export type AllowlistOnly = v.InferOutput<typeof AllowlistOnlySchema>;

const ProtectionSchemaV5 = v.strictObject({
  ...ProtectionSchemaV4.entries,
  sites: v.optional(v.pipe(v.array(SitePolicySchema), v.maxLength(MAX_SITE_POLICIES))),
  allowlistOnly: v.optional(AllowlistOnlySchema),
});

const ProtectionSchema = v.strictObject({
  ...ProtectionSchemaV5.entries,
  /**
   * CNAME uncloaking (Firefox only, opt-in): look up the canonical name of
   * request hosts and match it against the lists too.
   */
  cnameUncloak: v.optional(v.boolean()),
});

/** The switches a site profile sets. */
export const SiteSettingsSchema = v.strictObject({
  scripts: v.boolean(),
  images: v.boolean(),
  frames: v.boolean(),
  thirdParty: v.boolean(),
  cosmetic: v.boolean(),
});
export type SiteSettings = v.InferOutput<typeof SiteSettingsSchema>;

export const SiteProfileSchema = v.strictObject({
  id: SiteProfileIdSchema,
  name: ProfileNameSchema,
  settings: SiteSettingsSchema,
});
export type SiteProfile = v.InferOutput<typeof SiteProfileSchema>;

/** What a protection profile restores: the global setup. */
export const ProtectionSetupSchema = v.strictObject({
  mode: ProtectionMode,
  /** Catalogue lists turned off. */
  disabledLists: v.pipe(v.array(ListIdSchema), v.maxLength(100)),
  /** Custom lists turned on (others are turned off; unknown ids are ignored). */
  customLists: v.pipe(
    v.array(v.pipe(v.string(), v.regex(/^custom-[a-z0-9]{1,16}$/))),
    v.maxLength(MAX_CUSTOM_LISTS),
  ),
  allowlistOnly: AllowlistOnlySchema,
});
export type ProtectionSetup = v.InferOutput<typeof ProtectionSetupSchema>;

export const ProtectionProfileSchema = v.strictObject({
  id: ProtectionProfileIdSchema,
  name: ProfileNameSchema,
  setup: ProtectionSetupSchema,
});
export type ProtectionProfile = v.InferOutput<typeof ProtectionProfileSchema>;

const ProfilesSchema = v.strictObject({
  protection: v.pipe(v.array(ProtectionProfileSchema), v.maxLength(MAX_PROTECTION_PROFILES)),
  /** The protection profile applied last (null: none). */
  active: v.nullable(ProtectionProfileIdSchema),
  site: v.pipe(v.array(SiteProfileSchema), v.maxLength(MAX_SITE_PROFILES)),
});
export type ProfileSettings = v.InferOutput<typeof ProfilesSchema>;

export const ConfigV5Schema = v.strictObject({
  ...ConfigV4Schema.entries,
  schemaVersion: v.literal(5),
  protection: ProtectionSchemaV5,
  profiles: ProfilesSchema,
});

export const ConfigV6Schema = v.strictObject({
  ...ConfigV5Schema.entries,
  schemaVersion: v.literal(6),
  protection: ProtectionSchema,
});

/**
 * Page-level privacy guards (Phase 6). Both run in the page's own JavaScript
 * world, on every site NoAd has access to except paused ones.
 */
export const PrivacySettingsSchema = v.strictObject({
  /** Answer sites' notification-permission requests with "denied", without a prompt. */
  blockNotificationPrompts: v.boolean(),
  /**
   * Fingerprint guard: canvas readouts get per-page noise, the WebGL
   * renderer and device details are reported as common values. Partial.
   */
  fingerprintGuard: v.boolean(),
});
export type PrivacySettings = v.InferOutput<typeof PrivacySettingsSchema>;

export const ConfigV7Schema = v.strictObject({
  ...ConfigV6Schema.entries,
  schemaVersion: v.literal(7),
  privacy: PrivacySettingsSchema,
});

/** Reader view (Phase 7): reading preferences and per-site settings. */
export const READER_THEMES = [
  'auto',
  'light',
  'paper',
  'sepia',
  'dark',
  'oled',
  'contrast',
  'cyberpunk',
] as const;
export const READER_FONTS = ['serif', 'sans', 'mono', 'system'] as const;
export const READER_WIDTHS = ['narrow', 'medium', 'wide'] as const;
export const READER_IMAGES = ['full', 'small', 'none'] as const;
export const READER_FONT_SIZE = { min: 12, max: 32 } as const;
export const READER_LINE_HEIGHT = { min: 1.2, max: 2.4 } as const;
/** Focus mode: dim all but the block being read; `ruler` also marks the reading line. */
export const READER_FOCUS = ['off', 'dim', 'ruler'] as const;
export const READER_SPEECH_RATE = { min: 0.5, max: 2 } as const;
export const MAX_READER_SITES = 1000;

export const ReaderPrefsSchema = v.strictObject({
  theme: v.picklist(READER_THEMES),
  /** CSS pixels. */
  fontSize: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(READER_FONT_SIZE.min),
    v.maxValue(READER_FONT_SIZE.max),
  ),
  fontFamily: v.picklist(READER_FONTS),
  lineHeight: v.pipe(v.number(), v.minValue(READER_LINE_HEIGHT.min), v.maxValue(READER_LINE_HEIGHT.max)),
  width: v.picklist(READER_WIDTHS),
  /** `none` is the text-only view. */
  images: v.picklist(READER_IMAGES),
  /** Optional, so older settings and backups stay valid: `off` when absent. */
  focus: v.optional(v.picklist(READER_FOCUS)),
  /** Read aloud speed, 1 when absent. */
  speechRate: v.optional(
    v.pipe(v.number(), v.minValue(READER_SPEECH_RATE.min), v.maxValue(READER_SPEECH_RATE.max)),
  ),
  /** Read aloud: the name of a voice on this computer; the browser's default when absent. */
  speechVoice: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
});
export type ReaderPrefs = v.InferOutput<typeof ReaderPrefsSchema>;
export const ReaderPrefsPatchSchema = v.partial(ReaderPrefsSchema);
export type ReaderPrefsPatch = v.InferOutput<typeof ReaderPrefsPatchSchema>;

/** A CSS selector for the article element on one site (checked again in the page). */
export const ReaderSelectorSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(500));

export const ReaderSiteSchema = v.strictObject({
  host: HostnameSchema,
  /** Open Reader view by itself on article pages of this site. */
  auto: v.boolean(),
  selector: v.optional(ReaderSelectorSchema),
  /** Preferences for this site only (over the defaults). */
  prefs: v.optional(ReaderPrefsPatchSchema),
});
export type ReaderSite = v.InferOutput<typeof ReaderSiteSchema>;

export const ReaderSettingsSchema = v.strictObject({
  defaults: ReaderPrefsSchema,
  sites: v.pipe(v.array(ReaderSiteSchema), v.maxLength(MAX_READER_SITES)),
});
export type ReaderSettings = v.InferOutput<typeof ReaderSettingsSchema>;

export const ConfigV8Schema = v.strictObject({
  ...ConfigV7Schema.entries,
  schemaVersion: v.literal(8),
  reader: ReaderSettingsSchema,
});

/**
 * System notifications (optional `notifications` permission). Ordinary blocks
 * never notify; these are the only kinds that may.
 */
export const NotificationPrefsSchema = v.strictObject({
  /** Risky downloads and other security warnings. */
  security: v.boolean(),
  /** Filter-list updates that failed or were held for review. */
  listFailures: v.boolean(),
});
export type NotificationPrefs = v.InferOutput<typeof NotificationPrefsSchema>;

export function defaultNotificationPrefs(): NotificationPrefs {
  return { security: true, listFailures: true };
}

export const ConfigV9Schema = v.strictObject({
  ...ConfigV8Schema.entries,
  schemaVersion: v.literal(9),
  notifications: NotificationPrefsSchema,
});

/**
 * Opt-in local list recommendations. When on, NoAd counts (on this device only)
 * pages with a cookie-consent banner and page languages, and suggests lists
 * that fit. Off by default; turning it off deletes the counts.
 */
export const RecommendationPrefsSchema = v.strictObject({ enabled: v.boolean() });

export const ConfigV10Schema = v.strictObject({
  ...ConfigV9Schema.entries,
  schemaVersion: v.literal(10),
  recommendations: RecommendationPrefsSchema,
});

/** Version 11 changes no shape: the stored "system" theme became "dark" (the new default). */
export const ConfigV11Schema = v.strictObject({
  ...ConfigV10Schema.entries,
  schemaVersion: v.literal(11),
});

/** NoAd's session-recorder block list (generated; see @noad/catalog). */
export const SESSION_RECORDER_LIST_ID = 'noad-session-recorders';

/** HaGeZi's Multi PRO (catalogue): optional, off until the user turns it on. */
export const HAGEZI_PRO_LIST_ID = 'hagezi-pro';

/** Lists that are off in a new install (in `lists.disabled`) until the user turns them on. */
export const DEFAULT_OFF_LISTS: readonly string[] = [SESSION_RECORDER_LIST_ID, HAGEZI_PRO_LIST_ID];

/** What NoAd does about session-recording scripts (P8). */
export const SESSION_RECORDER_MODES = ['off', 'warn', 'block'] as const;

/** A host name kept by "Forget a site" (registrable domain, lower case). */
const KeepHost = v.pipe(v.string(), v.regex(/^[a-z0-9.-]{1,253}$/));

/** Forget a site (P5): delete a site's cookies and storage. */
export const ForgetSettingsSchema = v.strictObject({
  /** Delete when the site's last tab closes. Needs the optional cookies and browsingData permissions. */
  onClose: v.boolean(),
  /** Sites never forgotten automatically. */
  keep: v.pipe(v.array(KeepHost), v.maxLength(1000)),
});

/** Version 12: the privacy and security additions (page guards, warnings, HTTPS, forgetting). */
export const PrivacySettingsV12Schema = v.strictObject({
  ...PrivacySettingsSchema.entries,
  /** More fingerprint signals: audio, screen size, the local-font list (P7). Partial; time zone is not changed. */
  fingerprintStrong: v.boolean(),
  /** Scam-page guard: back-button traps, endless leave-page dialogs, forced full screen, window loops (S1). */
  scamGuard: v.boolean(),
  /** Clipboard guard: no clipboard writes without a click or key press; crypto-address swaps (S2). */
  clipboardGuard: v.boolean(),
  /** Remove tracking parameters from links you copy (P6). */
  cleanCopiedLinks: v.boolean(),
  /** Session-recording scripts (Hotjar, FullStory…): off, warn, or block (P8). */
  sessionRecorders: v.picklist(SESSION_RECORDER_MODES),
  /** Warn before you type a password on a site that is new to you or looks like a known one (S6). */
  passwordWarning: v.boolean(),
  /** Load http pages over https; after a failure, offer to go on over http (S4). */
  httpsUpgrade: v.boolean(),
  forget: ForgetSettingsSchema,
});
export type PrivacySettingsV12 = v.InferOutput<typeof PrivacySettingsV12Schema>;

export const ConfigV12Schema = v.strictObject({
  ...ConfigV11Schema.entries,
  schemaVersion: v.literal(12),
  privacy: PrivacySettingsV12Schema,
});

/** A site's annoyance switches (Popup → Hide). */
export const AnnoyanceSiteSchema = v.strictObject({
  host: HostnameSchema,
  kinds: v.pipe(v.array(v.picklist(ANNOYANCE_KINDS)), v.minLength(1), v.maxLength(ANNOYANCE_KINDS.length)),
});
export type AnnoyanceSite = v.InferOutput<typeof AnnoyanceSiteSchema>;

/** Hiding elements: per-site annoyance kinds. */
export const HidingSettingsSchema = v.strictObject({
  annoyances: v.pipe(v.array(AnnoyanceSiteSchema), v.maxLength(5000)),
});

/** Version 13: per-site annoyance kinds (sticky bars, floating video, sign-up pop-ups, chat widgets). */
export const ConfigV13Schema = v.strictObject({
  ...ConfigV12Schema.entries,
  schemaVersion: v.literal(13),
  hiding: HidingSettingsSchema,
});

/** Version 14: two display settings (mode picker style, site controls layout). */
export const UiSettingsV14Schema = v.strictObject({
  theme: ThemePreferenceV1,
  mode: UiMode,
  modePicker: ModePickerStyleV14,
  siteLayout: SiteLayout,
});

export const ConfigV14Schema = v.strictObject({
  ...ConfigV13Schema.entries,
  schemaVersion: v.literal(14),
  ui: UiSettingsV14Schema,
});

/** Version 15: new optional catalogue lists start off (no shape change). */
export const ConfigV15Schema = v.strictObject({
  ...ConfigV14Schema.entries,
  schemaVersion: v.literal(15),
});

/** Display choices added in version 16 (Dashboard → Appearance). */
export const ACCENTS_V16 = ['volt', 'cyan', 'magenta', 'lime', 'amber', 'violet'] as const;
export const FONT_CHOICES_V16 = ['grotesk', 'orbitron', 'chakra', 'oxanium', 'audiowide'] as const;
export const SHAPES_V16 = ['rectangle', 'chamfer', 'chamfer2', 'hud', 'neon', 'circuit'] as const;
/** Version 19 choices (3.7.0): seven accents, three fonts, four shapes, three switch styles. */
export const ACCENTS = ['lime', 'cyan', 'magenta', 'violet', 'solar', 'plasma', 'ember'] as const;
export const FONT_CHOICES = ['grotesk', 'rajdhani', 'exo'] as const;
export const SHAPES = ['neon', 'notch', 'frame', 'rail'] as const;
export const SWITCH_STYLES = ['segmented', 'pill', 'rocker'] as const;
export type SwitchStyle = (typeof SWITCH_STYLES)[number];
/** Version 16 to 20 looks of the big power button. */
export const POWER_STYLES_V16 = ['hex', 'reactor', 'keycap', 'slide', 'dial'] as const;
/** Version 21: six animated looks (Hex ring is the default). */
export const POWER_STYLES = ['hex', 'reactor', 'swarm', 'shield', 'stargate', 'sunrise'] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;
/** Full: all motion, unless the system asks for reduced motion. Reduced: no movement, short fades only. Off: none. */
export const MOTIONS = ['full', 'reduced', 'off'] as const;
export const NUMBER_STYLES = ['full', 'short'] as const;
export const POPUP_TEXT_SIZES = ['small', 'medium', 'large'] as const;
export const POPUP_WIDTHS = [380, 460] as const;
export const POPUP_STARTS_V16 = ['site', 'hide', 'stats', 'security'] as const;
/** The first Advanced view; `last` is the one used last (version 18). The stored value `stats` is the Page view. */
export const POPUP_STARTS = [...POPUP_STARTS_V16, 'last'] as const;
/** The two popup views (version 18): Simple (three switches and quick tools) and Advanced (Site, Hide, Page, Security). */
export const POPUP_VIEWS = ['simple', 'advanced'] as const;
export type PopupView = (typeof POPUP_VIEWS)[number];
/** Which view the popup opens in: the one used last, or always one of them. */
export const POPUP_OPENS = ['last', 'simple', 'advanced'] as const;
/** The popup's fixed size in CSS px at Medium text (480 px high since 3.6.0); Small and Large text scale it. */
export const POPUP_SIZE = { width: 460, height: 480 } as const;
export const DASHBOARD_STARTS = ['overview', 'last'] as const;

/** Dashboard animations, one choice each (Appearance → Dashboard → Motion). The first is the default. */
export const MOTION_FX = {
  section: ['rise', 'slide', 'blur', 'scan', 'glitch', 'none'],
  panels: ['stagger', 'scale', 'boot', 'none'],
  nav: ['slide', 'trail', 'jump'],
  numbers: ['count', 'roll', 'decode', 'static'],
  charts: ['grow', 'static'],
  hover: ['glow', 'lift', 'sweep', 'brackets', 'none'],
  power: ['fade', 'crt', 'surge', 'glitch', 'reactor', 'scan', 'blackout', 'instant'],
  theme: ['fade', 'circle', 'instant'],
  feed: ['slide', 'type', 'none'],
  loading: ['nothing', 'shimmer', 'scan'],
  ambient: ['still', 'drift', 'sweep'],
  toggles: ['slide', 'instant'],
} as const;
export type MotionFxKey = keyof typeof MOTION_FX;
export const MotionFxSchema = v.strictObject({
  section: v.picklist(MOTION_FX.section),
  panels: v.picklist(MOTION_FX.panels),
  nav: v.picklist(MOTION_FX.nav),
  numbers: v.picklist(MOTION_FX.numbers),
  charts: v.picklist(MOTION_FX.charts),
  hover: v.picklist(MOTION_FX.hover),
  power: v.picklist(MOTION_FX.power),
  theme: v.picklist(MOTION_FX.theme),
  feed: v.picklist(MOTION_FX.feed),
  loading: v.picklist(MOTION_FX.loading),
  ambient: v.picklist(MOTION_FX.ambient),
  toggles: v.picklist(MOTION_FX.toggles),
});
export type MotionFx = v.InferOutput<typeof MotionFxSchema>;

export const UiSettingsV16Schema = v.strictObject({
  ...UiSettingsV14Schema.entries,
  theme: ThemePreference,
  modePicker: ModePickerStyleV16,
  /** Colour of active tabs, main buttons, the selected mode, the toolbar badge and other highlights. */
  accent: v.picklist(ACCENTS_V16),
  /** Font of headings, numbers, tabs and buttons (body text stays Inter). */
  font: v.picklist(FONT_CHOICES_V16),
  /** Outline of panels, cards, tiles and buttons (dashboard and popup). */
  shape: v.picklist(SHAPES_V16),
  /** The "NoAd on all sites" switch in Overview. */
  powerStyle: v.picklist(POWER_STYLES_V16),
  /** Dashboard spacing. */
  density: v.picklist(DENSITIES),
  /** Animation level; `motionFx` chooses each dashboard animation. */
  motion: v.picklist(MOTIONS),
  motionFx: MotionFxSchema,
  /** 1,284 or 1.3k. */
  numbers: v.picklist(NUMBER_STYLES),
  /** Popup text and control size. */
  popupText: v.picklist(POPUP_TEXT_SIZES),
  popupWidth: v.picklist(POPUP_WIDTHS),
  /** The popup tab shown first. */
  popupStart: v.picklist(POPUP_STARTS_V16),
  /** The dashboard section shown first: Overview, or the one open last. */
  dashboardStart: v.picklist(DASHBOARD_STARTS),
  /** The faint background grid. */
  grid: v.boolean(),
});
export type UiSettingsV16 = v.InferOutput<typeof UiSettingsV16Schema>;

/**
 * Version 18: the popup has one size (460 × 380 at Medium text) and one
 * layout, with a Simple and an Advanced view. `siteLayout` and `popupWidth`
 * are gone; `popupView` is the view used last.
 */
export const UiSettingsV18Schema = v.strictObject({
  ...v.omit(UiSettingsV16Schema, ['siteLayout', 'popupWidth']).entries,
  /** The first Advanced view. */
  popupStart: v.picklist(POPUP_STARTS),
  /** The popup view used last (the Simple / Advanced switch). */
  popupView: v.picklist(POPUP_VIEWS),
  /** The view the popup opens in. */
  popupOpens: v.picklist(POPUP_OPENS),
});

/**
 * Version 19 (3.7.0): fewer, newer display choices. One motion level replaces
 * the per-animation choices (`motionFx` is gone); `switchStyle` picks the look
 * of every on/off switch.
 */
export const UiSettingsV19Schema = v.strictObject({
  ...v.omit(UiSettingsV18Schema, ['motionFx']).entries,
  modePicker: ModePickerStyle,
  accent: v.picklist(ACCENTS),
  font: v.picklist(FONT_CHOICES),
  /** Outline of panels, cards, tiles and buttons (dashboard, popup, Snooze and Banish bars). */
  shape: v.picklist(SHAPES),
  /** The look of every on/off switch. */
  switchStyle: v.picklist(SWITCH_STYLES),
});

/** The in-page pop-up notice: a card with everything on it, or one slim line that opens under the pointer. */
export const NOTICE_STYLES = ['card', 'slim'] as const;
export type NoticeStyle = (typeof NOTICE_STYLES)[number];

/** Version 20 (4.0.0): the look of the pop-up notice; the popup opens on the view used last. */
export const UiSettingsV20Schema = v.strictObject({
  ...UiSettingsV19Schema.entries,
  notice: v.picklist(NOTICE_STYLES),
});

/** Version 21 (4.0.1): six animated power button looks. */
export const UiSettingsSchema = v.strictObject({
  ...UiSettingsV20Schema.entries,
  powerStyle: v.picklist(POWER_STYLES),
});
export type UiSettings = v.InferOutput<typeof UiSettingsSchema>;

/** When NoAd turns itself back on after "off on all sites" (version 16). */
export const OffUntilSchema = v.union([v.pipe(v.number(), v.integer(), v.minValue(0)), v.literal('restart')]);

const ProtectionSchemaV16 = v.strictObject({
  ...ProtectionSchema.entries,
  /**
   * Set while NoAd is off for a time: the time (ms since epoch) it turns on
   * again, or `restart` (the next browser start). Absent: off until turned on.
   */
  offUntil: v.optional(OffUntilSchema),
});

/** Version 16: more display settings, a high-contrast theme and a timed "off on all sites". */
export const ConfigV16Schema = v.strictObject({
  ...ConfigV15Schema.entries,
  schemaVersion: v.literal(16),
  ui: UiSettingsV16Schema,
  protection: ProtectionSchemaV16,
});

/**
 * A site's pop-up policy (Popup → Site): `block` closes every new tab or
 * window its pages open; `allow` turns pop-up blocking off there (filters and
 * the pop-up guard). Sites not listed follow the filters and the guard.
 */
export const POPUP_POLICIES = ['block', 'allow'] as const;
export type PopupPolicy = (typeof POPUP_POLICIES)[number];
export const PopupSiteSchema = v.strictObject({ host: HostnameSchema, policy: v.picklist(POPUP_POLICIES) });
export type PopupSite = v.InferOutput<typeof PopupSiteSchema>;

export const HidingSettingsV17Schema = v.strictObject({
  ...HidingSettingsSchema.entries,
  popups: v.pipe(v.array(PopupSiteSchema), v.maxLength(5000)),
});

export const NotificationPrefsV17Schema = v.strictObject({
  ...NotificationPrefsSchema.entries,
  /** A notice in the page when NoAd blocks a pop-up, with the reason. */
  popups: v.boolean(),
});

/** Version 17: per-site pop-up policy and the blocked pop-up notice. */
export const ConfigV17Schema = v.strictObject({
  ...ConfigV16Schema.entries,
  schemaVersion: v.literal(17),
  hiding: HidingSettingsV17Schema,
  notifications: NotificationPrefsV17Schema,
});

/** Version 18: the popup's Simple and Advanced views; one popup size and layout. */
export const ConfigV18Schema = v.strictObject({
  ...ConfigV17Schema.entries,
  schemaVersion: v.literal(18),
  ui: UiSettingsV18Schema,
});

/** Version 19: the 3.7.0 display choices (see `UiSettingsSchema`). */
export const ConfigV19Schema = v.strictObject({
  ...ConfigV18Schema.entries,
  schemaVersion: v.literal(19),
  ui: UiSettingsV19Schema,
});

/** The short tours; `true` once the user saw (or skipped) one. */
export const ToursSchema = v.strictObject({
  popup: v.boolean(),
  /** The dashboard after the first setup. */
  dashboard: v.boolean(),
  /** The Advanced sections, the first time Advanced is turned on. */
  advanced: v.boolean(),
});
export type Tours = v.InferOutput<typeof ToursSchema>;

/** Version 20: the pop-up notice style and the tours. */
export const ConfigV20Schema = v.strictObject({
  ...ConfigV19Schema.entries,
  schemaVersion: v.literal(20),
  ui: UiSettingsV20Schema,
  tours: ToursSchema,
});

/** Version 21: the new power button looks (see `UiSettingsSchema`). */
export const ConfigV21Schema = v.strictObject({
  ...ConfigV20Schema.entries,
  schemaVersion: v.literal(21),
  ui: UiSettingsSchema,
});

export const NotificationPrefsV22Schema = v.strictObject({
  ...NotificationPrefsV17Schema.entries,
  /** Popup → Messages. Off: no bell, and nothing is kept. */
  messages: v.boolean(),
  /** The popup opens by itself on a blocked page no notice can be shown for (private windows). */
  openPopup: v.boolean(),
});

/** Version 22 (4.0.5): the Messages settings; the high-contrast theme is gone. */
export const ConfigV22Schema = v.strictObject({
  ...ConfigV21Schema.entries,
  schemaVersion: v.literal(22),
  notifications: NotificationPrefsV22Schema,
});
/** The current configuration schema. */
export const ConfigSchema = ConfigV22Schema;

export type Config = v.InferOutput<typeof ConfigV22Schema>;

/** Version 18 → 19: each removed display choice becomes the nearest kept one. */
export const UI_V19_REPLACEMENTS = {
  accent: { volt: 'solar', amber: 'ember' },
  font: { orbitron: 'grotesk', chakra: 'grotesk', oxanium: 'grotesk', audiowide: 'grotesk' },
  shape: { rectangle: 'neon', circuit: 'neon', chamfer: 'notch', chamfer2: 'notch', hud: 'frame' },
  modePicker: { hexcells: 'hexchain', terminal: 'chip', ladder: 'chip' },
} as const satisfies Record<string, Record<string, string>>;

/** The pop-up policy of `hostname` (the most specific listed site), or null. */
export function popupPolicyFor(sites: readonly PopupSite[], hostname: string): PopupPolicy | null {
  let best: PopupSite | null = null;
  for (const s of sites)
    if (coversHost(s.host, hostname) && (best === null || s.host.length > best.host.length)) best = s;
  return best ? best.policy : null;
}

/** The annoyance kinds hidden on `hostname` (the most specific listed site). */
export function annoyancesFor(sites: readonly AnnoyanceSite[], hostname: string): AnnoyanceKind[] {
  let best: AnnoyanceSite | null = null;
  for (const s of sites)
    if (coversHost(s.host, hostname) && (best === null || s.host.length > best.host.length)) best = s;
  return best ? [...best.kinds] : [];
}

export function defaultReaderPrefs(): ReaderPrefs {
  return {
    theme: 'auto',
    fontSize: 19,
    fontFamily: 'serif',
    lineHeight: 1.6,
    width: 'medium',
    images: 'full',
  };
}

export function defaultReaderSettings(): ReaderSettings {
  return { defaults: defaultReaderPrefs(), sites: [] };
}

/** The reader settings entry that covers `hostname` (most specific listed site). */
export function readerSiteFor(sites: readonly ReaderSite[], hostname: string): ReaderSite | null {
  let best: ReaderSite | null = null;
  for (const s of sites)
    if (coversHost(s.host, hostname) && (best === null || s.host.length > best.host.length)) best = s;
  return best;
}

/** True if a reader site entry changes nothing (it can be dropped). */
export function isDefaultReaderSite(s: ReaderSite): boolean {
  return !s.auto && s.selector === undefined && (s.prefs === undefined || Object.keys(s.prefs).length === 0);
}

export function defaultPrivacySettings(): PrivacySettingsV12 {
  return {
    blockNotificationPrompts: false,
    fingerprintGuard: false,
    ...defaultPrivacyV12Additions(),
  };
}

/** The settings version 12 adds, at their defaults (also the 11 → 12 migration). */
export function defaultPrivacyV12Additions(): Omit<PrivacySettingsV12, keyof PrivacySettings> {
  return {
    fingerprintStrong: false,
    scamGuard: true,
    clipboardGuard: true,
    cleanCopiedLinks: true,
    sessionRecorders: 'warn',
    passwordWarning: true,
    httpsUpgrade: false,
    forget: { onClose: false, keep: [] },
  };
}

/** Changes to the privacy guards, through `privacy.update`. */
export const PrivacyPatchSchema = v.partial(PrivacySettingsV12Schema);
export type PrivacyPatch = v.InferOutput<typeof PrivacyPatchSchema>;

export function defaultProfiles(): ProfileSettings {
  return { protection: [], active: null, site: [] };
}
export type CustomList = v.InferOutput<typeof CustomListSchema>;
export type ListSettings = v.InferOutput<typeof ListsSchema>;

export function defaultListSettings(): ListSettings {
  // Opt-in lists: session recorders (Dashboard → Privacy → Session recorders: Block) and HaGeZi Multi PRO (Lists).
  return { autoUpdate: true, disabled: [...DEFAULT_OFF_LISTS], custom: [] };
}
export type ProtectionMode = v.InferOutput<typeof ProtectionMode>;
export type ProtectionSettings = v.InferOutput<typeof ProtectionSchemaV16>;
export type ThemePreference = v.InferOutput<typeof ThemePreference>;
export type UiMode = v.InferOutput<typeof UiMode>;
export type ModePickerStyle = v.InferOutput<typeof ModePickerStyle>;
export type SiteLayout = v.InferOutput<typeof SiteLayout>;
export type PowerStyle = (typeof POWER_STYLES)[number];

export function defaultMotionFx(): MotionFx {
  const out = {} as Record<MotionFxKey, string>;
  for (const k of Object.keys(MOTION_FX) as MotionFxKey[]) out[k] = MOTION_FX[k][0];
  return out as MotionFx;
}

/** Display settings version 16 adds, at their defaults (also the 15 → 16 migration). */
export function defaultUiV16Additions(): Omit<UiSettingsV16, 'theme' | 'mode' | 'modePicker' | 'siteLayout'> {
  // Version 16 values; the 18 → 19 migration maps them to the current choices.
  return {
    accent: 'lime',
    font: 'grotesk',
    shape: 'neon',
    powerStyle: 'hex',
    density: 'comfortable',
    motion: 'full',
    motionFx: defaultMotionFx(),
    numbers: 'full',
    popupText: 'medium',
    popupWidth: 380,
    popupStart: 'site',
    dashboardStart: 'overview',
    grid: true,
  };
}

export function defaultUiSettings(): UiSettings {
  const { popupWidth: _width, motionFx: _fx, ...v16 } = defaultUiV16Additions();
  return {
    theme: 'dark',
    mode: 'simple',
    modePicker: 'chip',
    ...v16,
    accent: 'lime',
    font: 'grotesk',
    shape: 'neon',
    powerStyle: 'hex',
    popupView: 'simple',
    popupOpens: 'last',
    popupStart: 'last',
    switchStyle: 'segmented',
    notice: 'card',
  };
}

export function defaultConfig(): Config {
  return {
    schemaVersion: 22,
    onboarding: { completedAt: null },
    ui: defaultUiSettings(),
    stats: { retentionDays: 30, perSiteBreakdown: false },
    storage: { budgetMB: 200 },
    protection: {
      enabled: true,
      mode: DEFAULT_MODE,
      pausedSites: [],
      pauseUntil: {},
      sites: [],
      allowlistOnly: { enabled: false, hosts: [] },
      cnameUncloak: false,
    },
    lists: defaultListSettings(),
    profiles: defaultProfiles(),
    privacy: defaultPrivacySettings(),
    hiding: { annoyances: [], popups: [] },
    reader: defaultReaderSettings(),
    notifications: { ...defaultNotificationPrefs(), popups: true, messages: true, openPopup: true },
    recommendations: { enabled: false },
    tours: { popup: false, dashboard: false, advanced: false },
  };
}

/** The subset of configuration the UI may change through `config.update`. */
export const ConfigPatchSchema = v.strictObject({
  ui: v.optional(v.partial(UiSettingsSchema)),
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
  notifications: v.optional(v.partial(NotificationPrefsV22Schema)),
  recommendations: v.optional(v.partial(RecommendationPrefsSchema)),
  tours: v.optional(v.partial(ToursSchema)),
});
export type ConfigPatch = v.InferOutput<typeof ConfigPatchSchema>;

/** Changes to protection settings; paused sites change through `protection.pauseSite`. */
export const ProtectionPatchSchema = v.partial(
  v.strictObject({
    enabled: v.boolean(),
    mode: ProtectionMode,
    cnameUncloak: v.boolean(),
    /**
     * With `enabled: false` only: turn on again after this many minutes (1 to
     * 1440), or at the next browser start (`restart`). Absent: until turned on.
     */
    resumeAfter: v.union([
      v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1440)),
      v.literal('restart'),
    ]),
  }),
);
export type ProtectionPatch = v.InferOutput<typeof ProtectionPatchSchema>;

/** A site's settings with nothing changed. */
export function defaultSitePolicy(host: string): SitePolicy {
  return {
    host,
    scripts: false,
    images: false,
    frames: false,
    thirdParty: false,
    cosmetic: true,
    deny: false,
  };
}

/** Changes to one site's settings, through `sites.set`. */
export const SitePolicyPatchSchema = v.partial(
  v.strictObject({
    scripts: v.boolean(),
    images: v.boolean(),
    frames: v.boolean(),
    thirdParty: v.boolean(),
    cosmetic: v.boolean(),
    deny: v.boolean(),
    /** Null: follow the global mode again. */
    mode: v.nullable(ProtectionMode),
  }),
);
export type SitePolicyPatch = v.InferOutput<typeof SitePolicyPatchSchema>;

/** True if `hostname` is `site` or one of its subdomains. */
export function coversHost(site: string, hostname: string): boolean {
  return hostname === site || hostname.endsWith(`.${site}`);
}

/** The policy that applies to pages on `hostname`: the most specific listed site's. */
export function sitePolicyFor(sites: readonly SitePolicy[] | undefined, hostname: string): SitePolicy | null {
  let best: SitePolicy | null = null;
  for (const p of sites ?? []) {
    if (coversHost(p.host, hostname) && (best === null || p.host.length > best.host.length)) best = p;
  }
  return best;
}

/** True if a policy changes nothing (it can be dropped). */
export function isDefaultSitePolicy(p: SitePolicy): boolean {
  return (
    !p.scripts &&
    !p.images &&
    !p.frames &&
    !p.thirdParty &&
    p.cosmetic &&
    !p.deny &&
    p.profile === undefined &&
    p.mode === undefined
  );
}

const MODE_RANK = new Map<ProtectionMode, number>(MODES.map((m, i) => [m, i]));

/** The protection mode for pages on `hostname`: its site's own, else the global one. */
export function modeForSite(
  settings: { mode: ProtectionMode; sites?: readonly SitePolicy[] | undefined },
  hostname: string | null,
): ProtectionMode {
  if (hostname === null) return settings.mode;
  return sitePolicyFor(settings.sites, hostname)?.mode ?? settings.mode;
}

/** The weakest mode in use: the global one or any site's. */
export function lowestMode(settings: {
  mode: ProtectionMode;
  sites?: readonly SitePolicy[] | undefined;
}): ProtectionMode {
  let best = settings.mode;
  for (const p of settings.sites ?? [])
    if (p.mode !== undefined && (MODE_RANK.get(p.mode) ?? 0) < (MODE_RANK.get(best) ?? 0)) best = p.mode;
  return best;
}

/** The strongest mode in use: the global one or any site's. */
export function highestMode(settings: {
  mode: ProtectionMode;
  sites?: readonly SitePolicy[] | undefined;
}): ProtectionMode {
  let best = settings.mode;
  for (const p of settings.sites ?? [])
    if (p.mode !== undefined && (MODE_RANK.get(p.mode) ?? 0) > (MODE_RANK.get(best) ?? 0)) best = p.mode;
  return best;
}

/** Site policies with their site profiles applied (what the backends enforce). */
export function resolveSitePolicies(
  sites: readonly SitePolicy[] | undefined,
  profiles: readonly SiteProfile[],
): SitePolicy[] {
  return (sites ?? []).map((p) => {
    if (p.profile === undefined) return p;
    const prof = profiles.find((x) => x.id === p.profile);
    return prof ? { ...p, ...prof.settings } : p;
  });
}

/** The denylist entry that covers `hostname`, if any (deny applies to the site wherever it loads). */
export function deniedSiteFor(sites: readonly SitePolicy[] | undefined, hostname: string): string | null {
  const p = sitePolicyFor(sites, hostname);
  return p?.deny === true ? p.host : null;
}

/** A site name from what the user typed (a bare host or an address); `www.` is dropped. Null when invalid. */
export function hostnameFromInput(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (s === '') return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = `https://${s}`;
  try {
    const host = new URL(s).hostname.replace(/^www\./, '');
    return v.is(HostnameSchema, host) && host.includes('.') ? host : null;
  } catch {
    return null;
  }
}
