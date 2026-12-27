/**
 * `$urlskip` on Chromium: DNR sends a tracking redirect to NoAd's skip page
 * (the redirect's own address is never loaded). The page asks here where to
 * go. The address it replaced is the tab's last page load: from DNR's match
 * report when the browser gives one (unpacked installs), else from
 * `webNavigation.onBeforeNavigate`.
 *
 * A private window cannot open the skip page (the extension has one profile for
 * both): the browser blocks it, and NoAd opens the target in the tab itself.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import type { NetworkRule } from '@noad/shared-types';

/** How long a page-load address stays usable for the skip page. */
const NAV_TTL_MS = 30_000;
/** Where DNR sends a tracking redirect (rule-compiler, `URLSKIP_PAGE`). */
const SKIP_PAGE = 'skip.html';
/** A second fallback for the same tab within this time is a loop: stop. */
const FALLBACK_GAP_MS = 10_000;

export interface UrlSkipDeps {
  api: ExtensionApi;
  target(url: string): Promise<{ url: string; rule: NetworkRule } | null>;
  /** Lets the page load once in this tab (the blocked page's "Proceed once"). */
  allowDocument?(tabId: number, host: string): Promise<void>;
  onSkipped?(tabId: number, from: string, to: string, rule: NetworkRule): void;
  now?: () => number;
}

export interface UrlSkipAnswer {
  /** Where to go: the target, or the original address (let through once). Null: nowhere. */
  go: string | null;
  /** The address the redirect would have loaded. */
  original: string | null;
  skipped: boolean;
}

const isWeb = (url: string) => url.startsWith('https://') || url.startsWith('http://');

export class UrlSkipService {
  readonly #d: UrlSkipDeps;
  readonly #navs = new Map<number, { url: string; at: number }>();
  readonly #fallbacks = new Map<number, number>();

  constructor(deps: UrlSkipDeps) {
    this.#d = deps;
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  start(): void {
    this.#d.api.webNavigation?.onBeforeNavigate?.addListener((n) => {
      if (n.frameId === 0) this.navigated(n.tabId, n.url);
    });
    this.#d.api.webNavigation?.onErrorOccurred?.addListener((n) => {
      if (n.frameId !== 0 || n.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
      if (!this.#isSkipPage(n.url)) return;
      void this.resolve(n.tabId)
        .then(({ go }) => (go === null ? undefined : this.#d.api.tabs.update?.(n.tabId, { url: go })))
        .catch(() => undefined); // the tab was closed
    });
    this.#d.api.tabs.onRemoved?.addListener((tabId) => {
      this.#navs.delete(tabId);
      this.#fallbacks.delete(tabId);
    });
  }

  /** The page has two addresses: `getURL` gives one that changes (`use_dynamic_url`), errors name the fixed one. */
  #isSkipPage(url: string): boolean {
    const { runtime } = this.#d.api;
    return url === runtime.getURL(SKIP_PAGE) || url === `chrome-extension://${runtime.id}/${SKIP_PAGE}`;
  }

  /** A page load starts in a tab (or DNR matched one: the more exact address). */
  navigated(tabId: number, url: string): void {
    if (tabId >= 0 && isWeb(url)) this.#navs.set(tabId, { url, at: this.#now() });
  }

  async resolve(tabId: number | undefined): Promise<UrlSkipAnswer> {
    const nav = tabId === undefined ? undefined : this.#navs.get(tabId);
    if (tabId === undefined || nav === undefined || this.#now() - nav.at > NAV_TTL_MS) {
      return { go: null, original: null, skipped: false };
    }
    this.#navs.delete(tabId);
    const t = await this.#d.target(nav.url).catch(() => null);
    if (t !== null) {
      this.#d.onSkipped?.(tabId, nav.url, t.url, t.rule);
      return { go: t.url, original: nav.url, skipped: true };
    }
    // No target (the address had no usable parameter): load the page itself once.
    const last = this.#fallbacks.get(tabId);
    if ((last !== undefined && this.#now() - last < FALLBACK_GAP_MS) || !this.#d.allowDocument) {
      return { go: null, original: nav.url, skipped: false };
    }
    this.#fallbacks.set(tabId, this.#now());
    try {
      await this.#d.allowDocument(tabId, new URL(nav.url).hostname);
    } catch {
      return { go: null, original: nav.url, skipped: false };
    }
    return { go: nav.url, original: nav.url, skipped: false };
  }
}
