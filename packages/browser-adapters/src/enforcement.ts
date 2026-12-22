/**
 * Enforcement backends: turn protection settings (on/off, mode, paused
 * sites) into blocking. Tier 0 of ARCHITECTURE §5.4 lives here.
 *
 *  - DnrBackend (Chromium Standard): bundled static rulesets, switched per
 *    mode; a dynamic `allowAllRequests` rule at priority 9000 for paused sites.
 *  - WebRequestBackend (Firefox, Chromium Full): the in-memory FilterEngine
 *    behind a blocking webRequest listener.
 */
import {
  generatedList,
  DEFAULT_SELECTION,
  type ListSelection,
  engineListIds,
  listOfRuleset,
  redirectRulesetId,
  rulesetIdsForMode,
  trustsScriptlets,
  trustsUrlSkip,
  AGGRESSIVE_RULES,
} from '@noad/catalog';
import { type HtmlTransform, type StreamFilter, planHtmlFilter } from './response-filter.ts';
import { TimingWindow } from './timings.ts';
import {
  registrableDomain,
  compileSegment,
  type Decision,
  deserializeSegment,
  FilterEngine,
  type FilterRequest,
  type Segment,
  SEGMENT_FORMAT_VERSION,
  serializeSegment,
} from '@noad/filter-engine';
import {
  DEFAULT_DELTA_BUDGET,
  DELTA_ID_BASE,
  type DeltaBudget,
  type DeltaReport,
  type DnrDelta,
  type DnrRule,
  PAUSE_PRIORITY,
  PRIORITY,
  compileDnr,
  allocateDeltas,
  dnrRuleKey,
  inIdRanges,
  isBlockingAction,
  isUnsafeAction,
} from '@noad/rule-compiler';
import { type EngineFlavour, defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import { WAR_DIR, resolveRedirect } from '@noad/scriptlets';
import type {
  BlockReason,
  BackendStatus,
  EngineBuild,
  EnginePerf,
  NetworkRule,
  ProtectionMode,
  ProtectionSettings,
  ResourceType,
  RuleBudget,
} from '@noad/shared-types';
import { highestMode, listLayer, lowestMode, modeForSite, type SitePolicy } from '@noad/shared-types';
import type { EventLike, ExtensionApi } from './api.ts';
import { readDnrLimits } from './capabilities.ts';
import { getHostAccess } from './permissions.ts';
import {
  ALLOWLIST_ONLY_RULE_ID,
  SITE_RULE_ID_BASE,
  SITE_RULE_ID_END,
  SCRIPTS_OFF_CSP,
  type SiteBlock,
  allowlistOnlyRule,
  describeSiteBlock,
  scriptsOffFor,
  siteBlockFor,
  siteRuleInfo,
  siteRules,
  siteModeRules,
  MODE_RULE_ID_BASE,
  MODE_RULE_ID_END,
} from './site-policy.ts';

export interface EnforcementBackend {
  readonly kind: BackendStatus['kind'];
  /** Enforces the settings with the selected lists (default: the mode's catalogue lists). */
  apply(settings: ProtectionSettings, lists?: ListSelection): Promise<void>;
  /**
   * Picks up new list versions (after an update or rollback). Resolves once they
   * are enforced; rejects if they cannot be, leaving the previous state in use.
   */
  refresh(ids: readonly string[]): Promise<void>;
  status(): BackendStatus;
  /** DNR rule-budget usage, for backends that install list updates as DNR rules. */
  budget?(): Promise<RuleBudget>;
  /** DNR backends: how per-site rules find the page's site (see `siteRules`). */
  siteScope?(): Promise<'top' | 'initiator'>;
  /** "Proceed once" from the blocked page: let this tab load the page on `host` (until the tab closes). */
  allowDocument?(tabId: number, host: string): Promise<void>;
  /** Drops what was kept for a closed tab. */
  forgetTab?(tabId: number): void;
  /**
   * Temporary rules (tier 1, session overrides): they win over per-site settings
   * and every list, and end when the browser closes. Plain allow/block rules only.
   */
  setSessionRules?(rules: readonly NetworkRule[]): Promise<void>;
  /** Measured engine cost (backends that match requests themselves). */
  perf?(): EnginePerf;
}

function selectionKey(mode: ProtectionMode, sel: ListSelection): string {
  return `${mode}|${[...sel.disabled].sort().join(',')}|${[...sel.custom].sort().join(',')}`;
}

/** True if `hostname` is a listed site or a subdomain of one. */
export function isSitePaused(pausedSites: readonly string[], hostname: string): boolean {
  return pausedSites.some((s) => hostname === s || hostname.endsWith(`.${s}`));
}

// ---------------------------------------------------------------- DNR ----

interface DnrApi {
  getEnabledRulesets(): Promise<string[]>;
  updateEnabledRulesets(options: {
    enableRulesetIds?: string[];
    disableRulesetIds?: string[];
  }): Promise<void>;
  getDynamicRules(): Promise<DnrRule[]>;
  updateDynamicRules(options: { addRules?: DnrRule[]; removeRuleIds?: number[] }): Promise<void>;
  updateSessionRules?(options: { addRules?: DnrRule[]; removeRuleIds?: number[] }): Promise<void>;
  getSessionRules?(): Promise<DnrRule[]>;
  /** Chromium 111+. */
  getDisabledRuleIds?(options: { rulesetId: string }): Promise<number[]>;
  updateStaticRules?(options: {
    rulesetId: string;
    disableRuleIds?: number[];
    enableRuleIds?: number[];
  }): Promise<void>;
}

export interface DnrBackendOptions {
  /**
   * The delta that makes a list's ruleset match its current version (null when
   * the bundled version is current). Custom lists have only additions.
   */
  delta?(listId: string): Promise<DnrDelta | null>;
  /**
   * `full` (Chromium Standard): add and disable rules. `disable-only` (the
   * Chromium Full backstop): only disable rules the lists dropped, since the
   * engine enforces additions.
   */
  deltaMode?: 'full' | 'disable-only';
  budget?: DeltaBudget;
}

/** Dynamic rule ids owned by the backend. User rules start at 1000. */
export const PAUSE_RULE_ID = 1;

export function pauseRule(pausedSites: readonly string[]): DnrRule {
  return {
    id: PAUSE_RULE_ID,
    priority: PAUSE_PRIORITY,
    action: { type: 'allowAllRequests' },
    condition: { requestDomains: [...pausedSites], resourceTypes: ['main_frame'] },
  };
}

/** The "list" that site-setting blocks count under (statistics, logger). */
export const SITE_SETTINGS_LIST = 'site-settings';

/** Session rules for "proceed once" (tier 1, session overrides). */
const PROCEED_RULE_ID_BASE = 1000;
const PROCEED_PRIORITY = 8000;

/** Temporary rules (tier 1): ids and priority band (above per-site settings, below pause). */
export const SESSION_RULE_ID_BASE = 100_000;
const SESSION_RULE_ID_END = 200_000;
/** User exceptions → 8600, user blocks → 8200 (redirect/modifier offsets kept). */
export function sessionPriority(priority: number): number {
  return priority >= PRIORITY['user-exception'] - 500
    ? priority - PRIORITY['user-exception'] + 8600
    : priority - PRIORITY['user-block'] + 8200;
}

/** Session rule id used once to probe for `topDomains` support. */
const PROBE_RULE_ID = 999_999;

export class DnrBackend implements EnforcementBackend {
  readonly kind = 'dnr' as const;
  readonly #dnr: DnrApi;
  readonly #api: ExtensionApi;
  readonly #opts: DnrBackendOptions;
  readonly #available: Set<string>;
  #status: BackendStatus = { kind: 'dnr', ready: false, active: [], rules: null, error: null };
  #queue: Promise<unknown> = Promise.resolve();
  #last: { settings: ProtectionSettings; lists: ListSelection } | null = null;
  /** Blocking dynamic rules of list deltas → their list. */
  #owner = new Map<number, string>();
  #report: DeltaReport[] = [];
  #siteScope: Promise<'top' | 'initiator'> | null = null;
  /** Per-site rule id → the setting it enforces. */
  #siteOwner = new Map<number, SiteBlock>();

  constructor(api: ExtensionApi, opts: DnrBackendOptions = {}) {
    if (!api.declarativeNetRequest) throw new Error('declarativeNetRequest is not available.');
    this.#api = api;
    this.#dnr = api.declarativeNetRequest as unknown as DnrApi;
    this.#opts = opts;
    const manifest = api.runtime.getManifest() as {
      declarative_net_request?: { rule_resources?: { id: string }[] };
    };
    this.#available = new Set((manifest.declarative_net_request?.rule_resources ?? []).map((r) => r.id));
    // Redirect rules follow all-sites access (see redirectRulesetId).
    const reapply = () => {
      void this.#enqueue(async () => {
        if (this.#last) await this.#apply(this.#last.settings, this.#last.lists);
      }).catch(() => undefined);
    };
    api.permissions.onAdded?.addListener(reapply);
    api.permissions.onRemoved?.addListener(reapply);
  }

  status(): BackendStatus {
    return { ...this.#status, active: [...this.#status.active] };
  }

  apply(settings: ProtectionSettings, lists: ListSelection = DEFAULT_SELECTION): Promise<void> {
    return this.#enqueue(() => this.#apply(settings, lists));
  }

  /** Reinstalls the deltas of lists that changed version. */
  refresh(ids: readonly string[]): Promise<void> {
    return this.#enqueue(async () => {
      const last = this.#last;
      if (!last || !ids.some((id) => this.#deltaCandidates(last.settings, last.lists).includes(id))) return;
      await this.#apply(last.settings, last.lists);
    });
  }

  /** The list a matched dynamic rule came from, if it is one of the list-delta blocking rules. */
  dynamicRuleList(ruleId: number): string | null {
    if (this.#siteOwner.has(ruleId)) return SITE_SETTINGS_LIST;
    return this.#owner.get(ruleId) ?? null;
  }

  /**
   * How per-site rules find the page's site: `topDomains` where this Chromium
   * accepts it, else `initiatorDomains`. Probed once with a session rule.
   */
  siteScope(): Promise<'top' | 'initiator'> {
    this.#siteScope ??= (async () => {
      const dnr = this.#dnr;
      if (!dnr.updateSessionRules) return 'initiator' as const;
      const probe: DnrRule = {
        id: PROBE_RULE_ID,
        priority: 1,
        action: { type: 'allow' },
        condition: { topDomains: ['probe.invalid'], resourceTypes: ['ping'] },
      };
      try {
        await dnr.updateSessionRules({ removeRuleIds: [PROBE_RULE_ID], addRules: [probe] });
      } catch {
        return 'initiator' as const;
      }
      await dnr.updateSessionRules({ removeRuleIds: [PROBE_RULE_ID] }).catch(() => undefined);
      return 'top' as const;
    })();
    return this.#siteScope;
  }

  /** Session rule per tab that may load a blocked page ("proceed once"). */
  readonly #proceed = new Map<number, number>();
  #nextProceedId = PROCEED_RULE_ID_BASE;

  async allowDocument(tabId: number, host: string): Promise<void> {
    const dnr = this.#dnr;
    if (!dnr.updateSessionRules) throw new Error('Session rules are not available.');
    const old = this.#proceed.get(tabId);
    const id = this.#nextProceedId++;
    await dnr.updateSessionRules({
      ...(old === undefined ? {} : { removeRuleIds: [old] }),
      addRules: [
        {
          id,
          priority: PROCEED_PRIORITY,
          action: { type: 'allow' },
          condition: { requestDomains: [host], resourceTypes: ['main_frame'], tabIds: [tabId] },
        },
      ],
    });
    this.#proceed.set(tabId, id);
  }

  /** Temporary rules as DNR session rules (removed when the browser closes). */
  setSessionRules(rules: readonly NetworkRule[]): Promise<void> {
    return this.#enqueue(async () => {
      const dnr = this.#dnr;
      if (!dnr.updateSessionRules) throw new Error('Session rules are not available.');
      const compiled = compileDnr(rules, { maxRules: 1000, maxRegexRules: 0, firstId: SESSION_RULE_ID_BASE });
      const add = [...compiled.rules, ...compiled.redirects].map((r) => ({
        ...r,
        priority: sessionPriority(r.priority),
      }));
      if (add.length > SESSION_RULE_ID_END - SESSION_RULE_ID_BASE)
        throw new Error('Too many temporary rules.');
      const old = dnr.getSessionRules
        ? (await dnr.getSessionRules()).map((r) => r.id)
        : [...this.#sessionIds];
      const remove = old.filter((id) => id >= SESSION_RULE_ID_BASE && id < SESSION_RULE_ID_END);
      await dnr.updateSessionRules({ removeRuleIds: remove, addRules: add });
      this.#sessionIds = new Set(add.map((r) => r.id));
    });
  }
  #sessionIds = new Set<number>();

  /** True for a matched session rule id that is one of the temporary rules. */
  isSessionRule(ruleId: number): boolean {
    return ruleId >= SESSION_RULE_ID_BASE && ruleId < SESSION_RULE_ID_END;
  }

  forgetTab(tabId: number): void {
    const id = this.#proceed.get(tabId);
    if (id === undefined) return;
    this.#proceed.delete(tabId);
    void this.#dnr.updateSessionRules?.({ removeRuleIds: [id] }).catch(() => undefined);
  }

  #noFrameBlock = false;

  /**
   * The browser reports pages in tabs as frames (`isTopFrameQuirk`): from now
   * on the Aggressive rules leave third-party frames alone, so navigations
   * load. Applies at once.
   */
  setNoFrameBlock(on: boolean): Promise<void> {
    if (this.#noFrameBlock === on) return Promise.resolve();
    this.#noFrameBlock = on;
    return this.#enqueue(async () => {
      if (this.#last) await this.#apply(this.#last.settings, this.#last.lists);
    });
  }

  /** True for a static or dynamic rule that is one of the Aggressive rules. */
  isAggressiveRule(rulesetId: string, ruleId: number): boolean {
    return (
      rulesetId === AGGRESSIVE_RULES.id ||
      (rulesetId === '_dynamic' && ruleId >= MODE_RULE_ID_BASE && ruleId < MODE_RULE_ID_END)
    );
  }

  /** The site setting behind a matched dynamic rule id (the logger). */
  siteRule(ruleId: number): SiteBlock | null {
    return this.#siteOwner.get(ruleId) ?? null;
  }

  /** Live rule-budget usage (the dashboard's meter). */
  async budget(): Promise<RuleBudget> {
    const limits = readDnrLimits(this.#api);
    const disabledLimit = (this.#dnr as unknown as Record<string, unknown>)
      .MAX_NUMBER_OF_DISABLED_STATIC_RULES;
    const dynamic = await this.#dnr.getDynamicRules();
    let disabledStatic = 0;
    if (this.#dnr.getDisabledRuleIds) {
      for (const rulesetId of this.#available) {
        disabledStatic += (await this.#dnr.getDisabledRuleIds({ rulesetId })).length;
      }
    }
    const reserved = this.#opts.budget ?? DEFAULT_DELTA_BUDGET;
    return {
      limits: {
        dynamic: limits?.maxDynamicRules ?? null,
        unsafe: limits?.maxUnsafeDynamicRules ?? null,
        regex: limits?.maxRegexRules ?? null,
        disabledStatic: typeof disabledLimit === 'number' ? disabledLimit : null,
      },
      reserved: {
        dynamic: reserved.rules,
        unsafe: reserved.unsafe,
        regex: reserved.regex,
        disabledStatic: reserved.disabledStatic,
      },
      used: {
        dynamic: dynamic.length,
        unsafe: dynamic.filter((r) => isUnsafeAction(r.action)).length,
        regex: dynamic.filter((r) => r.condition.regexFilter !== undefined).length,
        disabledStatic,
      },
      lists: this.#report.map((r) => ({ ...r })),
    };
  }

  #enqueue(fn: () => Promise<void>): Promise<void> {
    const run = this.#queue.then(fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** Lists that may carry a delta: enabled catalogue rulesets, then (Standard only) custom lists. */
  #deltaCandidates(settings: ProtectionSettings, lists: ListSelection): string[] {
    if (!settings.enabled || !this.#opts.delta) return [];
    const rulesets = rulesetIdsForMode(settings.mode).filter(
      (id) => this.#available.has(id) && !lists.disabled.includes(id) && generatedList(id) === undefined,
    );
    return this.#opts.deltaMode === 'disable-only' ? rulesets : [...rulesets, ...lists.custom];
  }

  async #apply(settings: ProtectionSettings, lists: ListSelection): Promise<void> {
    this.#last = { settings, lists };
    try {
      const scope = await this.siteScope();
      // Sites with a mode of their own: the Aggressive rules become dynamic (below).
      const modeRules = settings.enabled
        ? siteModeRules(settings, scope, { noFrames: this.#noFrameBlock })
        : null;
      const want = settings.enabled
        ? rulesetIdsForMode(settings.mode).filter(
            (id) =>
              this.#available.has(id) &&
              !lists.disabled.includes(id) &&
              !(modeRules !== null && id === AGGRESSIVE_RULES.id),
          )
        : [];
      // Chromium applies a redirect only with access to the request's site, and
      // then does not fall back to the block under it: redirects need all sites.
      const redirects = (await getHostAccess(this.#api)).allSites;
      // Deltas first: a list that cannot be read fails the whole apply, before anything changes.
      const deltas: DnrDelta[] = [];
      for (const id of this.#deltaCandidates(settings, lists)) {
        const d = await this.#opts.delta!(id);
        if (!d) continue;
        if (this.#opts.deltaMode === 'disable-only') deltas.push({ ...d, add: [] });
        else if (redirects && d.redirects && d.redirects.length > 0) {
          // An updated list's redirects replace its redirect ruleset (left off below).
          deltas.push({ ...d, add: [...d.redirects, ...d.add].sort((a, b) => b.priority - a.priority) });
        } else deltas.push(d);
      }
      const updated = new Set(deltas.map((d) => d.listId));
      if (redirects) {
        for (const id of [...want]) {
          const r = redirectRulesetId(id);
          if (this.#available.has(r) && !updated.has(id)) want.push(r);
        }
      }
      const alloc = allocateDeltas(deltas, this.#opts.budget ?? DEFAULT_DELTA_BUDGET);

      const current = await this.#dnr.getEnabledRulesets();
      const enable = want.filter((id) => !current.includes(id));
      const disable = current.filter((id) => !want.includes(id));
      if (enable.length > 0 || disable.length > 0) {
        await this.#dnr.updateEnabledRulesets({ enableRulesetIds: enable, disableRulesetIds: disable });
      }

      // One atomic dynamic-rule update: the pause rule and every list delta.
      const dynamic = await this.#dnr.getDynamicRules();
      const add =
        settings.enabled && settings.pausedSites.length > 0 ? [pauseRule(settings.pausedSites)] : [];
      const sites = settings.enabled ? siteRules(settings.sites, scope) : [];
      add.push(...sites);
      if (modeRules !== null && !lists.disabled.includes(AGGRESSIVE_RULES.id)) add.push(...modeRules);
      const strict = settings.enabled ? allowlistOnlyRule(settings.allowlistOnly) : null;
      if (strict) add.push(strict);
      add.push(...alloc.addRules);
      const ours = dynamic.filter(
        (r) =>
          r.id === PAUSE_RULE_ID ||
          r.id === ALLOWLIST_ONLY_RULE_ID ||
          r.id >= DELTA_ID_BASE ||
          (r.id >= SITE_RULE_ID_BASE && r.id < SITE_RULE_ID_END) ||
          (r.id >= MODE_RULE_ID_BASE && r.id < MODE_RULE_ID_END),
      );
      const same =
        ours.length === add.length &&
        ours.every((r) => {
          const n = add.find((x) => x.id === r.id);
          return n !== undefined && dnrRuleKey(n) === dnrRuleKey(r);
        });
      if (!same) {
        await this.#dnr.updateDynamicRules({ removeRuleIds: ours.map((r) => r.id), addRules: add });
      }

      // Then disable static rules the lists dropped (and re-enable those they no longer drop).
      if (this.#dnr.getDisabledRuleIds && this.#dnr.updateStaticRules) {
        for (const rulesetId of this.#available) {
          const target = new Set(alloc.disable.get(rulesetId) ?? []);
          const now = new Set(await this.#dnr.getDisabledRuleIds({ rulesetId }));
          const enableRuleIds = [...now].filter((id) => !target.has(id));
          const disableRuleIds = [...target].filter((id) => !now.has(id));
          if (enableRuleIds.length > 0 || disableRuleIds.length > 0) {
            await this.#dnr.updateStaticRules({ rulesetId, enableRuleIds, disableRuleIds });
          }
        }
      }

      this.#owner = new Map(
        [...alloc.owner].filter(([id]) => {
          const rule = alloc.addRules.find((r) => r.id === id);
          return rule !== undefined && isBlockingAction(rule.action);
        }),
      );
      // The Aggressive rules, when dynamic, count for their list (statistics, logger).
      if (modeRules !== null) for (const r of modeRules) this.#owner.set(r.id, AGGRESSIVE_RULES.id);
      this.#report = alloc.report;
      this.#siteOwner = new Map();
      if (strict) this.#siteOwner.set(strict.id, { site: '*', setting: 'allowlistOnly' });
      for (const r of sites) {
        const info = r.action.type === 'block' ? siteRuleInfo(settings.sites, r.id, scope) : null;
        if (info) this.#siteOwner.set(r.id, info);
      }
      const customActive = alloc.report.filter((r) => lists.custom.includes(r.listId) && r.added > 0);
      this.#status = {
        kind: 'dnr',
        ready: true,
        active: [
          ...new Set((await this.#dnr.getEnabledRulesets()).map(listOfRuleset)),
          ...customActive.map((r) => r.listId),
        ],
        rules: null,
        error: null,
      };
    } catch (err) {
      this.#status = {
        ...this.#status,
        ready: this.#status.ready,
        error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    }
  }
}

// ---------------------------------------------------------- webRequest ----

export interface WebRequestDetails {
  requestId: string;
  url: string;
  type: string;
  method: string;
  tabId: number;
  frameId: number;
  /** When the request started (ms since epoch). */
  timeStamp?: number;
  /** Chromium: origin of the requesting frame. */
  initiator?: string;
  /** Firefox: URL of the requesting document. */
  documentUrl?: string;
  /** Firefox: ancestor frames, nearest first; the last one is the top-level page. */
  frameAncestors?: { url: string }[];
  responseHeaders?: { name: string; value?: string }[];
}

export type BlockingResponse = {
  cancel?: boolean;
  redirectUrl?: string;
  responseHeaders?: { name: string; value?: string }[];
};

type BlockingListener = (
  details: WebRequestDetails,
) => BlockingResponse | Promise<BlockingResponse> | undefined;

interface WebRequestApi {
  onBeforeRequest: EventLike<BlockingListener> & {
    addListener(cb: BlockingListener, filter: { urls: string[] }, extra: string[]): void;
  };
  onHeadersReceived: EventLike<BlockingListener> & {
    addListener(cb: BlockingListener, filter: { urls: string[]; types?: string[] }, extra: string[]): void;
  };
}

const TYPE_MAP: Readonly<Record<string, ResourceType>> = {
  main_frame: 'document',
  sub_frame: 'subdocument',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  imageset: 'image',
  font: 'font',
  object: 'object',
  object_subrequest: 'object',
  xmlhttprequest: 'xmlhttprequest',
  ping: 'ping',
  beacon: 'ping',
  media: 'media',
  websocket: 'websocket',
  webtransport: 'webtransport',
};

export function mapResourceType(type: string): ResourceType {
  return Object.hasOwn(TYPE_MAP, type) ? (TYPE_MAP[type] as ResourceType) : 'other';
}

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Removes query parameters; returns null when nothing changed. */
export function stripParams(
  url: string,
  params: { all: boolean; names: string[]; patterns: RegExp[] },
): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.search === '') return null;
  if (params.all) {
    u.search = '';
    return u.href;
  }
  const keys = [...new Set(u.searchParams.keys())];
  const drop = keys.filter((k) => params.names.includes(k) || params.patterns.some((re) => re.test(k)));
  if (drop.length === 0) return null;
  for (const k of drop) u.searchParams.delete(k);
  return u.href;
}

/** Where compiled list segments are cached between starts (IndexedDB in the extension). */
export interface SegmentCache {
  get(key: string): Promise<ArrayBuffer | undefined>;
  put(key: string, value: ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
}

export interface WebRequestBackendOptions {
  api: ExtensionApi;
  target: 'firefox' | 'chromium-full';
  /** Reads a list's text. */
  loadList(id: string): Promise<string>;
  /**
   * A string that changes whenever the list's text does (its SHA-256 for
   * bundled lists). Segments are cached under it; without it, nothing is cached.
   */
  listVersion?(id: string): Promise<string>;
  segmentCache?: SegmentCache;
  /** Called for every request the engine decided (for statistics and the logger). */
  onDecision?(details: WebRequestDetails, decision: Decision, topHost: string | null): void;
  /** Called for every request a site setting blocked (tier 2, before the lists). */
  onSiteBlock?(details: WebRequestDetails, block: SiteBlock, topHost: string | null): void;
  /**
   * A blocked page (main_frame): called with the reason; returns the address
   * of NoAd's blocked page to show instead, or null for the browser's error.
   */
  onDocumentBlocked?(details: WebRequestDetails, reason: BlockReason): string | null;
  /** A page load sent past a tracking redirect (`$urlskip`). */
  onUrlSkip?(details: WebRequestDetails, rule: NetworkRule, target: string): void;
  /**
   * CNAME uncloaking (Firefox): the canonical name of a hostname, or null when
   * it has none. Used only while the setting is on.
   */
  resolveCname?: (host: string) => Promise<string | null>;
  /**
   * HTML filtering (Firefox): a transform for this document, or null when no
   * HTML filter applies. Asked for top-level and frame documents.
   */
  htmlFilter?: (
    d: WebRequestDetails,
    topHost: string | null,
  ) => Promise<HtmlTransform | null> | HtmlTransform | null;
  /** A request blocked because its canonical name matched a rule. */
  onCnameBlock?(details: WebRequestDetails, decision: Decision, cname: string, topHost: string | null): void;
}

/** How long a looked-up canonical name is kept, and how many. */
export const CNAME_TTL_MS = 10 * 60_000;
const CNAME_CACHE_MAX = 5000;
const IP_HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;

export class WebRequestBackend implements EnforcementBackend {
  readonly kind = 'webrequest' as const;
  readonly #opts: WebRequestBackendOptions;
  readonly #flavour: EngineFlavour = 'webrequest';
  #settings: ProtectionSettings | null = null;
  #lists: ListSelection = DEFAULT_SELECTION;
  /** Bumped when list versions change, so an engine built from older ones is not reused. */
  #generation = 0;
  #engine: FilterEngine | null = null;
  #engineMode: ProtectionMode | null = null;
  #engineKey: string | null = null;
  #engineLists: string[] = [];
  #building: Promise<FilterEngine> | null = null;
  #buildingKey: string | null = null;
  #status: BackendStatus = { kind: 'webrequest', ready: false, active: [], rules: null, error: null };
  /** Top-level hostname per tab, learnt from main_frame requests. */
  readonly #tabHosts = new Map<number, string>();
  /** Canonical names looked up for CNAME uncloaking. */
  readonly #cnames = new Map<string, { cname: string | null; until: number }>();
  /** Hosts each tab may load as a page although they are blocked ("proceed once"). */
  readonly #proceed = new Map<number, string>();
  readonly #requestTimes = new TimingWindow();
  #lastBuild: EngineBuild | null = null;

  perf(): EnginePerf {
    return { lastBuild: this.#lastBuild, requests: this.#requestTimes.summary() };
  }

  allowDocument(tabId: number, host: string): Promise<void> {
    this.#proceed.set(tabId, host);
    return Promise.resolve();
  }

  /** Temporary rules (tier 1): a small engine of their own, matched before site settings and lists. */
  #session: FilterEngine | null = null;
  setSessionRules(rules: readonly NetworkRule[]): Promise<void> {
    this.#session = rules.length > 0 ? new FilterEngine(rules) : null;
    return Promise.resolve();
  }

  forgetTab(tabId: number): void {
    this.#proceed.delete(tabId);
    this.#tabHosts.delete(tabId);
  }

  /** A blocked page: NoAd's blocked page when the caller provides one, else a cancel. */
  #blockDocument(d: WebRequestDetails, reason: BlockReason): BlockingResponse {
    const url = this.#opts.onDocumentBlocked?.(d, reason) ?? null;
    return url === null ? { cancel: true } : { redirectUrl: url };
  }

  /** Registers listeners synchronously: call during background start-up, before any await. */
  constructor(opts: WebRequestBackendOptions) {
    this.#opts = opts;
    const wr = opts.api.webRequest as unknown as WebRequestApi | undefined;
    if (!wr) throw new Error('webRequest is not available.');
    wr.onBeforeRequest.addListener(
      (d) => {
        const t = performance.now();
        try {
          return this.#onBeforeRequest(d);
        } finally {
          this.#requestTimes.add(performance.now() - t);
        }
      },
      { urls: ['<all_urls>'] },
      ['blocking'],
    );
    wr.onHeadersReceived.addListener(
      (d) => this.#onHeadersReceived(d),
      { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] },
      ['blocking', 'responseHeaders'],
    );
  }

  status(): BackendStatus {
    return { ...this.#status, active: [...this.#status.active] };
  }

  async apply(settings: ProtectionSettings, lists: ListSelection = DEFAULT_SELECTION): Promise<void> {
    this.#settings = settings;
    this.#lists = lists;
    if (!settings.enabled) {
      this.#status = { ...this.#status, ready: true, active: [], error: null };
      return;
    }
    await this.#ensureEngine();
  }

  async refresh(ids: readonly string[]): Promise<void> {
    // An engine that does not use these lists stays valid.
    if (this.#engine && !ids.some((id) => this.#engineLists.includes(id))) return;
    this.#generation++;
    if (this.#settings?.enabled) await this.#ensureEngine();
  }

  /** Test hook and simulator access. */
  async engine(): Promise<FilterEngine | null> {
    if (this.#building) await this.#building.catch(() => undefined);
    return this.#engine;
  }

  /** The mode the engine is built for: the strongest in use (global, or a site's own). */
  #engineModeWanted(): ProtectionMode {
    return this.#settings ? highestMode(this.#settings) : 'medium';
  }

  #currentKey(): string {
    return `${selectionKey(this.#engineModeWanted(), this.#lists)}#${this.#generation}`;
  }

  /** The engine, when it fits the current settings. */
  #readyEngine(): FilterEngine | null {
    return this.#settings && this.#engineMode === this.#engineModeWanted() ? this.#engine : null;
  }

  /** Per mode: the engine's lists a page in that mode leaves out. */
  #skipCache = new Map<string, ReadonlySet<string> | undefined>();

  /** Lists that do not count on pages of `topHost` (its mode is below the engine's). */
  #skipFor(topHost: string | null): ReadonlySet<string> | undefined {
    const settings = this.#settings;
    if (!settings || this.#engineMode === null) return undefined;
    const mode = modeForSite(settings, topHost);
    if (mode === this.#engineMode) return undefined;
    const cacheKey = `${mode}|${this.#engineKey ?? ''}`;
    if (this.#skipCache.has(cacheKey)) return this.#skipCache.get(cacheKey);
    const keep = new Set(engineListIds(mode, this.#lists));
    const skip = new Set(this.#engineLists.filter((id) => !keep.has(id)));
    const result = skip.size > 0 ? skip : undefined;
    if (this.#skipCache.size > 16) this.#skipCache.clear();
    this.#skipCache.set(cacheKey, result);
    return result;
  }

  #ensureEngine(): Promise<FilterEngine> {
    const key = this.#currentKey();
    if (this.#engine && this.#engineKey === key) return Promise.resolve(this.#engine);
    if (this.#building && this.#buildingKey === key) return this.#building;
    const mode = this.#engineModeWanted();
    const build = this.#build(mode, engineListIds(mode, this.#lists), key);
    this.#building = build;
    this.#buildingKey = key;
    return build;
  }

  /** Cache key of a list's segment: list version, parse environment and format all matter. */
  #segmentKey(id: string, version: string): string {
    return `seg/${id}/${version}/${this.#opts.target}-${this.#flavour}/${SEGMENT_FORMAT_VERSION}/${listLayer(id)}`;
  }

  /** A list's segment: from the cache when it is current, else parsed, compiled and cached. */
  async #segment(id: string, text: () => Promise<string>, hit?: { cached: number }): Promise<Segment> {
    const target = this.#opts.target === 'firefox' ? 'firefox' : 'chromium';
    const cache = this.#opts.segmentCache;
    const version =
      cache && this.#opts.listVersion ? await this.#opts.listVersion(id).catch(() => null) : null;
    const key = version === null ? null : this.#segmentKey(id, version);
    if (cache && key !== null) {
      try {
        const buf = await cache.get(key);
        if (buf) {
          const seg = deserializeSegment(buf);
          if (hit) hit.cached++;
          return seg;
        }
      } catch {
        // Unreadable or outdated: rebuild below and overwrite it.
      }
    }
    // Yield between lists so pages and other events are served while compiling.
    await new Promise((r) => setTimeout(r, 0));
    const env = defaultPreprocessorEnv(target, this.#flavour);
    const rules: NetworkRule[] = parseList(await text(), {
      listId: id,
      layer: listLayer(id),
      env,
      maxDiagnostics: 0,
    }).network;
    const segment = compileSegment(id, listLayer(id), rules);
    if (cache && key !== null) {
      const buf = serializeSegment(segment);
      void (async () => {
        await cache.put(key, buf);
        // Drop this list's older segments (previous versions or formats).
        for (const k of await cache.keys(`seg/${id}/`)) if (k !== key) await cache.delete(k);
      })().catch(() => undefined);
    }
    return segment;
  }

  async #build(mode: ProtectionMode, ids: string[], key: string): Promise<FilterEngine> {
    try {
      const started = performance.now();
      const hit = { cached: 0 };
      // All lists at once: cached segments are independent storage reads, which
      // one after another cost a round trip each (Firefox: 0.5 s for ten). Lists
      // that must be parsed still yield between them (see #segment).
      const segments: Segment[] = await Promise.all(
        ids.map((id) => {
          const generated = generatedList(id);
          const text = generated ? () => Promise.resolve(generated.text) : () => this.#opts.loadList(id);
          return this.#segment(id, text, hit);
        }),
      );
      const engine = new FilterEngine(segments, true);
      this.#lastBuild = {
        ms: Math.round(performance.now() - started),
        lists: ids.length,
        cached: hit.cached,
        at: Date.now(),
      };
      // A newer apply() or refresh() may have asked for something else meanwhile; only the latest wins.
      // Until then the previous engine keeps serving requests.
      if (this.#currentKey() === key || this.#engine === null) {
        this.#engine = engine;
        this.#engineMode = mode;
        this.#engineKey = key;
        this.#engineLists = ids;
        this.#status = {
          kind: 'webrequest',
          ready: true,
          active: ids,
          rules: engine.stats().rules,
          error: null,
        };
      }
      return engine;
    } catch (err) {
      this.#status = {
        ...this.#status,
        ready: this.#engine !== null,
        error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    } finally {
      if (this.#buildingKey === key) {
        this.#building = null;
        this.#buildingKey = null;
      }
    }
  }

  #topHost(d: WebRequestDetails): string | null {
    if (d.type === 'main_frame') return hostOf(d.url);
    const ancestors = d.frameAncestors;
    if (ancestors && ancestors.length > 0) return hostOf(ancestors[ancestors.length - 1]?.url);
    if (d.frameId === 0 && d.documentUrl) return hostOf(d.documentUrl);
    return this.#tabHosts.get(d.tabId) ?? hostOf(d.documentUrl ?? d.initiator);
  }

  /**
   * CNAME uncloaking: a request no rule matched is matched again under its
   * host's canonical name, when that is another site (a tracker disguised as
   * a first-party subdomain). Same-site canonical names are ignored.
   */
  #uncloak(
    engine: FilterEngine,
    d: WebRequestDetails,
    req: FilterRequest,
    topHost: string | null,
  ): BlockingResponse | Promise<BlockingResponse> | undefined {
    const resolve = this.#opts.resolveCname;
    const host = hostOf(d.url);
    if (!resolve || host === null || IP_HOST.test(host)) return undefined;
    const check = (cname: string | null): BlockingResponse | undefined => {
      if (cname === null || cname === host) return undefined;
      if (registrableDomain(cname) === registrableDomain(host)) return undefined;
      const u = new URL(d.url);
      u.hostname = cname;
      const decision = engine.match({ ...req, url: u.href }, this.#skipFor(topHost));
      if (decision.action !== 'block' && decision.action !== 'redirect') return undefined;
      this.#opts.onCnameBlock?.(d, decision, cname, topHost);
      return { cancel: true };
    };
    const now = Date.now();
    const hit = this.#cnames.get(host);
    if (hit && hit.until > now) return check(hit.cname);
    return resolve(host).then(
      (cname) => {
        if (this.#cnames.size >= CNAME_CACHE_MAX) this.#cnames.clear();
        this.#cnames.set(host, { cname, until: Date.now() + CNAME_TTL_MS });
        return check(cname) ?? {};
      },
      () => ({}),
    );
  }

  #decide(
    engine: FilterEngine,
    d: WebRequestDetails,
    topHost: string | null,
  ): BlockingResponse | Promise<BlockingResponse> | undefined {
    const req: FilterRequest = { url: d.url, type: mapResourceType(d.type), method: d.method };
    const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
    if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
    const skip = this.#skipFor(topHost);
    const decision = engine.match(req, skip);
    this.#opts.onDecision?.(d, decision, topHost);
    if (decision.action === 'none' && d.type !== 'main_frame' && this.#settings?.cnameUncloak === true) {
      const r = this.#uncloak(engine, d, req, topHost);
      if (r !== undefined) return r;
    }
    if (d.type === 'main_frame') {
      // `$urlskip`: go straight to where a tracking redirect would send you.
      const skipTo = engine.urlSkip(req, decision.action === 'block', trustsUrlSkip, skip);
      if (skipTo !== null) {
        this.#opts.onUrlSkip?.(d, skipTo.rule, skipTo.url);
        return { redirectUrl: skipTo.url };
      }
    }
    if (decision.action === 'redirect' && decision.redirect) {
      // A harmless stand-in (uBlock Origin's resources, bundled), so the page
      // does not break on a missing script. Unknown resource: block.
      const r = resolveRedirect(decision.redirect.resource);
      if (r !== null && (!r.trusted || trustsScriptlets(decision.redirect.rule.origin.listId))) {
        return { redirectUrl: this.#opts.api.runtime.getURL(`${WAR_DIR}/${r.name}`) };
      }
      return { cancel: true };
    }
    if (decision.action === 'block') {
      if (d.type === 'main_frame' && decision.decidedBy) {
        const r = decision.decidedBy.rule;
        return this.#blockDocument(d, {
          kind: 'rule',
          text: r.raw,
          listId: r.origin.listId,
          line: r.origin.line > 0 ? r.origin.line : null,
          inferred: false,
        });
      }
      return { cancel: true };
    }
    if (req.type === 'document' || req.type === 'subdocument') {
      const params = engine.removeParams(req, skip);
      const stripped = params ? stripParams(d.url, params) : null;
      if (stripped !== null) return { redirectUrl: stripped };
    }
    return undefined;
  }

  /**
   * The engine's decision for a request it did not see (the logger, for
   * requests the DNR backstop blocked first). Null while no engine is ready.
   */
  explain(d: Pick<WebRequestDetails, 'url' | 'type'> & Partial<WebRequestDetails>): Decision | null {
    const engine = this.#readyEngine();
    if (!engine) return null;
    const req: FilterRequest = { url: d.url, type: mapResourceType(d.type) };
    if (d.method !== undefined) req.method = d.method;
    const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
    if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
    const topHost =
      d.type === 'main_frame'
        ? hostOf(d.url)
        : d.tabId !== undefined
          ? this.#topHost(d as WebRequestDetails)
          : null;
    return engine.match(req, this.#skipFor(topHost));
  }

  #onBeforeRequest(d: WebRequestDetails): BlockingResponse | Promise<BlockingResponse> | undefined {
    if (d.type === 'main_frame' && d.tabId >= 0) {
      const h = hostOf(d.url);
      if (h !== null) this.#tabHosts.set(d.tabId, h);
    }
    const settings = this.#settings;
    if (!settings?.enabled) return undefined;
    const topHost = this.#topHost(d);
    if (topHost !== null && isSitePaused(settings.pausedSites, topHost)) return undefined;
    if (d.url.startsWith(this.#opts.api.runtime.getURL(''))) return undefined;
    // "Proceed once": the page itself loads; its requests are still filtered.
    if (d.type === 'main_frame' && hostOf(d.url) === this.#proceed.get(d.tabId)) return undefined;

    // Tier 1: temporary rules from the logger (this browser session only).
    const session = this.#session;
    if (session) {
      const req: FilterRequest = { url: d.url, type: mapResourceType(d.type), method: d.method };
      const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
      if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
      const sd = session.match(req);
      if (sd.action !== 'none') {
        this.#opts.onDecision?.(d, sd, topHost);
        if (sd.action === 'allow') return undefined;
        const r = sd.decidedBy?.rule;
        if (d.type === 'main_frame' && r) {
          return this.#blockDocument(d, {
            kind: 'rule',
            text: r.raw,
            listId: r.origin.listId,
            line: null,
            inferred: false,
          });
        }
        return { cancel: true };
      }
    }

    // Tier 2: the site's own settings, before any list.
    const host = hostOf(d.url);
    if (host !== null && ((settings.sites && settings.sites.length > 0) || settings.allowlistOnly?.enabled)) {
      const type = mapResourceType(d.type);
      const init = type === 'document' ? null : hostOf(d.documentUrl ?? d.initiator);
      const block = siteBlockFor(
        settings.sites,
        { host, type, initiatorHost: init, topHost },
        settings.allowlistOnly,
      );
      if (block) {
        this.#opts.onSiteBlock?.(d, block, topHost);
        if (d.type === 'main_frame') {
          return this.#blockDocument(d, {
            kind: 'site',
            text: describeSiteBlock(block),
            listId: null,
            line: null,
            inferred: false,
          });
        }
        return { cancel: true };
      }
    }

    const engine = this.#readyEngine();
    if (engine) return this.#decide(engine, d, topHost);
    // Engine still loading. Firefox can wait (async blocking listeners);
    // Chromium needs an answer now, so the request passes.
    if (this.#opts.target === 'firefox' && this.#building) {
      return this.#building.then(async (e) => (await this.#decide(e, d, topHost)) ?? {}).catch(() => ({}));
    }
    return undefined;
  }

  #onHeadersReceived(d: WebRequestDetails): BlockingResponse | Promise<BlockingResponse> | undefined {
    const csp = this.#cspHeaders(d);
    const html = this.#opts.htmlFilter;
    if (!html || this.#opts.target !== 'firefox' || !this.#settings?.enabled) return csp;
    const topHost = this.#topHost(d);
    if (topHost !== null && isSitePaused(this.#settings.pausedSites, topHost)) return csp;
    const filterApi = (
      this.#opts.api.webRequest as unknown as { filterResponseData?: (id: string) => StreamFilter }
    ).filterResponseData;
    if (!filterApi) return csp;
    const withTransform = (transform: HtmlTransform | null): BlockingResponse => {
      if (transform === null) return csp ?? {};
      const headers = csp?.responseHeaders ?? d.responseHeaders;
      const plan = planHtmlFilter(headers, transform);
      if (plan === null) return csp ?? {};
      try {
        plan.attach(filterApi(d.requestId));
      } catch {
        return csp ?? {};
      }
      return plan.headers ? { responseHeaders: plan.headers } : (csp ?? {});
    };
    let t: Promise<HtmlTransform | null> | HtmlTransform | null;
    try {
      t = html(d, topHost);
    } catch {
      return csp;
    }
    return t instanceof Promise ? t.then(withTransform, () => csp ?? {}) : withTransform(t);
  }

  #cspHeaders(d: WebRequestDetails): BlockingResponse | undefined {
    const settings = this.#settings;
    if (!settings?.enabled) return undefined;
    const topHost = this.#topHost(d);
    if (topHost !== null && isSitePaused(settings.pausedSites, topHost)) return undefined;
    const directives: string[] = [];
    // "Block scripts" on the site: inline scripts too.
    const host = hostOf(d.url);
    if (host !== null && scriptsOffFor(settings.sites, host)) directives.push(SCRIPTS_OFF_CSP);
    const engine = this.#readyEngine();
    if (engine) {
      const req: FilterRequest = { url: d.url, type: mapResourceType(d.type) };
      const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
      if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
      directives.push(...engine.cspDirectives(req, this.#skipFor(topHost)).directives);
    }
    if (directives.length === 0) return undefined;
    const headers = [...(d.responseHeaders ?? [])];
    for (const value of directives) headers.push({ name: 'Content-Security-Policy', value });
    return { responseHeaders: headers };
  }
}

// ------------------------------------------------------ DNR match feed ----

/** A request that a NoAd rule blocked. */
export interface BlockedRequest {
  tabId: number;
  url: string;
  /** The list (= DNR ruleset) whose rule decided. */
  listId: string;
}

/** Per ruleset, the inclusive id ranges of its blocking rules (`rulesets/blocking-ids.json`). */
export type BlockingIdIndex = Record<string, [number, number][]>;

export interface RuleMatchedInfo {
  request: {
    tabId: number;
    url: string;
    requestId?: string;
    type?: string;
    method?: string;
    frameId?: number;
  };
  rule: { ruleId: number; rulesetId: string };
}

/**
 * Reports DNR blocks through `onRuleMatchedDebug`, which Chromium offers to
 * unpacked extensions holding `declarativeNetRequestFeedback`. Allow, header
 * and query-stripping matches are filtered out with the build's id ranges.
 * Registers synchronously; returns false if the event is unavailable.
 */
export function watchDnrBlocks(
  api: ExtensionApi,
  loadIndex: () => Promise<BlockingIdIndex>,
  onBlocked: (req: BlockedRequest) => void,
  /** The list a dynamic (list-update delta) rule was added for, if it blocks. */
  dynamicOwner?: (ruleId: number) => string | null,
  /** Every match, blocking or not (the request logger). */
  onMatch?: (info: RuleMatchedInfo, blocking: boolean) => void,
): boolean {
  const event = (
    api.declarativeNetRequest as
      { onRuleMatchedDebug?: { addListener(cb: (info: RuleMatchedInfo) => void): void } } | undefined
  )?.onRuleMatchedDebug;
  if (!event) return false;
  let index: BlockingIdIndex | null = null;
  const pending: RuleMatchedInfo[] = [];
  const handle = (info: RuleMatchedInfo) => {
    if (info.rule.rulesetId === '_dynamic') {
      const listId = dynamicOwner?.(info.rule.ruleId);
      if (listId) onBlocked({ tabId: info.request.tabId, url: info.request.url, listId });
      onMatch?.(info, !!listId);
      return;
    }
    const ranges = Object.hasOwn(index!, info.rule.rulesetId) ? index![info.rule.rulesetId] : undefined;
    const blocking = ranges !== undefined && inIdRanges(ranges, info.rule.ruleId);
    onMatch?.(info, blocking);
    if (blocking) {
      onBlocked({
        tabId: info.request.tabId,
        url: info.request.url,
        listId: listOfRuleset(info.rule.rulesetId),
      });
    }
  };
  event.addListener((info) => {
    if (index) handle(info);
    else if (pending.length < 10_000) pending.push(info);
  });
  void loadIndex().then(
    (loaded) => {
      index = loaded;
      for (const info of pending.splice(0)) handle(info);
    },
    () => {
      index = {};
      pending.length = 0;
    },
  );
  return true;
}

const withoutModes = (sites: readonly SitePolicy[] | undefined): SitePolicy[] | undefined =>
  sites?.map(({ mode: _mode, ...p }) => p);

// ------------------------------------------------ Chromium Full layering ----

/**
 * Chromium Full: the static DNR rulesets stay enabled as a backstop (they
 * also cover the moments the service worker is asleep or still loading),
 * and the full engine behind blocking webRequest handles everything DNR
 * cannot express. Chromium evaluates DNR first; requests it blocks never
 * reach the webRequest listener.
 */
export class LayeredBackend implements EnforcementBackend {
  readonly kind = 'webrequest' as const;
  readonly #dnr: DnrBackend;
  readonly #engine: WebRequestBackend;

  constructor(dnr: DnrBackend, engine: WebRequestBackend) {
    this.#dnr = dnr;
    this.#engine = engine;
  }

  async apply(settings: ProtectionSettings, lists: ListSelection = DEFAULT_SELECTION): Promise<void> {
    const [dnr, engine] = await Promise.allSettled([
      // The backstop must not block what a site's lower mode allows: it runs
      // the weakest mode in use, without site modes; the engine does the rest.
      this.#dnr.apply(
        { ...settings, mode: lowestMode(settings), sites: withoutModes(settings.sites) },
        lists,
      ),
      this.#engine.apply(settings, lists),
    ]);
    if (engine.status === 'rejected') throw engine.reason;
    if (dnr.status === 'rejected') throw dnr.reason;
  }

  async refresh(ids: readonly string[]): Promise<void> {
    const [dnr, engine] = await Promise.allSettled([this.#dnr.refresh(ids), this.#engine.refresh(ids)]);
    if (engine.status === 'rejected') throw engine.reason;
    if (dnr.status === 'rejected') throw dnr.reason;
  }

  status(): BackendStatus {
    const engine = this.#engine.status();
    const dnr = this.#dnr.status();
    return {
      ...engine,
      error: engine.error ?? (dnr.error === null ? null : `DNR backstop: ${dnr.error}`),
    };
  }

  budget(): Promise<RuleBudget> {
    return this.#dnr.budget();
  }

  perf(): EnginePerf {
    return this.#engine.perf();
  }

  async allowDocument(tabId: number, host: string): Promise<void> {
    await this.#engine.allowDocument(tabId, host);
    await this.#dnr.allowDocument(tabId, host);
  }

  async setSessionRules(rules: readonly NetworkRule[]): Promise<void> {
    await this.#engine.setSessionRules(rules);
    await this.#dnr.setSessionRules(rules);
  }

  forgetTab(tabId: number): void {
    this.#engine.forgetTab(tabId);
    this.#dnr.forgetTab(tabId);
  }

  /** The webRequest side (test hook and simulator access). */
  engineBackend(): WebRequestBackend {
    return this.#engine;
  }
}

/** A DNR block reported by `getMatchedRules` (no URL: Chromium does not give one). */
export interface PolledBlock {
  tabId: number;
  listId: string;
  /** When the request was blocked (ms since epoch). */
  timeStamp: number;
}

/**
 * Blocks the engine has already counted, so the DNR poller in Chromium Full can
 * skip the same requests. When the service worker is running, Chromium reports a
 * DNR match for a request even though the engine's `onBeforeRequest` also saw and
 * cancelled it; without this, such a request would be counted twice. A polled
 * match is paired with an unpaired engine block whose timestamp is within
 * `windowMs`, in the same tab when Chromium still reports one.
 */
export class RecentEngineBlocks {
  readonly #byTab = new Map<number, number[]>();
  readonly #windowMs: number;
  readonly #maxAgeMs: number;
  readonly #maxPerTab: number;

  constructor(opts: { windowMs?: number; maxAgeMs?: number; maxPerTab?: number } = {}) {
    this.#windowMs = opts.windowMs ?? 1000;
    this.#maxAgeMs = opts.maxAgeMs ?? 15 * 60_000;
    this.#maxPerTab = opts.maxPerTab ?? 2000;
  }

  add(tabId: number, timeStamp: number): void {
    let list = this.#byTab.get(tabId);
    if (!list) this.#byTab.set(tabId, (list = []));
    list.push(timeStamp);
    if (list.length > this.#maxPerTab) list.splice(0, list.length - this.#maxPerTab);
  }

  /**
   * True (and the engine block is used up) if the engine already counted this
   * request. Chromium reports a match with tab -1 once the tab has navigated away,
   * so a tab-less match is paired with the nearest engine block in any tab.
   */
  consume(tabId: number, timeStamp: number): boolean {
    let bestTab = 0;
    let bestList: number[] | null = null;
    let best = -1;
    let bestGap = Infinity;
    const lists: [number, number[]][] =
      tabId >= 0 ? [[tabId, this.#byTab.get(tabId) ?? []]] : [...this.#byTab];
    for (const [tab, list] of lists) {
      for (let i = 0; i < list.length; i++) {
        const gap = Math.abs(list[i]! - timeStamp);
        if (gap <= this.#windowMs && gap < bestGap) {
          bestTab = tab;
          bestList = list;
          best = i;
          bestGap = gap;
        }
      }
    }
    if (!bestList) return false;
    bestList.splice(best, 1);
    if (bestList.length === 0) this.#byTab.delete(bestTab);
    return true;
  }

  prune(now: number): void {
    for (const [tabId, list] of this.#byTab) {
      const keep = list.filter((t) => now - t <= this.#maxAgeMs);
      if (keep.length === 0) this.#byTab.delete(tabId);
      else this.#byTab.set(tabId, keep);
    }
  }

  forgetTab(tabId: number): void {
    this.#byTab.delete(tabId);
  }

  /** For `storage.session`: the service worker can stop before the next poll. */
  snapshot(): [number, number[]][] {
    return [...this.#byTab].map(([tabId, list]) => [tabId, [...list]]);
  }

  /** Merges a stored snapshot; malformed entries are ignored. */
  restore(data: unknown): void {
    if (!Array.isArray(data)) return;
    for (const entry of data) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [tabId, list] = entry as [unknown, unknown];
      if (!Number.isInteger(tabId) || !Array.isArray(list)) continue;
      for (const t of list) if (typeof t === 'number' && Number.isFinite(t)) this.add(tabId as number, t);
    }
    for (const list of this.#byTab.values()) list.sort((a, b) => a - b);
  }
}

interface MatchedRulesApi {
  getMatchedRules(filter: { minTimeStamp?: number }): Promise<{
    rulesMatchedInfo: { rule: { ruleId: number; rulesetId: string }; tabId: number; timeStamp: number }[];
  }>;
}

export interface DnrBlockPollerOptions {
  api: ExtensionApi;
  loadIndex(): Promise<BlockingIdIndex>;
  onBlocked(block: PolledBlock): void;
  /** Persists the newest timestamp seen, so a restarted worker does not count twice. */
  loadCursor(): Promise<number>;
  saveCursor(timeStamp: number): Promise<void>;
  now?: () => number;
  /**
   * Chromium allows 20 `getMatchedRules` calls per 10 minutes outside user
   * gestures; one call per 31 s stays inside it.
   */
  minIntervalMs?: number;
}

/**
 * Counts DNR blocks where `onRuleMatchedDebug` is unavailable (policy-installed
 * Chromium Full): polls `getMatchedRules`, at most once per interval. Chromium
 * keeps matches for five minutes, so nothing is lost between polls.
 */
export class DnrBlockPoller {
  readonly #o: DnrBlockPollerOptions;
  readonly #interval: number;
  #last = -Infinity;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running: Promise<void> | null = null;
  #backoff = 1;

  constructor(options: DnrBlockPollerOptions) {
    this.#o = options;
    this.#interval = options.minIntervalMs ?? 31_000;
  }

  /** Asks for a poll: runs now if the interval allows, else once it does. */
  request(): void {
    if (this.#timer !== null || this.#running !== null) return;
    const now = (this.#o.now ?? Date.now)();
    const wait = this.#last + this.#interval * this.#backoff - now;
    if (wait <= 0) void this.poll();
    else
      this.#timer = setTimeout(() => {
        this.#timer = null;
        void this.poll();
      }, wait);
  }

  poll(): Promise<void> {
    this.#running ??= this.#poll().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #poll(): Promise<void> {
    const dnr = this.#o.api.declarativeNetRequest as unknown as MatchedRulesApi | undefined;
    if (!dnr?.getMatchedRules) return;
    this.#last = (this.#o.now ?? Date.now)();
    try {
      const [index, cursor] = await Promise.all([this.#o.loadIndex(), this.#o.loadCursor()]);
      const { rulesMatchedInfo } = await dnr.getMatchedRules({ minTimeStamp: cursor + 1 });
      this.#backoff = 1;
      let newest = cursor;
      for (const m of rulesMatchedInfo) {
        if (m.timeStamp <= cursor) continue;
        newest = Math.max(newest, m.timeStamp);
        const ranges = Object.hasOwn(index, m.rule.rulesetId) ? index[m.rule.rulesetId] : undefined;
        if (ranges && inIdRanges(ranges, m.rule.ruleId)) {
          this.#o.onBlocked({
            tabId: m.tabId,
            listId: listOfRuleset(m.rule.rulesetId),
            timeStamp: m.timeStamp,
          });
        }
      }
      if (newest > cursor) await this.#o.saveCursor(newest);
    } catch {
      // Quota exceeded or API failure: back off (up to 8 intervals) and retry later.
      this.#backoff = Math.min(this.#backoff * 2, 8);
    }
  }
}
