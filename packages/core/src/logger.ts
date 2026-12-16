/**
 * Request logger (ARCHITECTURE §8): what NoAd did with each request, for the
 * dashboard's Logger section. Memory only: a ring buffer of the last
 * `capacity` requests, and only while a logger view is reading (a read keeps
 * capture on for `activeMs`). Nothing is written to storage.
 *
 * Sources, by build:
 * - Firefox and Chromium Full: the engine reports its decision for every
 *   request (`decision`), so the rule shown is the one that decided
 *   (*observed*). On Chromium Full, a request the DNR backstop blocked never
 *   reaches the engine: the engine is asked afterwards which rule it would
 *   use (*inferred*).
 * - Chromium Standard: observe-only webRequest events show each request and
 *   its fate (`request`, `failed`, `redirected`); `onRuleMatchedDebug`
 *   (unpacked installs) names the DNR rule (`dnrMatch`, *observed*).
 */
import { type ExtensionApi, SITE_SETTINGS_LIST } from '@noad/browser-adapters';
import type { Decision } from '@noad/filter-engine';
import { registrableDomain } from '@noad/filter-engine';
import { describeNote, parseCosmeticFilter, parseNetworkFilter } from '@noad/rule-parser';
import type { LogEntry, LogOutcome, LogRule } from '@noad/shared-types';

/** The fields of a webRequest event the logger uses. */
export interface LoggedRequest {
  requestId: string;
  url: string;
  type: string;
  method?: string;
  tabId: number;
  frameId?: number;
  timeStamp?: number;
  initiator?: string;
  documentUrl?: string;
}

/** What a DNR rule turned out to be (from the ruleset file or the dynamic rules). */
export interface DnrRuleInfo {
  text: string;
  listId: string;
  action: string;
}

export interface RequestLoggerOptions {
  capacity?: number;
  /** Capture stays on this long after the last read. */
  activeMs?: number;
  now?: () => number;
  /** NoAd's own resources (redirect stand-ins, pages) are not logged as requests. */
  isOwnUrl(url: string): boolean;
  /** Looks up a DNR rule reported by `onRuleMatchedDebug`. */
  describeDnr?(rulesetId: string, ruleId: number): Promise<DnrRuleInfo | null>;
  /** Asks the engine which rule it would use (Chromium Full, for DNR backstop blocks). */
  infer?(request: LoggedRequest, page: string | null): Decision | null;
  /** Called when capture stops (caches can be dropped). */
  onIdle?(): void;
}

export const LOGGER_CAPACITY = 5000;
export const LOGGER_ACTIVE_MS = 15_000;
/** Longest URL kept per entry. */
const MAX_URL = 4096;
/** Chromium's error for a request an extension (or the browser's own blocker) cancelled. */
const BLOCKED_BY_CLIENT = 'net::ERR_BLOCKED_BY_CLIENT';

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

const ruleOf = (d: NonNullable<Decision['decidedBy']>): LogRule => ({
  text: d.rule.raw,
  listId: d.rule.origin.listId,
  line: d.rule.origin.line > 0 ? d.rule.origin.line : null,
  exception: d.rule.exception,
});

const OUTCOME: Record<Decision['action'], LogOutcome> = {
  none: 'passed',
  allow: 'allowed',
  block: 'blocked',
  redirect: 'redirected',
};

