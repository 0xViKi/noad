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
import {
  compileSegment,
  type Decision,
  deserializeSegment,
  FilterEngine,
  type FilterRequest,
  type Segment,
  SEGMENT_FORMAT_VERSION,
  serializeSegment,
} from '@noad/filter-engine';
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

  /** Cache key of a list's segment: list version, parse environment and format all matter. */
  #segmentKey(id: string, version: string): string {
    return `seg/${id}/${version}/${this.#opts.target}-${this.#flavour}/${SEGMENT_FORMAT_VERSION}`;
  }

  /** A list's segment: from the cache when it is current, else parsed, compiled and cached. */
  async #segment(id: string, text: () => Promise<string>): Promise<Segment> {
    const target = this.#opts.target === 'firefox' ? 'firefox' : 'chromium';
    const cache = this.#opts.segmentCache;
    const version =
      cache && this.#opts.listVersion ? await this.#opts.listVersion(id).catch(() => null) : null;
    const key = version === null ? null : this.#segmentKey(id, version);
    if (cache && key !== null) {
      try {
        const buf = await cache.get(key);
        if (buf) return deserializeSegment(buf);
      } catch {
        // Unreadable or outdated: rebuild below and overwrite it.
      }
    }
    // Yield between lists so pages and other events are served while compiling.
    await new Promise((r) => setTimeout(r, 0));
    const env = defaultPreprocessorEnv(target, this.#flavour);
    const rules: NetworkRule[] = parseList(await text(), {
      listId: id,
      layer: 'subscription',
      env,
      maxDiagnostics: 0,
    }).network;
    const segment = compileSegment(id, 'subscription', rules);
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

  async #build(mode: ProtectionMode): Promise<FilterEngine> {
    const ids = listsForMode(mode).map((e) => e.id);
    try {
      const segments: Segment[] = [];
      for (const id of ids) segments.push(await this.#segment(id, () => this.#opts.loadList(id)));
      if (mode === 'aggressive') {
        segments.push(await this.#segment(AGGRESSIVE_RULES.id, () => Promise.resolve(AGGRESSIVE_RULES.text)));
        ids.push(AGGRESSIVE_RULES.id);
      }
      const engine = new FilterEngine(segments, true);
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

  async apply(settings: ProtectionSettings): Promise<void> {
    const [dnr, engine] = await Promise.allSettled([this.#dnr.apply(settings), this.#engine.apply(settings)]);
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
          this.#o.onBlocked({ tabId: m.tabId, listId: m.rule.rulesetId, timeStamp: m.timeStamp });
        }
      }
      if (newest > cursor) await this.#o.saveCursor(newest);
    } catch {
      // Quota exceeded or API failure: back off (up to 8 intervals) and retry later.
      this.#backoff = Math.min(this.#backoff * 2, 8);
    }
  }
}
