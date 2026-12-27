import * as v from 'valibot';
import { SESSION_RECORDER_IDS } from './recorders.ts';
import type { CapabilityReport } from './capabilities.ts';
import { MAX_DRAFT_CHARS, SimRequestSchema, type SimulationResult } from './simulator.ts';
import type { DevDiagnostics } from './dev-diagnostics.ts';
import type { MyFiltersSaveResult, MyFiltersView, TempRulesView } from './my-filters.ts';
import { DOMAIN_KINDS, MAX_MY_DOMAINS, type MyDomainsChange, type MyDomainsView } from './my-domains.ts';
import {
  ConfigPatchSchema,
  PrivacyPatchSchema,
  CustomListSchema,
  HostnameSchema,
  SitePolicyPatchSchema,
  AllowlistOnlySchema,
  ProfileNameSchema,
  ProtectionProfileIdSchema,
  SiteProfileIdSchema,
  SiteSettingsSchema,
  ListIdSchema,
  ListUrlSchema,
  ProtectionPatchSchema,
  type AnnoyanceSite,
  type Config,
  POPUP_POLICIES,
  type PopupSite,
  ReaderPrefsPatchSchema,
  ReaderPrefsSchema,
  type ReaderSettings,
} from './config.ts';
import type { FrameCosmetics } from './cosmetic.ts';
import { type AddressCheck, type DownloadsView, SecurityFactsSchema, type SiteSecurity } from './security.ts';
import type { ProtectionState } from './protection.ts';
import type { StatsDetails, StatsOverview, StatsSummary, TrackerGraph } from './stats.ts';
import type { PerfReport } from './perf.ts';
import type { ActivityEntry, NotificationPermission } from './activity.ts';
import { MAX_NOAD_BACKUP_CHARS, type NoadBackup, type NoadBackupImportResult } from './noad-backup.ts';
import type { NoadImportPreview } from './backup-compare.ts';
import type {
  BackupImportPlan,
  BackupImportResult,
  ListIntelligence,
  NoAdListsView,
  ListUpdateSummary,
  ListsOverview,
  RuleBudget,
} from './lists.ts';
import type { Diagnostic, DiagnosticCode } from './diagnostics.ts';
import type { LoggerRead } from './logger.ts';
import type { ProfilesView } from './profiles.ts';
import type { BlockedInfo } from './blocked.ts';
import type { MessageFocus, NoadMessage } from './messages.ts';
import type { DnsCheck } from './dns.ts';
import type { LoadedDomain, PageInfo } from './page.ts';
import type { RecommendationsView } from './recommendations.ts';
import { ANNOYANCE_KINDS, COSMETIC_SCOPES, type PopupsView, type TempCosmeticsView } from './hiding.ts';
import {
  BROWSER_PRIVACY_IDS,
  type ForgetResult,
  type HttpsView,
  type PasswordNoticeMessage,
  type PrivacyView,
} from './privacy.ts';
import { READER_FONT_FILES, ReaderSitePatchSchema, type ReaderTabState } from './reader.ts';

const AnyProfileIdSchema = v.pipe(v.string(), v.regex(/^[ps]-[a-z0-9]{8}$/));

/**
 * Where an RPC request comes from. Determined by the *browser-provided*
 * `sender.url`, never by anything in the message body (ARCHITECTURE §4).
 *
 * - `extension-page`: popup, dashboard, onboarding (extension origin, not framed by a web page).
 * - `content-script`: a script running in a web page's isolated world. Treated as
 *   potentially compromised: it gets read-only, page-scoped methods, and the
 *   zapper's and picker's methods, which need the session's secret token and
 *   the top frame of the session's tab.
 * - `embedded-page`: an extension page in a frame of a web page. NoAd frames
 *   none of its pages into web pages, so this sender gets no method.
 */
export type SenderContext = 'extension-page' | 'content-script' | 'embedded-page';

const NoParams = v.optional(v.strictObject({}));

/**
 * The RPC contract. Every method declares its parameter schema (validated at
 * runtime by the server) and which sender contexts may call it.
 */