export class RequestLogger {
  readonly capacity: number;
  readonly #o: RequestLoggerOptions;
  readonly #activeMs: number;
  #entries: LogEntry[] = [];
  readonly #byRequest = new Map<string, LogEntry>();
  /** Top-level hostname per tab. */
  readonly #pages = new Map<number, string>();
  #nextId = 1;
  #rev = 0;
  /** Highest revision among entries dropped from the buffer. */
  #droppedRev = 0;
  #lastRead = -Infinity;
  #idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: RequestLoggerOptions) {
    this.#o = opts;
    this.capacity = opts.capacity ?? LOGGER_CAPACITY;
    this.#activeMs = opts.activeMs ?? LOGGER_ACTIVE_MS;
  }

  #now(): number {
    return (this.#o.now ?? Date.now)();
  }

  /** True while a logger view is reading. Event handlers return at once otherwise. */
  get capturing(): boolean {
    return this.#now() - this.#lastRead < this.#activeMs;
  }

  /** The tab's page, learnt from its top-level navigations. */
  setPage(tabId: number, url: string): void {
    const h = hostOf(url);
    if (h !== null && tabId >= 0) this.#pages.set(tabId, h);
  }

  forgetTab(tabId: number): void {
    this.#pages.delete(tabId);
  }

  #touch(e: LogEntry): void {
    e.rev = ++this.#rev;
  }

  /** The entry for a request, created on first sight. Null when not capturing or not logged. */
  #entry(d: LoggedRequest, page?: string | null): LogEntry | null {
    if (d.type === 'main_frame') this.setPage(d.tabId, d.url);
    if (!this.capturing) return null;
    const known = this.#byRequest.get(d.requestId);
    if (known) return known;
    if (this.#o.isOwnUrl(d.url)) return null;
    const pageHost = page ?? (d.type === 'main_frame' ? hostOf(d.url) : (this.#pages.get(d.tabId) ?? null));
    const host = hostOf(d.url);
    const e: LogEntry = {
      id: this.#nextId++,
      rev: 0,
      time: Math.round(d.timeStamp ?? this.#now()),
      tabId: d.tabId,
      page: pageHost,
      url: d.url.length > MAX_URL ? `${d.url.slice(0, MAX_URL)}…` : d.url,
      type: d.type,
      method: (d.method ?? 'GET').toUpperCase(),
      thirdParty:
        pageHost === null || host === null ? null : registrableDomain(host) !== registrableDomain(pageHost),
      outcome: 'passed',
      rule: null,
      attribution: null,
      note: null,
    };
    this.#touch(e);
    this.#entries.push(e);
    this.#byRequest.set(d.requestId, e);
    this.#evict();
    return e;
  }

  #evict(): void {
    while (this.#entries.length > this.capacity) {
      const e = this.#entries.shift()!;
      if (e.rev > this.#droppedRev) this.#droppedRev = e.rev;
      for (const [id, x] of this.#byRequest) {
        if (x === e) {
          this.#byRequest.delete(id);
          break;
        }
      }
    }
  }

  /** A request seen by an observer (webRequest onBeforeRequest, not blocking). */
  request(d: LoggedRequest): void {
    this.#entry(d);
  }

  /** The engine's decision (Firefox, Chromium Full). */
  decision(d: LoggedRequest, decision: Decision, page: string | null): void {
    const e = this.#entry(d, page);
    if (!e) return;
    e.outcome = OUTCOME[decision.action];
    if (decision.decidedBy) {
      e.rule = ruleOf(decision.decidedBy);
      e.attribution = 'observed';
    }
    if (decision.action === 'redirect' && decision.redirect) e.note = `Served ${decision.redirect.resource}`;
    this.#touch(e);
  }

  /** CNAME uncloaking: a rule matched the host's canonical name, so the request was blocked. */
  cnameBlock(d: LoggedRequest, decision: Decision, cname: string, page: string | null): void {
    const e = this.#entry(d, page);
    if (!e) return;
    e.outcome = 'blocked';
    if (decision.decidedBy) e.rule = ruleOf(decision.decidedBy);
    e.attribution = 'observed';
    e.note = `CNAME: ${hostOf(d.url) ?? d.url} → ${cname}`;
    this.#touch(e);
  }

  /** A site setting (tier 2) blocked the request, before any list. */
  siteBlock(d: LoggedRequest, text: string, page: string | null): void {
    const e = this.#entry(d, page);
    if (!e) return;
    e.outcome = 'blocked';
    e.rule = { text, listId: SITE_SETTINGS_LIST, line: null, exception: false };
    e.attribution = 'observed';
    this.#touch(e);
  }

  /** HTML filtering removed elements from a document (Firefox). */
  htmlFiltered(d: LoggedRequest, removed: number, rules: readonly string[]): void {
    const e = this.#byRequest.get(d.requestId);
    if (!e || !this.capturing) return;
    const shown = rules.slice(0, 3).map((r) => `##^${r}`);
    if (rules.length > 3) shown.push(`+${rules.length - 3} more`);
    e.note = `HTML filtering removed ${removed} element${removed === 1 ? '' : 's'}: ${shown.join(', ')}`;
    this.#touch(e);
  }

  /** The request was redirected (Chromium Standard: by a DNR rule). */
  redirected(d: LoggedRequest, redirectUrl: string): void {
    const e = this.#byRequest.get(d.requestId);
    if (!e || !this.capturing) return;
    if (this.#o.isOwnUrl(redirectUrl)) {
      e.outcome = 'redirected';
      e.note = `Served ${redirectUrl.slice(redirectUrl.lastIndexOf('/') + 1)}`;
    } else if (e.rule !== null && e.note === null) {
      e.note = 'Address changed (parameters removed)';
    } else {
      return;
    }
    this.#touch(e);
  }

  /** The request failed. Only cancellations by a blocker matter here. */
  failed(d: LoggedRequest, error: string): void {
    if (error !== BLOCKED_BY_CLIENT) return;
    const e = this.#entry(d);
    if (!e || e.outcome === 'blocked' || e.outcome === 'redirected') return;
    e.outcome = 'blocked';
    if (e.rule === null) {
      const inferred = this.#o.infer?.(d, e.page) ?? null;
      if (inferred?.decidedBy && (inferred.action === 'block' || inferred.action === 'redirect')) {
        e.rule = ruleOf(inferred.decidedBy);
        e.attribution = 'inferred';
        e.note = 'Blocked by the DNR backstop before the engine saw it.';
      } else {
        e.note =
          'No NoAd rule was reported for this block: the browser, another extension, or a missed report.';
      }
    }
    this.#touch(e);
  }

  /** Chromium's `onRuleMatchedDebug`: a NoAd DNR rule matched the request. */
  dnrMatch(d: LoggedRequest, rulesetId: string, ruleId: number, blocking: boolean): void {
    const e = this.#entry(d);
    if (!e) return;
    const known = e.rule !== null && e.attribution === 'observed';
    if (!known || blocking) {
      e.rule = { text: `DNR rule ${ruleId} (${rulesetId})`, listId: rulesetId, line: null, exception: false };
      e.attribution = 'observed';
      if (blocking && e.outcome !== 'redirected') e.outcome = 'blocked';
      if (e.note?.startsWith('No NoAd rule')) e.note = null;
      this.#touch(e);
    }
    if (!this.#o.describeDnr) return;
    void this.#o.describeDnr(rulesetId, ruleId).then(
      (info) => {
        if (!info || e.rule?.text !== `DNR rule ${ruleId} (${rulesetId})`) return;
        const exception = info.action === 'allow' || info.action === 'allowAllRequests';
        e.rule = { text: info.text, listId: info.listId, line: null, exception };
        if (exception && e.outcome === 'passed') e.outcome = 'allowed';
        if (info.action === 'redirect' && e.outcome === 'passed' && e.note === null) {
          e.note = 'Address changed (parameters removed)';
        }
        this.#touch(e);
      },
      () => undefined,
    );
  }

  /** Entries changed since revision `since`, oldest first. Keeps capture on. */
  read(since: number): { entries: LogEntry[]; rev: number; overflowed: boolean } {
    this.#lastRead = this.#now();
    if (this.#idleTimer !== null) clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => this.#idle(), this.#activeMs + 1000);
    const entries = this.#entries.filter((e) => e.rev > since).map((e) => ({ ...e }));
    return { entries, rev: this.#rev, overflowed: since > 0 && this.#droppedRev > since };
  }

  clear(): void {
    this.#entries = [];
    this.#byRequest.clear();
    this.#droppedRev = this.#rev;
  }

  /** Capture stopped: free memory. */
  #idle(): void {
    this.#idleTimer = null;
    if (this.capturing) return;
    this.clear();
    this.#o.onIdle?.();
  }
}

/** A DNR rule (as in a ruleset file or `getDynamicRules`), in words. */
export function describeDnrRule(rule: {
  action?: { type?: string; redirect?: object };
  condition?: object;
}): string {
  const c = (rule.condition ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof c['urlFilter'] === 'string') parts.push(c['urlFilter']);
  else if (typeof c['regexFilter'] === 'string') parts.push(`/${c['regexFilter']}/`);
  const list = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]).map(String) : null);
  const fmt = (xs: string[]) =>
    xs.length > 5 ? `${xs.slice(0, 5).join(', ')} +${xs.length - 5}` : xs.join(', ');
  const req = list('requestDomains');
  if (req) parts.push(`to ${fmt(req)}`);
  const init = list('initiatorDomains');
  if (init) parts.push(`on ${fmt(init)}`);
  const exInit = list('excludedInitiatorDomains');
  if (exInit) parts.push(`not on ${fmt(exInit)}`);
  const types = list('resourceTypes');
  if (types) parts.push(fmt(types));
  if (c['domainType'] === 'thirdParty') parts.push('third-party');
  if (c['domainType'] === 'firstParty') parts.push('first-party');
  const type = rule.action?.type ?? 'block';
  const redirect = rule.action?.redirect as { extensionPath?: string; transform?: unknown } | undefined;
  const path = redirect?.extensionPath;
  if (redirect?.transform !== undefined) return `remove parameters: ${parts.join(' · ') || 'all requests'}`;
  return `${type}${path ? ` → ${path.slice(path.lastIndexOf('/') + 1)}` : ''}: ${parts.join(' · ') || 'all requests'}`;
}

