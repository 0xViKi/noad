/**
 * Enforcement backends: turn protection settings (on/off, mode, paused
 * sites) into blocking. Tier 0 of ARCHITECTURE §5.4 lives here.
 *
 *  - DnrBackend (Chromium Standard): bundled static rulesets, switched per
 *    mode; a dynamic `allowAllRequests` rule at priority 9000 for paused sites.
 *  - WebRequestBackend (Firefox, Chromium Full): the in-memory FilterEngine
 *    behind a blocking webRequest listener.
 */
import { AGGRESSIVE_RULES, listsForMode, rulesetIdsForMode } from '@noad/catalog';
import { type Decision, FilterEngine, type FilterRequest } from '@noad/filter-engine';
import { type DnrRule, PAUSE_PRIORITY, inIdRanges } from '@noad/rule-compiler';
import { type EngineFlavour, defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import type {
  BackendStatus,
  NetworkRule,
  ProtectionMode,
  ProtectionSettings,
  ResourceType,
} from '@noad/shared-types';
import type { EventLike, ExtensionApi } from './api.ts';

export interface EnforcementBackend {
  readonly kind: BackendStatus['kind'];
  apply(settings: ProtectionSettings): Promise<void>;
  status(): BackendStatus;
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
  getDynamicRules(): Promise<{ id: number }[]>;
  updateDynamicRules(options: { addRules?: DnrRule[]; removeRuleIds?: number[] }): Promise<void>;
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

export class DnrBackend implements EnforcementBackend {
  readonly kind = 'dnr' as const;
  readonly #dnr: DnrApi;
  readonly #available: Set<string>;
  #status: BackendStatus = { kind: 'dnr', ready: false, active: [], rules: null, error: null };
  #queue: Promise<unknown> = Promise.resolve();

  constructor(api: ExtensionApi) {
    if (!api.declarativeNetRequest) throw new Error('declarativeNetRequest is not available.');
    this.#dnr = api.declarativeNetRequest as unknown as DnrApi;
    const manifest = api.runtime.getManifest() as {
      declarative_net_request?: { rule_resources?: { id: string }[] };
    };
    this.#available = new Set((manifest.declarative_net_request?.rule_resources ?? []).map((r) => r.id));
  }

  status(): BackendStatus {
    return { ...this.#status, active: [...this.#status.active] };
  }

  apply(settings: ProtectionSettings): Promise<void> {
    const run = this.#queue.then(() => this.#apply(settings));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #apply(settings: ProtectionSettings): Promise<void> {
    try {
      const want = settings.enabled
        ? rulesetIdsForMode(settings.mode).filter((id) => this.#available.has(id))
        : [];
      const current = await this.#dnr.getEnabledRulesets();
      const enable = want.filter((id) => !current.includes(id));
      const disable = current.filter((id) => !want.includes(id));
      if (enable.length > 0 || disable.length > 0) {
        await this.#dnr.updateEnabledRulesets({ enableRulesetIds: enable, disableRulesetIds: disable });
      }
      const dynamic = await this.#dnr.getDynamicRules();
      const add =
        settings.enabled && settings.pausedSites.length > 0 ? [pauseRule(settings.pausedSites)] : [];
      const remove = dynamic.some((r) => r.id === PAUSE_RULE_ID) ? [PAUSE_RULE_ID] : [];
      if (add.length > 0 || remove.length > 0)
        await this.#dnr.updateDynamicRules({ removeRuleIds: remove, addRules: add });
      this.#status = {
        kind: 'dnr',
        ready: true,
        active: await this.#dnr.getEnabledRulesets(),
        rules: null,
        error: null,
      };
    } catch (err) {
      this.#status = {
        ...this.#status,
        ready: false,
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

export interface WebRequestBackendOptions {
  api: ExtensionApi;
  target: 'firefox' | 'chromium-full';
  /** Reads a bundled list snapshot. */
  loadList(id: string): Promise<string>;
  /** Called for every request the engine decided (for statistics and the logger). */
  onDecision?(details: WebRequestDetails, decision: Decision, topHost: string | null): void;
}

export class WebRequestBackend implements EnforcementBackend {
  readonly kind = 'webrequest' as const;
  readonly #opts: WebRequestBackendOptions;
  readonly #flavour: EngineFlavour = 'webrequest';
  #settings: ProtectionSettings | null = null;
  #engine: FilterEngine | null = null;
  #engineMode: ProtectionMode | null = null;
  #building: Promise<FilterEngine> | null = null;
  #buildingMode: ProtectionMode | null = null;
  #status: BackendStatus = { kind: 'webrequest', ready: false, active: [], rules: null, error: null };
  /** Top-level hostname per tab, learnt from main_frame requests. */
  readonly #tabHosts = new Map<number, string>();

  /** Registers listeners synchronously: call during background start-up, before any await. */
  constructor(opts: WebRequestBackendOptions) {
    this.#opts = opts;
    const wr = opts.api.webRequest as unknown as WebRequestApi | undefined;
    if (!wr) throw new Error('webRequest is not available.');
    wr.onBeforeRequest.addListener((d) => this.#onBeforeRequest(d), { urls: ['<all_urls>'] }, ['blocking']);
    wr.onHeadersReceived.addListener(
      (d) => this.#onHeadersReceived(d),
      { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] },
      ['blocking', 'responseHeaders'],
    );
  }

  status(): BackendStatus {
    return { ...this.#status, active: [...this.#status.active] };
  }

  async apply(settings: ProtectionSettings): Promise<void> {
    this.#settings = settings;
    if (!settings.enabled) {
      this.#status = { ...this.#status, ready: true, active: [], error: null };
      return;
    }
    await this.#ensureEngine(settings.mode);
  }

  /** Test hook and simulator access. */
  async engine(): Promise<FilterEngine | null> {
    if (this.#building) await this.#building.catch(() => undefined);
    return this.#engine;
  }

  #ensureEngine(mode: ProtectionMode): Promise<FilterEngine> {
    if (this.#engine && this.#engineMode === mode) return Promise.resolve(this.#engine);
    if (this.#building && this.#buildingMode === mode) return this.#building;
    const build = this.#build(mode);
    this.#building = build;
    this.#buildingMode = mode;
    return build;
  }

  async #build(mode: ProtectionMode): Promise<FilterEngine> {
    const target = this.#opts.target === 'firefox' ? 'firefox' : 'chromium';
    const env = defaultPreprocessorEnv(target, this.#flavour);
    const ids = listsForMode(mode).map((e) => e.id);
    try {
      const texts = await Promise.all(ids.map((id) => this.#opts.loadList(id)));
      const rules: NetworkRule[] = [];
      texts.forEach((text, i) => {
        const listId = ids[i] ?? '';
        rules.push(...parseList(text, { listId, layer: 'subscription', env, maxDiagnostics: 0 }).network);
      });
      if (mode === 'aggressive') {
        rules.push(
          ...parseList(AGGRESSIVE_RULES.text, { listId: AGGRESSIVE_RULES.id, layer: 'subscription', env })
            .network,
        );
        ids.push(AGGRESSIVE_RULES.id);
      }
      const engine = new FilterEngine(rules);
      // A newer apply() may have asked for another mode meanwhile; only the latest wins.
      if (this.#settings?.mode === mode || this.#engine === null) {
        this.#engine = engine;
        this.#engineMode = mode;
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
        ready: false,
        error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    }
  }

  #topHost(d: WebRequestDetails): string | null {
    if (d.type === 'main_frame') return hostOf(d.url);
    const ancestors = d.frameAncestors;
    if (ancestors && ancestors.length > 0) return hostOf(ancestors[ancestors.length - 1]?.url);
    if (d.frameId === 0 && d.documentUrl) return hostOf(d.documentUrl);
    return this.#tabHosts.get(d.tabId) ?? hostOf(d.documentUrl ?? d.initiator);
  }

  #decide(engine: FilterEngine, d: WebRequestDetails, topHost: string | null): BlockingResponse | undefined {
    const req: FilterRequest = { url: d.url, type: mapResourceType(d.type), method: d.method };
    const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
    if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
    const decision = engine.match(req);
    this.#opts.onDecision?.(d, decision, topHost);
    if (decision.action === 'block' || decision.action === 'redirect') {
      // Redirect resources are not bundled yet (Phase 5): block instead.
      return { cancel: true };
    }
    if (req.type === 'document' || req.type === 'subdocument') {
      const params = engine.removeParams(req);
      const stripped = params ? stripParams(d.url, params) : null;
      if (stripped !== null) return { redirectUrl: stripped };
    }
    return undefined;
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

    const engine = this.#engineMode === settings.mode ? this.#engine : null;
    if (engine) return this.#decide(engine, d, topHost);
    // Engine still loading. Firefox can wait (async blocking listeners);
    // Chromium needs an answer now, so the request passes.
    if (this.#opts.target === 'firefox' && this.#building) {
      return this.#building.then((e) => this.#decide(e, d, topHost) ?? {}).catch(() => ({}));
    }
    return undefined;
  }

  #onHeadersReceived(d: WebRequestDetails): BlockingResponse | undefined {
    const settings = this.#settings;
    const engine = this.#engine;
    if (!settings?.enabled || !engine || this.#engineMode !== settings.mode) return undefined;
    const topHost = this.#topHost(d);
    if (topHost !== null && isSitePaused(settings.pausedSites, topHost)) return undefined;
    const req: FilterRequest = { url: d.url, type: mapResourceType(d.type) };
    const initiator = d.type === 'main_frame' ? undefined : (d.documentUrl ?? d.initiator);
    if (initiator !== undefined && initiator !== 'null') req.initiator = initiator;
    const { directives } = engine.cspDirectives(req);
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

interface RuleMatchedInfo {
  request: { tabId: number; url: string };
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
): boolean {
  const event = (
    api.declarativeNetRequest as
      { onRuleMatchedDebug?: { addListener(cb: (info: RuleMatchedInfo) => void): void } } | undefined
  )?.onRuleMatchedDebug;
  if (!event) return false;
  let index: BlockingIdIndex | null = null;
  const pending: RuleMatchedInfo[] = [];
  const handle = (info: RuleMatchedInfo) => {
    const ranges = Object.hasOwn(index!, info.rule.rulesetId) ? index![info.rule.rulesetId] : undefined;
    if (ranges && inIdRanges(ranges, info.rule.ruleId)) {
      onBlocked({ tabId: info.request.tabId, url: info.request.url, listId: info.rule.rulesetId });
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
