/**
 * HTTPS upgrade (S4). With the setting on, a DNR session rule loads pages
 * that were asked for over http over https instead (top-level pages of public
 * host names only: not IP addresses, `localhost` or single-label names).
 * When the https page cannot load, NoAd remembers the site on a fallback list
 * (in this browser only) and loads the page over http again.
 *
 * DNR applies `upgradeScheme` only where NoAd has site access, so the
 * Chromium Standard and Firefox builds need all-sites access for it.
 */
import { ALL_SITES_ORIGIN, type ExtensionApi } from '@noad/browser-adapters';
import { analyzeHostname } from '@noad/security-engine';
import type { Config, HttpsView } from '@noad/shared-types';

/** Session rule id (session rules: proceed 1000+, temporary 100 000+, probe 999 999). */
export const HTTPS_RULE_ID = 900_000;
const KEY = 'noad.https.fallbacks';
export const MAX_FALLBACKS = 500;
/** Low: any allow, block or pause rule wins over the upgrade. */
const PRIORITY = 1;
/** http:// + a host with a dot and a letter after it (not an IP, not a single label). */
export const UPGRADE_REGEX =
  '^http://[a-z0-9-]+(\\.[a-z0-9-]+)*\\.[a-z0-9-]*[a-z][a-z0-9-]*(:[0-9]+)?([/?#]|$)';
/** Private-use names that never have public certificates. */
const LOCAL_SUFFIXES = ['local', 'localhost', 'internal', 'lan', 'home.arpa', 'intranet', 'corp'];
/** Navigation errors that are not "https does not work here". */
const NOT_A_FAILURE = new Set(['net::ERR_ABORTED', 'net::ERR_BLOCKED_BY_CLIENT', 'NS_BINDING_ABORTED']);

interface SessionDnr {
  updateSessionRules(o: { addRules?: unknown[]; removeRuleIds?: number[] }): Promise<void>;
}

export interface HttpsDeps {
  api: ExtensionApi;
  config: () => Promise<Config>;
  /** Activity log entry when NoAd falls back to http for a site. */
  onFallback?: (site: string) => void;
}

export class HttpsUpgrade {
  readonly #d: HttpsDeps;
  #fallbacks: string[] | null = null;
  #on = false;
  #error: string | null = null;
  /** Per tab: the http address NoAd upgraded, until the https load commits or fails. */
  readonly #pending = new Map<number, string>();
  #queue: Promise<void> = Promise.resolve();

  constructor(deps: HttpsDeps) {
    this.#d = deps;
  }

  get #dnr(): SessionDnr | null {
    const dnr = this.#d.api.declarativeNetRequest as unknown as Partial<SessionDnr> | undefined;
    return typeof dnr?.updateSessionRules === 'function' ? (dnr as SessionDnr) : null;
  }

  start(): void {
    const nav = this.#d.api.webNavigation;
    nav?.onBeforeNavigate?.addListener((d) => {
      if (d.frameId !== 0) return;
      if (this.#on && d.url.startsWith('http://') && new RegExp(UPGRADE_REGEX, 'i').test(d.url)) {
        this.#pending.set(d.tabId, d.url);
      } else if (!d.url.startsWith('https://')) {
        this.#pending.delete(d.tabId);
      }
    });
    nav?.onCommitted.addListener((d) => {
      if (d.frameId === 0) this.#pending.delete(d.tabId);
    });
    nav?.onErrorOccurred?.addListener((d) => {
      if (d.frameId !== 0) return;
      const original = this.#pending.get(d.tabId);
      this.#pending.delete(d.tabId);
      if (original === undefined || NOT_A_FAILURE.has(d.error) || !d.url.startsWith('https://')) return;
      if (hostOf(d.url) !== hostOf(original)) return;
      void this.#fallBack(d.tabId, original);
    });
  }

  async #load(): Promise<string[]> {
    if (this.#fallbacks) return this.#fallbacks;
    const got: Record<string, unknown> = await this.#d.api.storage.local.get(KEY).catch(() => ({}));
    const v = got[KEY];
    this.#fallbacks = Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
    return this.#fallbacks;
  }

  async #fallBack(tabId: number, url: string): Promise<void> {
    const host = hostOf(url);
    if (host === null) return;
    const site = analyzeHostname(host).registrable;
    const list = await this.#load();
    if (!list.includes(site)) {
      this.#fallbacks = [...list, site].slice(-MAX_FALLBACKS);
      await this.#d.api.storage.local.set({ [KEY]: this.#fallbacks });
      this.#d.onFallback?.(site);
    }
    await this.sync();
    await this.#d.api.tabs.update?.(tabId, { url }).catch(() => undefined);
  }

  /** Applies the rule for the current setting and fallback list. */
  sync(): Promise<void> {
    const run = this.#queue.then(async () => {
      const dnr = this.#dnr;
      const config = await this.#d.config();
      const want = config.privacy.httpsUpgrade && config.protection.enabled;
      if (!dnr) {
        this.#on = false;
        this.#error = want ? 'This browser does not support NoAd’s HTTPS upgrade.' : null;
        return;
      }
      try {
        await dnr.updateSessionRules({
          removeRuleIds: [HTTPS_RULE_ID],
          addRules: want ? [httpsRule(await this.#load())] : [],
        });
        this.#on = want;
        this.#error = null;
      } catch (e) {
        this.#on = false;
        this.#error = e instanceof Error ? e.message : String(e);
      }
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async view(): Promise<HttpsView> {
    await this.#queue;
    const access = await this.#d.api.permissions.contains({ origins: [ALL_SITES_ORIGIN] }).catch(() => false);
    return {
      active: this.#on,
      needsAllSites: !access,
      fallbacks: [...(await this.#load())],
      error: this.#error,
    };
  }

  async clear(): Promise<HttpsView> {
    this.#fallbacks = [];
    await this.#d.api.storage.local.remove(KEY);
    await this.sync();
    return this.view();
  }
}

export function httpsRule(fallbacks: readonly string[]) {
  return {
    id: HTTPS_RULE_ID,
    priority: PRIORITY,
    action: { type: 'upgradeScheme' },
    condition: {
      regexFilter: UPGRADE_REGEX,
      resourceTypes: ['main_frame'],
      excludedRequestDomains: [...LOCAL_SUFFIXES, ...fallbacks],
    },
  };
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}