/**
 * Checks a rule made in the logger before it goes to "My filters": exactly
 * one network rule (block or exception). Cosmetic rules come from the picker.
 */
export function checkLoggerFilter(text: string): { ok: true; filter: string } | { ok: false; error: string } {
  const filter = text.trim();
  if (filter === '') return { ok: false, error: 'The rule is empty.' };
  if (/[\r\n]/.test(filter)) return { ok: false, error: 'Write one rule only.' };
  if (filter.length > 2048) return { ok: false, error: 'The rule is too long.' };
  if (filter.startsWith('!') || filter.startsWith('['))
    return { ok: false, error: 'This is a comment, not a rule.' };
  const origin = { listId: 'custom-myfilters', line: 1, layer: 'user' } as const;
  if (parseCosmeticFilter(filter, origin) !== null) {
    return { ok: false, error: 'The logger makes network rules. Use the element picker to hide elements.' };
  }
  const parsed = parseNetworkFilter(filter, origin);
  if (parsed.rule === null) return { ok: false, error: 'NoAd cannot read this rule.' };
  return { ok: true, filter };
}

/**
 * Checks a rule typed in Dashboard → Rules for "My filters": one network or
 * cosmetic rule NoAd can read. Scriptlet rules are refused: NoAd runs
 * scriptlets only from lists it trusts.
 */
