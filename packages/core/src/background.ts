import { SessionRules } from './session-rules.ts';
import type { PageReports } from './page-reports.ts';
import {
  type BuildTarget,
  MAX_MY_DOMAINS,
  type ProtectionState,
  resolveSitePolicies,
  toolLook,
  topConfidence,
} from '@noad/shared-types';
import { COOKIE_LIST, blockCategory, listCategory, listsForMode, catalogEntry } from '@noad/catalog';
import { registrableDomain } from '@noad/filter-engine';
import { PopupService, popupView } from './popup-service.ts';
import type { UrlSkipService } from './url-skip.ts';
import type { ForgetService } from './forget.ts';
import type { PasswordSites } from './passwords.ts';
import type { HttpsUpgrade } from './https-upgrade.ts';
import { parseDomainText } from './my-domains.ts';
import {
  browserStorageArea,
  getHostAccess,
  isSitePaused,
  listenForRpc,
  probeCapabilities,
  type EnforcementBackend,
  type ExtensionApi,
  type RpcHandlers,
  type UserAgentEnv,
  debugLog,
  errorMessage,
} from '@noad/browser-adapters';
import type { ListSelection } from '@noad/catalog';

const listTitle = (id: string) => catalogEntry(id)?.title ?? id;
/** The stats source of pop-ups closed by the guard or a site's "Block all". */
export const POPUP_GUARD_LIST = 'noad-popup-guard';
import type { ListManager } from '@noad/filter-list-manager';
import type { Config, DnsCheck, TempRule } from '@noad/shared-types';
import type { BlockedPageService } from './blocked.ts';
import type { ConfigRepository } from '@noad/storage';
import type { CosmeticService } from './cosmetics.ts';
import { type BundledInfo, LIST_UPDATE_ALARM, ListService } from './lists.ts';
import type { RequestLogger } from './logger.ts';
import { checkLoggerFilter, checkUserRule, observeRequests } from './logger.ts';
import { PrivacyService } from './privacy.ts';
import { SecurityService } from './security.ts';
import { PickerService } from './picker.ts';
import { TempCosmetics } from './temp-cosmetics.ts';
import { loadedDomains } from './page-loaded.ts';
import { ReaderService } from './reader.ts';
import { MessageService } from './messages.ts';
import { PrivatePages } from './private-pages.ts';
import { ProfileService } from './profiles.ts';
import type { StatsRecorder } from './stats.ts';
import { ActivityLog, Notifier } from './activity.ts';
import { RecommendationService } from './recommendations.ts';
import { runCommand } from './commands.ts';
import { type SimulateRules, simulateRequest } from './simulate.ts';

export const ONBOARDING_PAGE = 'onboarding.html';

export interface BackgroundDeps {
  /** Receives the activity log once it exists (events the caller watches itself). */
  onActivity?: (log: ActivityLog) => void;
  api: ExtensionApi;
  target: BuildTarget;
  config: ConfigRepository;
  env: UserAgentEnv;
  /** Created synchronously by the caller (webRequest listeners must exist before any await). */
  backend: EnforcementBackend;
  stats: StatsRecorder;
  /** Cosmetic filtering; without it content scripts get nothing. */
  cosmetics?: CosmeticService;
  /** HTTPS upgrade (S4). */
  https?: HttpsUpgrade;
  /** Password-field warning (S6). */
  passwords?: PasswordSites;
  /** Forget a site: delete its cookies and stored data. */
  forget?: ForgetService;
  /** Chromium: answers NoAd's skip page (`$urlskip`). */
  urlSkip?: UrlSkipService;
  /** Filter-list management; without it the list methods report that they are unavailable. */
  lists?: { manager: ListManager; bundledInfo(id: string): Promise<BundledInfo | null> };
  /** The request logger; the engine (where there is one) reports its decisions to it. */
  logger?: RequestLogger;
  /** Clock (tests). */
  now?: () => number;
  /** NoAd's blocked page; without it, blocked pages show the browser's error. */
  blocked?: BlockedPageService;
  /** What NoAd would do with a domain (Dashboard → DNS), per backend. */
  /** Content-script reports (cost, paywall mark). */
  pages?: PageReports;
  dnsCheck?(host: string, config: Config): Promise<Omit<DnsCheck, 'host' | 'paused'>>;
  /** The rule simulator for this build (live engine, or Chromium's DNR matcher). */
  simulateRules?: SimulateRules;
  /** The security (threat) list that blocks this host as a page, if any (download checks). */
  threatList?(host: string): Promise<string | null>;
  /** When the background script started: `performance.now()` and epoch ms (Performance section). */
  startedAt?: { perf: number; epoch: number };
  /** The toolbar button: it follows the accent, pauses and the global switch. */
  toolbar?: {
    setConfig(config: Config): void;
    setSystemDark(dark: boolean): Promise<void>;
    setAlert(tabId: number, on: boolean): void;
  };
}

export const PAUSE_EXPIRY_ALARM = 'noad.pause-expiry';

/**
 * Ends temporary pauses that are due and sets the alarm for the next one.
 * Returns true when a pause ended (protection must be re-applied).
 */
