/**
 * Pop-up blocking (`$popup` filters), on every build.
 *
 * When a page opens a new tab or window, the new tab's address is checked
 * against the `$popup` filters of the opener site's lists, with the opener's
 * page as the context (`$domain=` names the opener, as in uBlock Origin). A
 * match closes the new tab. Pop-ups often open blank and then navigate, or
 * hop through redirects: the tab's next navigations are checked too, for a
 * few seconds after it opened.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import type { NetworkRule } from '@noad/shared-types';

/** How long after it opened a new tab's navigations are still checked. */
export const POPUP_WATCH_MS = 5000;

export interface PopupBlock {
  /** The tab of the page that opened the pop-up. */
  openerTabId: number;
  openerUrl: string;
  /** The address the pop-up was going to. */
  url: string;
  rule: NetworkRule;
}

export interface PopupGuardDeps {
  api: ExtensionApi;
  /** The `$popup` rule blocking `url` for a page at `opener`, or null. */
  popupRule(url: string, opener: string): Promise<NetworkRule | null>;
  /** The top page address of a tab, or null when unknown. */
  tabUrl(tabId: number): Promise<string | null>;
  onBlocked?(block: PopupBlock): void;
  now?: () => number;
}

function isWeb(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://');
}

export class PopupGuard {
  readonly #deps: PopupGuardDeps;
  /** New tabs still watched: opener and the end of the watch. */
  readonly #watched = new Map<number, { openerTabId: number; opener: string; until: number }>();
  #blocked = 0;

  constructor(deps: PopupGuardDeps) {
    this.#deps = deps;
  }

  /** Listens to the browser. False when it lacks the events or `tabs.remove`. */
  start(): boolean {
    const nav = this.#deps.api.webNavigation;
    if (!nav?.onCreatedNavigationTarget || !this.#deps.api.tabs.remove) return false;
    nav.onCreatedNavigationTarget.addListener((d) => void this.opened(d).catch(() => undefined));
    nav.onBeforeNavigate?.addListener((d) => {
      if (d.frameId === 0) void this.navigated(d.tabId, d.url).catch(() => undefined);
    });
    nav.onCommitted.addListener((d) => {
      if (d.frameId === 0) void this.navigated(d.tabId, d.url).catch(() => undefined);
    });
    this.#deps.api.tabs.onRemoved?.addListener((tabId) => this.#watched.delete(tabId));
    return true;
  }

  /** Pop-ups closed since the background started. */
  get blocked(): number {
    return this.#blocked;
  }

  #now(): number {
    return this.#deps.now?.() ?? Date.now();
  }

  /** A page opened a new tab. Returns true when it was closed. */
  async opened(d: { sourceTabId: number; tabId: number; url: string }): Promise<boolean> {
    const opener = await this.#deps.tabUrl(d.sourceTabId);
    if (opener === null || !isWeb(opener)) return false;
    this.#watched.set(d.tabId, { openerTabId: d.sourceTabId, opener, until: this.#now() + POPUP_WATCH_MS });
    return this.navigated(d.tabId, d.url);
  }

  /** A watched tab navigates (or commits). Returns true when it was closed. */
  async navigated(tabId: number, url: string): Promise<boolean> {
    const w = this.#watched.get(tabId);
    if (w === undefined) return false;
    if (this.#now() > w.until) {
      this.#watched.delete(tabId);
      return false;
    }
    if (!isWeb(url)) return false; // about:blank first, then the real address
    const rule = await this.#deps.popupRule(url, w.opener);
    if (rule === null || !this.#watched.has(tabId)) return false;
    this.#watched.delete(tabId);
    await this.#deps.api.tabs.remove?.(tabId).catch(() => undefined); // already closed
    this.#blocked++;
    this.#deps.onBlocked?.({ openerTabId: w.openerTabId, openerUrl: w.opener, url, rule });
    return true;
  }
}