/** Largest list text accepted from a file import (characters). */
export const MAX_IMPORT_CHARS = 16 * 1024 * 1024;
const ListIdParams = v.strictObject({ id: ListIdSchema });
const PickerToken = v.pipe(v.string(), v.regex(/^[a-z0-9]{32}$/));
const PickerFilter = v.pipe(v.string(), v.minLength(1), v.maxLength(2048));
const Selector = v.pipe(v.string(), v.minLength(1), v.maxLength(2000));
const TabId = v.pipe(v.number(), v.integer(), v.minValue(0));
const MessageId = v.pipe(v.number(), v.integer(), v.minValue(1));
const Scope = v.picklist(COSMETIC_SCOPES);
/** Classes and ids one `cosmetic.generic` call may report. */
export const MAX_GENERIC_KEYS = 1000;

export const RPC_METHODS = {
  'system.ping': { params: NoParams, allowedFrom: ['extension-page', 'content-script'] },
  // Content scripts: page-scoped and read-only. The page is the sender's own frame
  // (tab, frame and URL from the browser), never something the script names.
  'cosmetic.page': { params: NoParams, allowedFrom: ['content-script'] },
  // Once per frame load: the script's own cost, and (top frame) the paywall mark.
  'page.report': {
    params: v.strictObject({
      costMs: v.pipe(v.number(), v.minValue(0), v.maxValue(600_000)),
      passes: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1_000_000)),
      paywall: v.optional(v.boolean()),
      // Top frame only: the page shows an "ad blocker detected" message.
      antiAdblock: v.optional(v.boolean()),
      // Top frame only, used only with recommendations on: a cookie-consent banner, the page language.
      consent: v.optional(v.boolean()),
      lang: v.optional(v.pipe(v.string(), v.regex(/^[a-z]{2,3}$/))),
      // Top frame only: facts for the site security report.
      security: v.optional(SecurityFactsSchema),
    }),
    allowedFrom: ['content-script'],
  },
  // Password-field warning (S6): about to type a password in this frame; the
  // frame's own address (from the browser) is what is checked.
  'password.check': { params: NoParams, allowedFrom: ['content-script'] },
  // A password was typed in this frame: remember the site (name only).
  'password.used': { params: NoParams, allowedFrom: ['content-script'] },
  // The warning's buttons, with its token, from the frame that shows it: the
  // user knows the site (name only), go back, or close the tab.
  'password.notice': {
    params: v.strictObject({ token: PickerToken, action: v.picklist(['known', 'leave', 'close']) }),
    allowedFrom: ['content-script'],
  },
  'password.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  // HTTPS upgrade (S4): state and the list of sites that fell back to http.
  'https.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'https.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  // Top frame: session-recording services the page loaded (P8).
  'page.recorders': {
    params: v.strictObject({
      ids: v.pipe(v.array(v.picklist(SESSION_RECORDER_IDS)), v.maxLength(SESSION_RECORDER_IDS.length)),
    }),
    allowedFrom: ['content-script'],
  },
  'page.info': {
    params: v.strictObject({ tabId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  // Other sites the tab's page loaded resources from (read in the page).
  'page.loaded': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'cosmetic.generic': {
    params: v.strictObject({
      keys: v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(256), v.regex(/^[.#][^\s]+$/))),
        v.maxLength(MAX_GENERIC_KEYS),
      ),
    }),
    allowedFrom: ['content-script'],
  },
  'capabilities.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.update': { params: ConfigPatchSchema, allowedFrom: ['extension-page'] },
  'onboarding.complete': { params: NoParams, allowedFrom: ['extension-page'] },
  'protection.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'protection.update': { params: ProtectionPatchSchema, allowedFrom: ['extension-page'] },
  'protection.pauseSite': {
    params: v.strictObject({
      hostname: HostnameSchema,
      paused: v.boolean(),
      /** Pause for this long only (1 minute to 30 days); omitted: until resumed. */
      minutes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(30 * 24 * 60))),
    }),
    allowedFrom: ['extension-page'],
  },
  'sites.set': {
    params: v.strictObject({ host: HostnameSchema, patch: SitePolicyPatchSchema }),
    allowedFrom: ['extension-page'],
  },
  'sites.reset': { params: v.strictObject({ host: HostnameSchema }), allowedFrom: ['extension-page'] },
  'protection.allowlistOnly': {
    params: v.partial(AllowlistOnlySchema),
    allowedFrom: ['extension-page'],
  },
  // The blocked page reads and acts on its own tab's record only.
  'blocked.info': { params: NoParams, allowedFrom: ['extension-page'] },
  'blocked.proceed': { params: NoParams, allowedFrom: ['extension-page'] },
  // DNS view: what NoAd would do with a domain.
  'dns.check': { params: v.strictObject({ host: HostnameSchema }), allowedFrom: ['extension-page'] },
  // Rule simulator (P9.1): one request through this build's rules, with draft rules not saved.
  'rules.simulate': {
    params: v.strictObject({
      request: SimRequestSchema,
      draft: v.optional(v.pipe(v.string(), v.maxLength(MAX_DRAFT_CHARS))),
      /** Chromium Standard: use NoAd's DNR model even without draft rules (parity checks). */
      model: v.optional(v.boolean()),
    }),
    allowedFrom: ['extension-page'],
  },
  // Privacy (P6.2).
  'security.site': {
    params: v.strictObject({ tabId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'security.check': {
    params: v.strictObject({ url: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)) }),
    allowedFrom: ['extension-page'],
  },
  'security.downloads': { params: NoParams, allowedFrom: ['extension-page'] },
  'privacy.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'privacy.update': {
    params: v.strictObject({
      ...PrivacyPatchSchema.entries,
      urlCleaning: v.optional(v.boolean()),
    }),
    allowedFrom: ['extension-page'],
  },
  // Forget a site (P5): delete its cookies and stored data now.
  'forget.site': {
    params: v.strictObject({ host: v.pipe(v.string(), v.maxLength(253)) }),
    allowedFrom: ['extension-page'],
  },
  'privacy.setBrowser': {
    params: v.strictObject({
      id: v.picklist(BROWSER_PRIVACY_IDS),
      /** The new value; null gives control back to the browser. */
      value: v.nullable(v.union([v.boolean(), v.pipe(v.string(), v.maxLength(64))])),
    }),
    allowedFrom: ['extension-page'],
  },
  // Reader view (Phase 7). The popup and dashboard act on a tab or the settings;
  // the overlay saves preferences for its own page's site only.
  'reader.toggle': {
    params: v.strictObject({ tabId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'reader.state': {
    params: v.strictObject({ tabId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'reader.savePrefs': {
    params: v.strictObject({ prefs: ReaderPrefsSchema, siteOnly: v.boolean() }),
    allowedFrom: ['content-script'],
  },
  'reader.fonts': {
    params: v.strictObject({
      names: v.pipe(
        v.array(v.picklist(READER_FONT_FILES)),
        v.minLength(1),
        v.maxLength(READER_FONT_FILES.length),
      ),
    }),
    allowedFrom: ['content-script'],
  },
  'reader.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'reader.setDefaults': { params: ReaderPrefsPatchSchema, allowedFrom: ['extension-page'] },
  'reader.setSite': {
    params: v.strictObject({ host: HostnameSchema, patch: ReaderSitePatchSchema }),
    allowedFrom: ['extension-page'],
  },
  // Profiles (P5.5b).
  'profiles.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'profiles.saveProtection': {
    params: v.strictObject({ name: ProfileNameSchema, id: v.optional(ProtectionProfileIdSchema) }),
    allowedFrom: ['extension-page'],
  },
  'profiles.applyProtection': {
    params: v.strictObject({ id: ProtectionProfileIdSchema }),
    allowedFrom: ['extension-page'],
  },
  'profiles.saveSite': {
    params: v.strictObject({
      name: ProfileNameSchema,
      settings: SiteSettingsSchema,
      id: v.optional(SiteProfileIdSchema),
    }),
    allowedFrom: ['extension-page'],
  },
  'profiles.rename': {
    params: v.strictObject({ id: AnyProfileIdSchema, name: ProfileNameSchema }),
    allowedFrom: ['extension-page'],
  },
  'profiles.duplicate': {
    params: v.strictObject({ id: AnyProfileIdSchema }),
    allowedFrom: ['extension-page'],
  },
  'profiles.delete': { params: v.strictObject({ id: AnyProfileIdSchema }), allowedFrom: ['extension-page'] },
  'profiles.assign': {
    params: v.strictObject({ host: HostnameSchema, id: v.nullable(SiteProfileIdSchema) }),
    allowedFrom: ['extension-page'],
  },
  'profiles.export': { params: NoParams, allowedFrom: ['extension-page'] },
  'profiles.import': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(1024 * 1024)) }),
    allowedFrom: ['extension-page'],
  },
  'stats.summary': {
    params: v.optional(v.strictObject({ tabId: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))) })),
    allowedFrom: ['extension-page'],
  },
  'stats.overview': { params: NoParams, allowedFrom: ['extension-page'] },
  'stats.details': { params: NoParams, allowedFrom: ['extension-page'] },
  'stats.graph': { params: NoParams, allowedFrom: ['extension-page'] },
  'perf.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'activity.read': { params: NoParams, allowedFrom: ['extension-page'] },
  'activity.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  'notifications.state': { params: NoParams, allowedFrom: ['extension-page'] },
  'recommendations.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'recommendations.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  'stats.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.update': {
    params: v.optional(v.strictObject({ ids: v.optional(v.pipe(v.array(ListIdSchema), v.maxLength(100))) })),
    allowedFrom: ['extension-page'],
  },
  'lists.rollback': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.acceptHeld': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.discardHeld': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.setEnabled': {
    params: v.strictObject({ id: ListIdSchema, enabled: v.boolean() }),
    allowedFrom: ['extension-page'],
  },
  'lists.setAutoUpdate': {
    params: v.strictObject({ enabled: v.boolean() }),
    allowedFrom: ['extension-page'],
  },
  'lists.addCustom': {
    params: v.strictObject({ title: CustomListSchema.entries.title, url: ListUrlSchema }),
    allowedFrom: ['extension-page'],
  },
  'lists.importCustom': {
    params: v.strictObject({
      title: CustomListSchema.entries.title,
      text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)),
    }),
    allowedFrom: ['extension-page'],
  },
  'lists.removeCustom': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.budget': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.intelligence': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.noad': { params: NoParams, allowedFrom: ['extension-page'] },
  'backup.preview': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)) }),
    allowedFrom: ['extension-page'],
  },
  'backup.apply': {
    params: v.strictObject({
      text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)),
      choose: v.strictObject({
        lists: v.boolean(),
        customLists: v.pipe(v.array(v.pipe(v.string(), v.maxLength(2048))), v.maxLength(200)),
        userRules: v.boolean(),
        pausedSites: v.boolean(),
      }),
    }),
    allowedFrom: ['extension-page'],
  },
  // Banish (the element picker): started from the popup for the active tab; its page
  // script (top frame, isolated world) saves with the session token.
  'picker.start': {
    params: v.strictObject({ tabId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'picker.save': {
    // generic: the user chose "All sites" (a filter without a site name).
    params: v.strictObject({ token: PickerToken, filter: PickerFilter, generic: v.optional(v.boolean()) }),
    allowedFrom: ['content-script'],
  },
  // Snooze (`zapper`: hiding until the page loads again) and "Unlock page".
  'zapper.start': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'zapper.zap': {
    params: v.strictObject({ token: PickerToken, selector: Selector }),
    allowedFrom: ['content-script'],
  },
  'zapper.undo': {
    params: v.strictObject({ token: PickerToken, selector: Selector }),
    allowedFrom: ['content-script'],
  },
  'hiding.temp': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'hiding.tempAll': { params: NoParams, allowedFrom: ['extension-page'] },
  'hiding.tempRemove': {
    params: v.strictObject({ tabId: TabId, host: v.optional(HostnameSchema), selector: Selector }),
    allowedFrom: ['extension-page'],
  },
  'hiding.tempClear': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'hiding.tempKeep': {
    params: v.strictObject({
      tabId: TabId,
      host: v.optional(HostnameSchema),
      selector: Selector,
      scope: Scope,
    }),
    allowedFrom: ['extension-page'],
  },
  'hiding.unlock': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  // Per-site annoyance kinds; the Dashboard lists them with config.get.
  'hiding.setAnnoyances': {
    params: v.strictObject({
      host: HostnameSchema,
      kinds: v.pipe(v.array(v.picklist(ANNOYANCE_KINDS)), v.maxLength(ANNOYANCE_KINDS.length)),
    }),
    allowedFrom: ['extension-page'],
  },
  'picker.undo': {
    params: v.strictObject({ token: PickerToken, filter: PickerFilter }),
    allowedFrom: ['content-script'],
  },
  // Pop-ups: a tab's blocked pop-ups, the site's policy, open one once.
  'popups.recent': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'popups.setPolicy': {
    params: v.strictObject({ host: HostnameSchema, policy: v.nullable(v.picklist(POPUP_POLICIES)) }),
    allowedFrom: ['extension-page'],
  },
  'popups.open': {
    params: v.strictObject({ tabId: TabId, id: v.pipe(v.number(), v.integer(), v.minValue(1)) }),
    allowedFrom: ['extension-page'],
  },
  // The in-page notice's buttons (top frame), with the notice's token: open
  // the pop-up once, allow pop-ups on this site, or stop showing the notice.
  'popups.notice': {
    params: v.strictObject({ token: PickerToken, action: v.picklist(['open', 'allow', 'mute']) }),
    allowedFrom: ['content-script'],
  },
  // Popup → Messages: this session's notices, with their buttons. `private`: the popup is in a private window.
  'messages.list': { params: v.strictObject({ private: v.boolean() }), allowedFrom: ['extension-page'] },
  'messages.clear': { params: v.strictObject({ private: v.boolean() }), allowedFrom: ['extension-page'] },
  'messages.read': { params: v.strictObject({ id: MessageId }), allowedFrom: ['extension-page'] },
  // The message the popup opens on, if there is one for its tab.
  'messages.focus': { params: v.strictObject({ tabId: TabId }), allowedFrom: ['extension-page'] },
  'messages.act': {
    params: v.strictObject({
      id: MessageId,
      action: v.picklist(['open', 'allow', 'known', 'proceed', 'close']),
    }),
    allowedFrom: ['extension-page'],
  },
  // The blocked-page notice's buttons (private windows, top frame), with the notice's token.
  'messages.notice': {
    params: v.strictObject({ token: PickerToken, action: v.picklist(['details', 'proceed']) }),
    allowedFrom: ['content-script'],
  },
  'myFilters.get': { params: NoParams, allowedFrom: ['extension-page'] },
  // Rule editor (P9.3): the whole text, saved versions.
  'myFilters.view': { params: NoParams, allowedFrom: ['extension-page'] },
  'myFilters.save': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(1024 * 1024)) }),
    allowedFrom: ['extension-page'],
  },
  'myFilters.version': {
    params: v.strictObject({ at: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'myFilters.remove': { params: v.strictObject({ filter: PickerFilter }), allowedFrom: ['extension-page'] },
  // A network rule made in the logger (block, or an exception).
  'myFilters.add': { params: v.strictObject({ filter: PickerFilter }), allowedFrom: ['extension-page'] },
  'myFilters.addRule': { params: v.strictObject({ filter: PickerFilter }), allowedFrom: ['extension-page'] },
  // The theme System: whether the system is dark, for the toolbar icon.
  'ui.systemDark': { params: v.strictObject({ dark: v.boolean() }), allowedFrom: ['extension-page'] },
  // NoAd's skip page ($urlskip on Chromium): where to go instead of a tracking redirect.
  'urlskip.resolve': { params: NoParams, allowedFrom: ['extension-page'] },
  // Dashboard → Blocked domains.
  'myDomains.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'myDomains.add': {
    params: v.strictObject({
      domains: v.pipe(v.array(v.pipe(v.string(), v.maxLength(2048))), v.maxLength(MAX_MY_DOMAINS)),
      kind: v.picklist(DOMAIN_KINDS),
    }),
    allowedFrom: ['extension-page'],
  },
  'myDomains.import': {
    params: v.strictObject({
      text: v.pipe(v.string(), v.maxLength(4 * 1024 * 1024)),
      kind: v.picklist(DOMAIN_KINDS),
    }),
    allowedFrom: ['extension-page'],
  },
  'myDomains.remove': {
    params: v.strictObject({ domain: v.pipe(v.string(), v.maxLength(253)) }),
    allowedFrom: ['extension-page'],
  },
  // Temporary allow/block from the logger (P9.4): until the browser closes.
  'sessionRules.get': { params: NoParams, allowedFrom: ['extension-page'] },
  // Developer diagnostics (P9.4).
  'diagnostics.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'diagnostics.clearLog': { params: NoParams, allowedFrom: ['extension-page'] },
  'sessionRules.add': { params: v.strictObject({ filter: PickerFilter }), allowedFrom: ['extension-page'] },
  'sessionRules.remove': {
    params: v.strictObject({ filter: PickerFilter }),
    allowedFrom: ['extension-page'],
  },
  'sessionRules.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  // Request logger. Reading keeps capture on for a short while; nothing is stored.
  'logger.read': {
    params: v.strictObject({ since: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
    allowedFrom: ['extension-page'],
  },
  'logger.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.backups': { params: NoParams, allowedFrom: ['extension-page'] },
  'backup.export': { params: NoParams, allowedFrom: ['extension-page'] },
  // What a NoAd backup would change, before importing it (P9.5).
  'backup.importPreview': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(MAX_NOAD_BACKUP_CHARS)) }),
    allowedFrom: ['extension-page'],
  },
  'backup.import': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(MAX_NOAD_BACKUP_CHARS)) }),
    allowedFrom: ['extension-page'],
  },
  'config.restore': {
    params: v.strictObject({ key: v.pipe(v.string(), v.maxLength(100)) }),
    allowedFrom: ['extension-page'],
  },
} as const satisfies Record<string, { params: v.GenericSchema; allowedFrom: readonly SenderContext[] }>;