export async function schedulePauseExpiry(deps: Pick<BackgroundDeps, 'api' | 'config'>): Promise<boolean> {
  const before = (await deps.config.load()).config.protection.pausedSites.length;
  const next = await deps.config.expirePauses();
  const after = (await deps.config.load()).config.protection.pausedSites.length;
  const alarms = deps.api.alarms;
  if (alarms) {
    if (next === null) await alarms.clear(PAUSE_EXPIRY_ALARM);
    else await alarms.create(PAUSE_EXPIRY_ALARM, { when: next });
  }
  return after !== before;
}

export const OFF_RESUME_ALARM = 'noad.off-resume';

/** Sets (or clears) the alarm that turns NoAd on again after a timed "off on all sites". */
export async function scheduleOffResume(deps: Pick<BackgroundDeps, 'api' | 'config'>): Promise<void> {
  const alarms = deps.api.alarms;
  if (!alarms) return;
  const p = (await deps.config.load()).config.protection;
  if (!p.enabled && typeof p.offUntil === 'number')
    await alarms.create(OFF_RESUME_ALARM, { when: p.offUntil });
  else await alarms.clear(OFF_RESUME_ALARM);
}

/** "for 15 minutes", "for 1 hour", "until the browser restarts". */
export function offForText(resumeAfter: number | 'restart'): string {
  if (resumeAfter === 'restart') return 'until the browser restarts';
  if (resumeAfter % 60 === 0) {
    const h = resumeAfter / 60;
    return `for ${h} hour${h === 1 ? '' : 's'}`;
  }
  return `for ${resumeAfter} minute${resumeAfter === 1 ? '' : 's'}`;
}

/** Minutes between checks for due list updates. Each list has its own schedule. */
export const LIST_CHECK_PERIOD_MINUTES = 60;

/** Applies stored protection settings to the backend; serialised so the last change wins. */
export class ProtectionController {
  readonly #deps: Pick<BackgroundDeps, 'config' | 'backend'>;
  #queue: Promise<unknown> = Promise.resolve();
  /** The lists to enforce besides the mode's; set once list management is wired. */
  selection: ((config: Config) => Promise<ListSelection>) | null = null;
  /** Run after each sync with the configuration it applied (page guards follow pauses). */
  readonly afterSync: ((config: Config) => Promise<void>)[] = [];
  /** `performance.now()` when the first sync finished with filtering ready. */
  readyAt: number | null = null;

  constructor(deps: Pick<BackgroundDeps, 'config' | 'backend'>) {
    this.#deps = deps;
  }

  sync(): Promise<void> {
    const run = this.#queue.then(async () => {
      const { config } = await this.#deps.config.load();
      const lists = this.selection ? await this.selection(config) : undefined;
      // Site profiles are resolved here: backends see plain site settings.
      const sites = resolveSitePolicies(config.protection.sites, config.profiles.site);
      await this.#deps.backend.apply({ ...config.protection, sites }, lists);
      for (const after of this.afterSync) await after(config).catch(() => undefined);
      if (this.readyAt === null && this.#deps.backend.status().ready) this.readyAt = performance.now();
    });
    this.#queue = run.catch((e: unknown) => debugLog.add('error', 'sync', errorMessage(e)));
    return run;
  }

  async state(): Promise<ProtectionState> {
    const { config } = await this.#deps.config.load();
    const b = this.#deps.backend;
    // A layered backend (Chromium Full) decides with its engine: no siteScope there.
    const siteScope = b.siteScope ? await b.siteScope().catch(() => 'initiator' as const) : 'engine';
    return { settings: config.protection, backend: b.status(), siteScope };
  }

  /** Persists a change, then enforces it. The state reflects any backend error. */
  async change(write: () => Promise<unknown>): Promise<ProtectionState> {
    await write();
    await this.sync().catch(() => undefined);
    return this.state();
  }
}