export function checkUserRule(text: string): { ok: true; filter: string } | { ok: false; error: string } {
  const filter = text.trim();
  if (filter === '') return { ok: false, error: 'The rule is empty.' };
  if (/[\r\n]/.test(filter)) return { ok: false, error: 'Write one rule only.' };
  if (filter.length > 2048) return { ok: false, error: 'The rule is too long.' };
  if (filter.startsWith('!') || filter.startsWith('['))
    return { ok: false, error: 'This is a comment, not a rule.' };
  const origin = { listId: 'custom-myfilters', line: 1, layer: 'user' } as const;
  const cosmetic = parseCosmeticFilter(filter, origin);
  if (cosmetic !== null) {
    if (cosmetic.rule === null) return { ok: false, error: unreadable(cosmetic.notes) };
    if (cosmetic.rule.kind === 'scriptlet')
      return { ok: false, error: 'Scriptlet rules run only from trusted lists, not from My filters.' };
    return { ok: true, filter };
  }
  const parsed = parseNetworkFilter(filter, origin);
  if (parsed.rule === null) return { ok: false, error: unreadable(parsed.notes) };
  return { ok: true, filter };
}

const unreadable = (notes: readonly Parameters<typeof describeNote>[0][]) =>
  notes[0] ? `NoAd cannot read this rule: ${describeNote(notes[0])}.` : 'NoAd cannot read this rule.';

type Listener<A extends unknown[]> = { addListener(cb: (...a: A) => void, ...rest: unknown[]): void };
interface ObserveApi {
  onBeforeRequest: Listener<[LoggedRequest]>;
  onBeforeRedirect: Listener<[LoggedRequest & { redirectUrl: string }]>;
  onErrorOccurred: Listener<[LoggedRequest & { error: string }]>;
}

/**
 * Registers the logger's observe-only webRequest listeners (no `blocking`:
 * they never change a request). Each returns at once unless the logger is
 * capturing. Returns false when webRequest is not available (Chromium
 * Standard before the optional permission is granted): call again once it is.
 */
export function observeRequests(api: ExtensionApi, logger: RequestLogger): boolean {
  const wr = api.webRequest as unknown as ObserveApi | undefined;
  if (!wr?.onBeforeRequest) return false;
  if (observed.has(wr)) return true;
  observed.add(wr);
  const filter = { urls: ['<all_urls>'] };
  wr.onBeforeRequest.addListener((d) => {
    if (d.type === 'main_frame') logger.setPage(d.tabId, d.url);
    if (logger.capturing) logger.request(d);
  }, filter);
  wr.onBeforeRedirect.addListener((d) => {
    if (logger.capturing) logger.redirected(d, d.redirectUrl);
  }, filter);
  wr.onErrorOccurred.addListener((d) => {
    if (logger.capturing) logger.failed(d, d.error);
  }, filter);
  return true;
}
const observed = new WeakSet<object>();