export type RpcMethod = keyof typeof RPC_METHODS;

export type RpcParams<M extends RpcMethod> = v.InferInput<(typeof RPC_METHODS)[M]['params']>;

export interface ConfigState {
  config: Config;
  /** Problems found while loading configuration (e.g. a reset after corruption). */
  diagnostics: Diagnostic[];
}

export interface RpcResults {
  'system.ping': { pong: true; time: number };
  'capabilities.get': CapabilityReport;
  'config.get': ConfigState;
  'config.update': Config;
  'onboarding.complete': Config;
  'protection.get': ProtectionState;
  'protection.update': ProtectionState;
  'protection.pauseSite': ProtectionState;
  'sites.set': ProtectionState;
  'sites.reset': ProtectionState;
  'protection.allowlistOnly': ProtectionState;
  'blocked.info': BlockedInfo | null;
  'blocked.proceed': { url: string };
  'dns.check': DnsCheck;
  'rules.simulate': SimulationResult;
  'security.site': SiteSecurity | null;
  'security.check': AddressCheck;
  'security.downloads': DownloadsView;
  'reader.toggle': ReaderTabState;
  'reader.state': ReaderTabState;
  'reader.savePrefs': { saved: true };
  'reader.fonts': { injected: number };
  'reader.get': ReaderSettings;
  'reader.setDefaults': ReaderSettings;
  'reader.setSite': ReaderSettings;
  'privacy.get': PrivacyView;
  'privacy.update': PrivacyView;
  'privacy.setBrowser': PrivacyView;
  'forget.site': ForgetResult;
  'profiles.get': ProfilesView;
  'profiles.saveProtection': ProfilesView;
  'profiles.applyProtection': ProfilesView;
  'profiles.saveSite': ProfilesView;
  'profiles.rename': ProfilesView;
  'profiles.duplicate': ProfilesView;
  'profiles.delete': ProfilesView;
  'profiles.assign': ProfilesView;
  'profiles.export': { text: string };
  'profiles.import': ProfilesView & { imported: number };
  'stats.summary': StatsSummary;
  'stats.overview': StatsOverview;
  'stats.details': StatsDetails;
  'stats.graph': TrackerGraph;
  'stats.clear': StatsOverview;
  'lists.get': ListsOverview;
  'lists.update': ListUpdateSummary;
  'lists.rollback': ListsOverview;
  'lists.acceptHeld': ListUpdateSummary;
  'lists.discardHeld': ListsOverview;
  'lists.setEnabled': ListsOverview;
  'lists.setAutoUpdate': ListsOverview;
  'lists.addCustom': ListUpdateSummary;
  'lists.importCustom': ListUpdateSummary;
  'lists.removeCustom': ListsOverview;
  /** Null where enforcement does not use DNR deltas (Firefox). */
  'lists.budget': RuleBudget | null;
  'lists.intelligence': ListIntelligence;
  'lists.noad': NoAdListsView;
  'picker.start': { started: true };
  'picker.save': { filter: string; kind: 'cosmetic' | 'network' };
  'picker.undo': { removed: boolean };
  'popups.recent': PopupsView;
  'popups.setPolicy': { sites: PopupSite[] };
  'popups.open': { opened: boolean };
  'popups.notice': { done: boolean };
  'messages.list': NoadMessage[];
  'messages.clear': null;
  'messages.read': null;
  'messages.focus': MessageFocus | null;
  'messages.act': { done: boolean };
  'messages.notice': { done: boolean };
  'zapper.start': { started: true };
  'zapper.zap': { count: number };
  'zapper.undo': { removed: boolean };
  'hiding.temp': TempCosmeticsView;
  'hiding.tempAll': { tabId: number; host: string; selectors: string[] }[];
  'hiding.tempRemove': TempCosmeticsView;
  'hiding.tempClear': TempCosmeticsView;
  'hiding.tempKeep': { filter: string };
  'hiding.unlock': { unlocked: boolean; backdrops: number; unblurred: number };
  'hiding.setAnnoyances': { sites: AnnoyanceSite[] };
  'myFilters.get': { filters: string[] };
  'myFilters.view': MyFiltersView;
  'myFilters.save': MyFiltersSaveResult;
  'myFilters.version': { text: string };
  'sessionRules.get': TempRulesView;
  'diagnostics.get': DevDiagnostics;
  'diagnostics.clearLog': { cleared: true };
  'sessionRules.add': TempRulesView;
  'sessionRules.remove': TempRulesView;
  'sessionRules.clear': TempRulesView;
  'myFilters.addRule': { filters: string[] };
  'myFilters.remove': { filters: string[] };
  'myFilters.add': { filters: string[] };
  'ui.systemDark': { done: true };
  'urlskip.resolve': { go: string | null; original: string | null; skipped: boolean };
  'myDomains.get': MyDomainsView;
  'myDomains.add': MyDomainsChange;
  'myDomains.import': MyDomainsChange;
  'myDomains.remove': MyDomainsChange;
  'logger.read': LoggerRead;
  'logger.clear': { cleared: true };
  'cosmetic.page': FrameCosmetics | null;
  'page.report': null;
  'page.info': PageInfo;
  'page.loaded': { available: boolean; domains: LoadedDomain[] };
  'page.recorders': null;
  /** The warning for this frame to show; null: nothing to show, or the main page shows it. */
  'password.check': PasswordNoticeMessage | null;
  'password.used': null;
  'password.notice': { done: boolean };
  'password.clear': { cleared: true };
  'https.get': HttpsView;
  'https.clear': HttpsView;
  'perf.get': PerfReport;
  'activity.read': ActivityEntry[];
  'activity.clear': null;
  'notifications.state': NotificationPermission;
  'recommendations.get': RecommendationsView;
  'recommendations.clear': RecommendationsView;
  'cosmetic.generic': { injected: number };
  'backup.preview': BackupImportPlan;
  'backup.apply': BackupImportResult;
  'config.backups': { key: string; savedAt: number }[];
  'backup.export': NoadBackup;
  'backup.importPreview': NoadImportPreview;
  'backup.import': NoadBackupImportResult;
  'config.restore': ProtectionState;
}

export type RpcResult<M extends RpcMethod> = RpcResults[M];

/** Wire format. The `noad` marker distinguishes our messages from anything else on the runtime channel. */
export const RpcRequestSchema = v.strictObject({
  noad: v.literal(1),
  method: v.pipe(v.string(), v.maxLength(64)),
  params: v.optional(v.unknown()),
});

export type RpcResponse =
  { ok: true; result: unknown } | { ok: false; error: { code: DiagnosticCode; message: string } };

export function isRpcMethod(name: string): name is RpcMethod {
  return Object.hasOwn(RPC_METHODS, name);
}