export function createRpcHandlers(
  deps: BackgroundDeps,
  protection: ProtectionController,
  lists: ListService | null = null,
  picker: PickerService | null = null,
  privacy: PrivacyService | null = null,
  security: SecurityService | null = null,
  reader: ReaderService | null = null,
  extra: {
    activity?: ActivityLog;
    notifier?: Notifier;
    recommendations?: RecommendationService;
    sessionRules?: SessionRules;
    hiding?: TempCosmetics;
    popups?: PopupService;
    messages?: MessageService;
    privatePages?: PrivatePages;
  } = {},
): RpcHandlers {
  const sessionRules =
    extra.sessionRules ??
    new SessionRules({
      api: deps.api,
      ...(deps.backend.setSessionRules ? { apply: (r) => deps.backend.setSessionRules!(r) } : {}),
    });
  const tempView = (rules: TempRule[]) => ({ supported: sessionRules.supported, rules });
  const recommendationsView = async () => {
    const { config: c } = await config.load();
    const cookieListInUse = listsForMode(c.protection.mode).some(
      (e) => e.url === COOKIE_LIST.url && !c.lists.disabled.includes(e.id),
    );
    const view = {
      enabled: c.recommendations.enabled,
      cookieListInUse,
      customUrls: c.lists.custom.flatMap((l) => (l.url ? [l.url] : [])),
    };
    return extra.recommendations
      ? extra.recommendations.view(view)
      : { enabled: false, pages: 0, consentPages: 0, languages: [], items: [], noListFor: [] };
  };
  const log = (...a: Parameters<ActivityLog['add']>) => void extra.activity?.add(...a).catch(() => undefined);
  const profiles = new ProfileService({
    config: deps.config,
    sync: () => protection.sync(),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const { api, target, config, env, stats } = deps;
  const now = deps.now ?? Date.now;
  const L = (): ListService => {
    if (!lists) throw new Error('List management is not available.');
    return lists;
  };
  const G = (): RequestLogger => {
    if (!deps.logger) throw new Error('The request logger is not available.');
    return deps.logger;
  };
  const V = (): PrivacyService => {
    if (!privacy) throw new Error('Privacy controls are not available.');
    return privacy;
  };
  const S = (): SecurityService => {
    if (!security) throw new Error('The security report is not available.');
    return security;
  };
  const R = (): ReaderService => {
    if (!reader) throw new Error('Reader view is not available.');
    return reader;
  };
  const H = (): TempCosmetics => {
    if (!extra.hiding) throw new Error('Hiding elements is not available in this build.');
    return extra.hiding;
  };
  const P = (): PickerService => {
    if (!picker) throw new Error('Banish is not available.');
    return picker;
  };
  const U = (): PopupService => {
    if (!extra.popups) throw new Error('Pop-up blocking is not available in this build.');
    return extra.popups;
  };
  const M = () => {
    if (!extra.messages) throw new Error('Messages are not available in this build.');
    return extra.messages;
  };
  return {
    'system.ping': () => ({ pong: true, time: Date.now() }),
    'cosmetic.page': (_p, ctx) => deps.cosmetics?.frame(ctx) ?? null,
    'password.check': (_p, ctx) => deps.passwords?.warn(ctx) ?? null,
    'password.used': async (_p, ctx) => {
      await deps.passwords?.used(ctx.url);
      return null;
    },
    'password.notice': async ({ token, action }, ctx) => {
      if (!deps.passwords) throw new Error('The password warning is not available in this build.');
      return deps.passwords.notice(ctx, token, action);
    },
    'https.get': () => {
      if (!deps.https) throw new Error('HTTPS upgrade is not available in this build.');
      return deps.https.view();
    },
    'https.clear': () => {
      if (!deps.https) throw new Error('HTTPS upgrade is not available in this build.');
      return deps.https.clear();
    },
    'password.clear': async () => {
      await deps.passwords?.clear();
      return { cleared: true as const };
    },
    'forget.site': ({ host }) => {
      if (!deps.forget) throw new Error('Forgetting sites is not available.');
      return deps.forget.forget(host);
    },
    'ui.systemDark': async ({ dark }) => {
      await deps.toolbar?.setSystemDark(dark);
      return { done: true as const };
    },
    'urlskip.resolve': (_p, ctx) =>
      deps.urlSkip?.resolve(ctx.tabId) ?? { go: null, original: null, skipped: false },
    'cosmetic.generic': ({ keys }, ctx) => deps.cosmetics?.generic(ctx, keys) ?? { injected: 0 },
    // Probed on every call: permissions can change at any time from browser UI.
    'capabilities.get': () => {
      deps.cosmetics?.recheckUserScripts();
      return probeCapabilities({ api, target, env });
    },
    'config.get': async () => {
      const { config: current, diagnostics } = await config.load();
      return { config: current, diagnostics };
    },
    'config.update': async (patch) => {
      const next = await config.update(patch);
      deps.toolbar?.setConfig(next);
      // Turning the per-site breakdown off deletes what it kept.
      await stats.setSiteBreakdown(next.stats.perSiteBreakdown);
      await stats.setRetention(next.stats.retentionDays);
      // Turning recommendations off deletes the counts.
      if (!next.recommendations.enabled) await extra.recommendations?.clear();
      if (!next.notifications.messages) await extra.messages?.forgetAll();
      return next;
    },
    'onboarding.complete': () => config.markOnboardingComplete(),
    'protection.get': () => protection.state(),
    'protection.update': async (patch) => {
      const state = await protection.change(() => config.updateProtection(patch));
      await scheduleOffResume(deps);
      if (patch.enabled !== undefined)
        log(
          'protection',
          'info',
          patch.enabled
            ? 'Protection turned on'
            : `Protection turned off everywhere${patch.resumeAfter === undefined ? '' : ` ${offForText(patch.resumeAfter)}`}`,
        );
      if (patch.mode !== undefined) log('protection', 'info', `Protection mode set to ${patch.mode}`);
      return state;
    },
    'protection.pauseSite': async ({ hostname, paused, minutes }) => {
      const state = await protection.change(() =>
        config.setSitePaused(hostname, paused, minutes === undefined ? undefined : now() + minutes * 60_000),
      );
      await schedulePauseExpiry(deps);
      log(
        'protection',
        'info',
        paused ? `Paused on ${hostname}` : `Resumed on ${hostname}`,
        paused && minutes !== undefined ? `For ${minutes} minutes.` : '',
      );
      return state;
    },
    'sites.set': ({ host, patch }) => protection.change(() => config.setSitePolicy(host, patch)),
    'protection.allowlistOnly': (patch) =>
      protection.change(() =>
        profiles.setAllowlistOnly(
          Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)),
        ),
      ),
    'blocked.info': (_p, ctx) => deps.blocked?.info(ctx) ?? null,
    'blocked.proceed': (_p, ctx) => {
      if (!deps.blocked) throw new Error('The blocked page is not available.');
      return deps.blocked.proceed(ctx);
    },
    'page.report': async ({ security: facts, consent, lang, ...p }, ctx) => {
      if (facts) security?.report(ctx, facts);
      // Recommendations count only top frames, and only with the setting on.
      if (extra.recommendations && (ctx.frameId ?? 0) === 0 && ctx.tabId !== undefined) {
        const { config: c } = await config.load();
        if (c.recommendations.enabled) await extra.recommendations.observe({ consent, lang });
      }
      return deps.pages?.report(ctx, p) ?? null;
    },
    'security.site': ({ tabId }) => S().site(tabId),
    'security.check': ({ url }) => S().checkAddress(url),
    'security.downloads': () => S().downloads(),
    'perf.get': async () => {
      const started = deps.startedAt;
      return {
        startupMs:
          started && protection.readyAt !== null ? Math.round(protection.readyAt - started.perf) : null,
        startedAt: started?.epoch ?? 0,
        engine: deps.backend.perf?.() ?? null,
        contentScripts: deps.pages?.costSummary() ?? null,
        storageBytes: await browserStorageArea(deps.api.storage.local).bytesInUse(),
      };
    },
    'page.info': ({ tabId }) =>
      deps.pages?.info(tabId) ?? {
        paywall: false,
        contentCost: [],
        firstPartyBlocks: 0,
        breakage: [],
        recorders: [],
      },
    'page.loaded': ({ tabId }) => loadedDomains(deps.api, tabId),
    'page.recorders': ({ ids }, ctx) => deps.pages?.recorders(ctx, ids) ?? null,
    'dns.check': async ({ host }) => {
      if (!deps.dnsCheck) throw new Error('The domain check is not available.');
      const { config: current } = await config.load();
      const paused = isSitePaused(current.protection.pausedSites, host);
      return { host, paused, ...(await deps.dnsCheck(host, current)) };
    },
    'rules.simulate': async ({ request, draft, model }) => {
      if (!deps.simulateRules) throw new Error('The rule simulator is not available.');
      const { config: current } = await config.load();
      return simulateRequest(current, request, draft, deps.simulateRules, model === true, (r) =>
        sessionRules.decide(r),
      );
    },
    'reader.toggle': ({ tabId }) => R().run(tabId, 'toggle'),
    'reader.state': ({ tabId }) => R().state(tabId),
    'reader.savePrefs': ({ prefs, siteOnly }, ctx) => R().savePrefs(ctx, prefs, siteOnly),
    'reader.fonts': ({ names }, ctx) => R().fonts(ctx, names),
    'reader.get': () => R().settings(),
    'reader.setDefaults': (patch) => R().setDefaults(patch),
    'reader.setSite': ({ host, patch }) => R().setSite(host, patch),
    'privacy.get': () => V().view(),
    'privacy.update': async (patch) => {
      const view = await V().update(patch);
      if (patch.httpsUpgrade !== undefined) await deps.https?.sync();
      return view;
    },
    'privacy.setBrowser': ({ id, value }) => V().setBrowser(id, value),
    'profiles.get': () => profiles.view(),
    'profiles.saveProtection': ({ name, id }) => profiles.saveProtection(name, id),
    'profiles.applyProtection': ({ id }) => profiles.applyProtection(id),
    'profiles.saveSite': ({ name, settings, id }) => profiles.saveSite(name, settings, id),
    'profiles.rename': ({ id, name }) => profiles.rename(id, name),
    'profiles.duplicate': ({ id }) => profiles.duplicate(id),
    'profiles.delete': ({ id }) => profiles.remove(id),
    'profiles.assign': ({ host, id }) => profiles.assign(host, id),
    'profiles.export': async () => ({ text: await profiles.exportJson() }),
    'profiles.import': ({ text }) => profiles.importJson(text),
    'sites.reset': async ({ host }) => {
      const state = await protection.change(() => config.resetSite(host));
      await schedulePauseExpiry(deps);
      return state;
    },
    'stats.summary': (params) => stats.summary(params?.tabId),
    'stats.overview': () => stats.overview(),
    'stats.details': () => stats.details(),
    'stats.graph': () => stats.graph(),
    'stats.clear': () => stats.clear(),
    'lists.get': () => L().overview(),
    'lists.update': (p) => L().updateNow(p?.ids),
    'lists.rollback': ({ id }) => L().rollback(id),
    'lists.acceptHeld': ({ id }) => L().acceptHeld(id),
    'lists.discardHeld': ({ id }) => L().discardHeld(id),
    'lists.setEnabled': ({ id, enabled }) => L().setEnabled(id, enabled),
    'lists.setAutoUpdate': ({ enabled }) => L().setAutoUpdate(enabled),
    'lists.addCustom': ({ title, url }) => L().addCustom(title, url),
    'lists.importCustom': ({ title, text }) => L().importCustom(title, text),
    'lists.removeCustom': ({ id }) => L().removeCustom(id),
    'lists.budget': () => deps.backend.budget?.() ?? null,
    'lists.intelligence': () => L().intelligence(),
    'lists.noad': () => L().noadLists(),
    'backup.preview': ({ text }) => L().previewBackup(text),
    'backup.apply': async ({ text, choose }) => {
      const r = await L().applyBackup(text, choose);
      log(
        'settings',
        'info',
        'Imported a uBlock Origin or AdGuard backup',
        'The previous settings were saved as a restore point.',
      );
      return r;
    },
    'config.backups': () => config.backups(),
    'backup.export': () => L().exportBackup(),
    'backup.importPreview': ({ text }) => L().previewNoadBackup(text),
    'backup.import': async ({ text }) => {
      const r = await L().importBackup(text);
      log(
        'settings',
        r.problems.length ? 'warning' : 'info',
        'Imported a NoAd backup',
        r.problems.length ? r.problems.join(' ') : 'The previous settings were saved as a restore point.',
      );
      return r;
    },
    'config.restore': async ({ key }) => {
      const state = await protection.change(() => config.restoreBackup(key));
      log('settings', 'info', 'Settings restored from a restore point');
      return state;
    },
    'activity.read': async () => (extra.activity ? extra.activity.read() : []),
    'activity.clear': async () => {
      await extra.activity?.clear();
      return null;
    },
    'notifications.state': async () => extra.notifier?.permission() ?? 'unsupported',
    'recommendations.get': () => recommendationsView(),
    'recommendations.clear': async () => {
      await extra.recommendations?.clear();
      return recommendationsView();
    },
    'picker.start': ({ tabId }) => P().start(tabId),
    'picker.save': ({ token, filter, generic }, ctx) => P().save(ctx, token, filter, generic === true),
    'zapper.start': ({ tabId }) => H().startZapper(tabId),
    'zapper.zap': ({ token, selector }, ctx) => H().zap(ctx, token, selector),
    'zapper.undo': ({ token, selector }, ctx) => H().undoZap(ctx, token, selector),
    'hiding.temp': ({ tabId }) => H().view(tabId),
    'hiding.tempAll': () => H().all(),
    'hiding.tempRemove': ({ tabId, host, selector }) => H().removeTemp(tabId, host, selector),
    'hiding.tempClear': ({ tabId }) => H().clear(tabId),
    'hiding.tempKeep': ({ tabId, host, selector, scope }) => H().keep(tabId, host, selector, scope),
    'hiding.unlock': ({ tabId }) => H().unlock(tabId),
    'hiding.setAnnoyances': async ({ host, kinds }) => {
      const c = await config.setAnnoyances(host, kinds);
      return { sites: c.hiding.annoyances };
    },
    'picker.undo': ({ token, filter }, ctx) => P().undo(ctx, token, filter),
    'popups.recent': ({ tabId }) => U().recent(tabId),
    'popups.setPolicy': ({ host, policy }) => U().setPolicy(host, policy),
    'popups.open': ({ tabId, id }) => U().open(tabId, id),
    'popups.notice': ({ token, action }, ctx) => U().notice(ctx, token, action),
    'messages.list': (p) => M().list(p.private),
    'messages.clear': async (p) => {
      await M().clear(p.private);
      return null;
    },
    'messages.read': async ({ id }) => {
      await M().read(id);
      return null;
    },
    'messages.focus': ({ tabId }) => M().focus(tabId),
    'messages.act': ({ id, action }) => M().act(id, action),
    'messages.notice': ({ token, action }, ctx) => {
      if (!extra.privatePages) throw new Error('This notice is not available in this build.');
      return extra.privatePages.notice(ctx, token, action);
    },
    'myFilters.get': async () => ({ filters: await L().myFilters() }),
    'myFilters.view': () => L().myFiltersView(),
    'myFilters.save': async ({ text }) => {
      const r = await L().saveMyFiltersText(text);
      if (r.saved) log('settings', 'info', 'Saved My filters', `${r.view.rules} rules.`);
      return r;
    },
    'myFilters.version': async ({ at }) => ({ text: await L().myFiltersVersion(at) }),
    'diagnostics.get': async () => {
      const { config: current } = await config.load();
      const status = deps.backend.status();
      const dnrApi = api.declarativeNetRequest as unknown as
        | {
            getEnabledRulesets(): Promise<string[]>;
            getDynamicRules(): Promise<unknown[]>;
            getSessionRules?(): Promise<unknown[]>;
          }
        | undefined;
      const dnr = dnrApi
        ? {
            enabledRulesets: await dnrApi.getEnabledRulesets(),
            dynamicRules: (await dnrApi.getDynamicRules()).length,
            sessionRules: (await dnrApi.getSessionRules?.())?.length ?? 0,
          }
        : null;
      return {
        backend: status,
        build: deps.backend.perf?.().lastBuild ?? null,
        budget: (await deps.backend.budget?.().catch(() => null)) ?? null,
        dnr,
        temporaryRules: (await sessionRules.list()).length,
        config: { schemaVersion: current.schemaVersion, bytes: JSON.stringify(current).length },
        log: debugLog.entries(),
      };
    },
    'diagnostics.clearLog': () => {
      debugLog.clear();
      return { cleared: true };
    },
    'sessionRules.get': async () => tempView(await sessionRules.list()),
    'sessionRules.add': async ({ filter }) => {
      const rules = await sessionRules.add(filter);
      log('settings', 'info', 'Temporary rule added', filter);
      return tempView(rules);
    },
    'sessionRules.remove': async ({ filter }) => tempView(await sessionRules.remove(filter)),
    'sessionRules.clear': async () => tempView(await sessionRules.clear()),
    'myFilters.remove': async ({ filter }) => ({ filters: await L().removeMyFilter(filter) }),
    'myFilters.addRule': async ({ filter }) => {
      const check = checkUserRule(filter);
      if (!check.ok) throw new Error(check.error);
      return { filters: await L().addMyFilter(check.filter) };
    },
    'myDomains.get': () => L().myDomains(),
    'myDomains.add': ({ domains, kind }) => L().addMyDomains(domains, kind),
    'myDomains.import': ({ text, kind }) => {
      const { domains, refused } = parseDomainText(text, MAX_MY_DOMAINS);
      return L()
        .addMyDomains(domains, kind)
        .then((r) => ({
          view: r.view,
          refused: [...refused.map((input) => ({ input, reason: 'Not a domain.' })), ...r.refused],
        }));
    },
    'myDomains.remove': ({ domain }) => L().removeMyDomain(domain),
    'myFilters.add': async ({ filter }) => {
      const check = checkLoggerFilter(filter);
      if (!check.ok) throw new Error(check.error);
      return { filters: await L().addMyFilter(check.filter) };
    },
    'logger.read': async ({ since }) => {
      const logger = G();
      // The engine sees every request on Firefox and Chromium Full; Chromium
      // Standard observes with webRequest, an optional permission there.
      const source =
        target !== 'chromium' ? 'engine' : observeRequests(api, logger) ? 'dnr-debug' : 'needs-permission';
      const { allSites } = await getHostAccess(api);
      return { ...logger.read(since), capacity: logger.capacity, source, allSites };
    },
    'logger.clear': () => {
      G().clear();
      return { cleared: true };
    },
  };
}

/**
 * Wires the background context. All event listeners are registered
 * synchronously, before any await, so that a service worker / event page woken
 * by an event still receives it.
 */
export function startBackground(deps: BackgroundDeps): ProtectionController {
  const protection = new ProtectionController(deps);
  const notifier = new Notifier(
    deps.api,
    async () => (await deps.config.load()).config.notifications,
    deps.now ?? Date.now,
  );
  notifier.listen();
  deps.api.permissions.onAdded?.addListener(() => notifier.listen());
  const activity = new ActivityLog({
    local: deps.api.storage.local,
    ...(deps.now ? { now: deps.now } : {}),
    onEntry: (e) => void notifier.maybeNotify(e).catch(() => undefined),
  });
  deps.onActivity?.(activity);
  // Settings repaired at load (damaged or unreadable data).
  void deps.config
    .load()
    .then(({ diagnostics }) => {
      for (const d of diagnostics)
        if (d.code === 'NOAD-C001' || d.code === 'NOAD-C002')
          void activity.add('settings', 'warning', 'Damaged settings were reset', d.message);
    })
    .catch(() => undefined);
  // Popup → Messages, and blocked pages in private windows.
  const blockedPages = deps.blocked;
  const alert = (tabId: number, on: boolean) => deps.toolbar?.setAlert(tabId, on);
  const messages = new MessageService({
    api: deps.api,
    prefs: async () => (await deps.config.load()).config.notifications,
    isThreat: (id) => listCategory(id) === 'security',
    alert,
    allowPopups: (host) => deps.config.setPopupPolicy(host, 'allow'),
    ...(blockedPages ? { allowPage: (tabId, host) => blockedPages.allow(tabId, host) } : {}),
    ...(deps.passwords ? { knowSite: (site) => deps.passwords!.know(site) } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const privatePages = new PrivatePages({
    api: deps.api,
    messages,
    alert,
    look: async () => {
      const { ui } = (await deps.config.load()).config;
      return { style: ui.notice, look: toolLook(ui) };
    },
  });
  privatePages.start();
  if (deps.passwords)
    deps.passwords.onWarn = (tabId, c) =>
      void messages
        .add(tabId, c.site, { kind: 'password', check: c.kind, site: c.site, imitates: c.imitates })
        .catch(() => undefined);
  if (blockedPages) {
    if (deps.target !== 'firefox')
      blockedPages.onPrivate = (tabId, info) => privatePages.blocked(tabId, info);
    blockedPages.onRecord = async (info, tabId) => {
      const id = info.reason?.listId;
      const message = await messages.page(tabId, info).catch(() => null);
      // A private window's sites are not written to the activity log.
      if (message?.private !== false) return;
      if (id && listCategory(id) === 'security')
        void activity.add(
          'threat-blocked',
          'critical',
          `Dangerous page blocked: ${info.host}`,
          `Listed by ${listTitle(id)}.`,
        );
    };
  }
  const lists = deps.lists
    ? new ListService({
        activity,
        api: deps.api,
        config: deps.config,
        backend: deps.backend,
        manager: deps.lists.manager,
        bundledInfo: (id) => deps.lists!.bundledInfo(id),
        sync: () => protection.sync(),
      })
    : null;
  if (lists) protection.selection = (config) => lists.selection(config);
  const look = async () => toolLook((await deps.config.load()).config.ui);
  const picker =
    lists && deps.api.scripting ? new PickerService({ api: deps.api, myFilters: lists, look }) : null;
  if (picker) deps.api.tabs.onRemoved?.addListener((tabId) => picker.forgetTab(tabId));
  const passwords = deps.passwords;
  const privacy = new PrivacyService({
    api: deps.api,
    config: deps.config,
    ...(passwords ? { passwordSites: () => passwords.count() } : {}),
    setListEnabled: async (id, enabled) => {
      if (lists) return lists.setEnabled(id, enabled);
      await deps.config.updateLists((l) => ({
        ...l,
        disabled: enabled ? l.disabled.filter((x) => x !== id) : [...new Set([...l.disabled, id])].sort(),
      }));
      return protection.sync();
    },
  });
  protection.afterSync.push((config) => privacy.syncGuards(config));
  const toolbar = deps.toolbar;
  if (toolbar) {
    protection.afterSync.push((config) => Promise.resolve(toolbar.setConfig(config)));
    void deps.config
      .load()
      .then(({ config }) => toolbar.setConfig(config))
      .catch(() => undefined);
  }
  if (deps.https) {
    const https = deps.https;
    protection.afterSync.push(() => https.sync());
  }
  protection.afterSync.push(async (config) => {
    await deps.stats.setSiteBreakdown(config.stats.perSiteBreakdown);
    await deps.stats.setRetention(config.stats.retentionDays);
  });
  // All-sites access decides whether the guards can run.
  deps.api.permissions.onAdded?.addListener(() => void privacy.syncGuards().catch(() => undefined));
  deps.api.permissions.onRemoved?.addListener(() => void privacy.syncGuards().catch(() => undefined));
  const security = new SecurityService({
    onDownloadCheck: (check) => {
      const top = topConfidence(check.findings);
      if (top === null || top === 'low') return;
      void activity.add(
        'download-warning',
        top === 'high' ? 'critical' : 'warning',
        `Risky download: ${check.filename}`,
        check.findings.map((f) => f.message).join(' '),
      );
    },
    api: deps.api,
    target: deps.target,
    summary: (tabId) => deps.stats.summary(tabId),
    ...(deps.threatList ? { threatList: (host: string) => deps.threatList!(host) } : {}),
  });
  // Observe-only listeners now, or once an optional permission (webRequest, downloads) is granted.
  security.observe();
  void security.downloads().catch(() => undefined);
  deps.api.permissions.onAdded?.addListener(() => {
    security.observe();
    void security.downloads().catch(() => undefined);
  });
  deps.api.tabs.onRemoved?.addListener((tabId) => security.forgetTab(tabId));
  const reader = deps.api.scripting ? new ReaderService({ api: deps.api, config: deps.config }) : null;
  if (reader) {
    deps.api.commands?.onCommand.addListener((command, tab) => reader.onCommand(command, tab));
    deps.api.webNavigation?.onCompleted?.addListener((nav) => {
      void reader.onCompleted(nav).catch(() => undefined); // no site access, or a restricted page
    });
  }
  deps.api.commands?.onCommand.addListener((command, tab) => {
    void runCommand(
      {
        api: deps.api,
        config: deps.config,
        change: (write) => protection.change(write),
        ...(picker ? { startPicker: (tabId: number) => picker.start(tabId) } : {}),
        log: (title) => void activity.add('protection', 'info', title).catch(() => undefined),
      },
      command,
      tab,
    ).catch(() => undefined);
  });
  // Temporary rules: back in force after a service-worker restart.
  const sessionRules = new SessionRules({
    api: deps.api,
    ...(deps.backend.setSessionRules ? { apply: (r) => deps.backend.setSessionRules!(r) } : {}),
  });
  const hiding =
    lists && deps.api.scripting ? new TempCosmetics({ api: deps.api, myFilters: lists, look }) : null;
  hiding?.start();
  // Pop-ups: the site's policy, `$popup` filters and the pop-up guard close the new tab (every build).
  const cosmeticsForPopups = deps.cosmetics;
  const popups =
    cosmeticsForPopups && deps.api.webNavigation
      ? new PopupService({
          api: deps.api,
          config: deps.config,
          popupRule: (url, opener) => cosmeticsForPopups.popupRule(url, opener),
          isRedirect: async (url) => (await cosmeticsForPopups.urlSkipTarget(url)) !== null,
          tabUrl: (tabId) => cosmeticsForPopups.tabUrl(tabId),
          state: (opener) => cosmeticsForPopups.popupState(opener),
          ...(deps.now ? { now: deps.now } : {}),
          onBlocked: (b) => {
            const listId = b.reason.kind === 'filter' ? b.reason.rule.origin.listId : POPUP_GUARD_LIST;
            deps.stats.record({
              tabId: b.openerTabId,
              category: b.reason.kind === 'filter' ? blockCategory(listId) : 'ads',
              domain: domainOf(b.url),
              list: listId,
              site: domainOf(b.openerUrl),
            });
            deps.logger?.popupBlocked(b.openerTabId, b.url, b.reason, b.openerUrl);
            const opener = hostOf(b.openerUrl);
            if (opener !== null) {
              const { url, why } = popupView(b);
              void messages
                .add(b.openerTabId, hostOf(url) ?? opener, { kind: 'popup', url, why, opener })
                .catch(() => undefined);
            }
          },
        })
      : null;
  popups?.start();
  void sessionRules.restore().catch((e: unknown) => debugLog.add('error', 'session-rules', errorMessage(e)));
  listenForRpc(
    deps.api,
    createRpcHandlers(deps, protection, lists, picker, privacy, security, reader, {
      activity,
      notifier,
      recommendations: new RecommendationService(deps.api.storage.local),
      sessionRules,
      ...(hiding ? { hiding } : {}),
      ...(popups ? { popups } : {}),
      messages,
      privatePages,
    }),
  );
  // Scheduled list updates: one alarm checks which lists are due.
  if (lists && deps.api.alarms) {
    const alarms = deps.api.alarms;
    alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === LIST_UPDATE_ALARM) void lists.updateDue().catch(() => undefined);
    });
    void (async () => {
      if (!(await alarms.get(LIST_UPDATE_ALARM))) {
        await alarms.create(LIST_UPDATE_ALARM, {
          delayInMinutes: 5,
          periodInMinutes: LIST_CHECK_PERIOD_MINUTES,
        });
      }
    })().catch(() => undefined);
  }
  // A timed "off on all sites" ends on time, or at the next browser start.
  const resumeIfDue = async (browserStart: boolean) => {
    const p = (await deps.config.load()).config.protection;
    const until = p.offUntil;
    if (p.enabled || until === undefined) return;
    const due = until === 'restart' ? browserStart : until <= (deps.now ?? Date.now)();
    if (!due) return scheduleOffResume(deps);
    let resumed = false;
    await protection.change(async () => {
      resumed = await deps.config.resumeIfDue(browserStart);
    });
    await scheduleOffResume(deps);
    if (!resumed) return;
    const entry = await activity.add(
      'protection',
      'info',
      'NoAd is on again',
      until === 'restart' ? 'The browser restarted.' : 'The time you chose for NoAd to be off ended.',
    );
    await notifier.maybeNotify(entry, { always: true });
  };
  deps.api.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === OFF_RESUME_ALARM) void resumeIfDue(false).catch(() => undefined);
  });
  deps.api.runtime.onStartup?.addListener(() => void resumeIfDue(true).catch(() => undefined));
  void resumeIfDue(false).catch(() => undefined);
  // Temporary pauses end on time, also across restarts.
  deps.api.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name !== PAUSE_EXPIRY_ALARM) return;
    void schedulePauseExpiry(deps)
      .then((ended) => (ended ? protection.sync() : undefined))
      .catch(() => undefined);
  });
  void schedulePauseExpiry(deps)
    .then((ended) => (ended ? protection.sync() : undefined))
    .catch(() => undefined);
  deps.api.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'install') return;
    void deps.config.load().then(({ config }) => {
      if (config.onboarding.completedAt === null) {
        return deps.api.tabs.create({ url: deps.api.runtime.getURL(ONBOARDING_PAGE) });
      }
      return undefined;
    });
  });
  // Scriptlets go in when a frame commits, before the page's own scripts run.
  const cosmetics = deps.cosmetics;
  if (cosmetics && deps.api.webNavigation) {
    deps.api.webNavigation.onCommitted.addListener((nav) => {
      void cosmetics.onCommitted(nav).catch(() => undefined); // a closed or restricted frame
    });
    deps.api.tabs.onRemoved?.addListener((tabId) => cosmetics.forgetTab(tabId));
  }
  // Request logger: observe-only listeners now, or once the optional permission is granted.
  const logger = deps.logger;
  if (logger) {
    observeRequests(deps.api, logger);
    deps.api.permissions.onAdded?.addListener(() => observeRequests(deps.api, logger));
    deps.api.tabs.onRemoved?.addListener((tabId) => logger.forgetTab(tabId));
  }
  // Blocked page records and "proceed once" exceptions end with their tab.
  deps.api.tabs.onRemoved?.addListener((tabId) => {
    deps.blocked?.forgetTab(tabId);
    deps.backend.forgetTab?.(tabId);
  });
  // Page counters follow page loads; closed tabs are forgotten.
  deps.api.tabs.onUpdated?.addListener((tabId, change, tab) => {
    if (change.status === 'loading') {
      deps.stats.resetTab(tabId);
      deps.pages?.tabLoading(tabId, change.url ?? tab?.url);
    }
  });
  deps.api.webNavigation?.onBeforeNavigate?.addListener((nav) => {
    if (nav.frameId === 0) deps.pages?.navigationStart(nav.tabId, nav.url);
  });
  deps.api.tabs.onRemoved?.addListener((tabId) => deps.pages?.forgetTab(tabId));
  deps.api.tabs.onRemoved?.addListener((tabId) => deps.stats.removeTab(tabId));
  // Enforce stored settings now (also migrates and warms the config).
  void protection.sync().catch(() => undefined);
  return protection;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/** Registrable domain of a web address, or null. */
function domainOf(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return host === '' ? null : registrableDomain(host);
  } catch {
    return null;
  }
}
