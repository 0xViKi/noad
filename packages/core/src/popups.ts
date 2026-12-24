/**
 * Pop-up blocking, on every build.
 *
 * When a page opens a new tab or window, NoAd decides in this order:
 *
 * 1. The opener site's pop-up policy (Popup → Site): `allow` lets every
 *    pop-up through, `block` closes every one.
 * 2. `$popup` filters: the new tab's address is checked against the filters
 *    of the opener site's lists, with the opener's page as the context
 *    (`$domain=` names the opener, as in uBlock Origin).
 * 3. The pop-up guard (Medium mode and up): a new tab to another site is
 *    closed when the user's last click was not on a link to that site, for
 *    example a click on a video that opens an ad. The content script of the
 *    frame that opened the tab tells when and where the user last clicked;
 *    without that (no site access, no recent click) the guard does nothing.
 *    Sign-in, payment and share windows of well-known services are let
 *    through.
 *
 * Pop-ups often open blank and then navigate, or hop through redirects: the
 * tab's next navigations are checked against the filters too, for a few
 * seconds after it opened. The guard checks only the first web address.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import { registrableDomain } from '@noad/filter-engine';
import type { NetworkRule, PopupPolicy } from '@noad/shared-types';

/** How long after it opened a new tab's navigations are still checked. */
export const POPUP_WATCH_MS = 5000;
/** A click older than this does not explain a pop-up (the guard then does nothing). */
export const POPUP_CLICK_MS = 5000;
/** Blocked pop-ups kept per tab (popup Site tab, notice). */
export const POPUP_RECENT_MAX = 20;

/**
 * Sites whose windows a page opens from a button, not a link: sign-in,
 * payment and sharing. The guard never closes these (filters still apply).
 */
export const POPUP_GUARD_SAFE_SITES: readonly string[] = [
  // Sign-in
  'google.com',
  'apple.com',
  'microsoftonline.com',
  'live.com',
  'microsoft.com',
  'github.com',
  'gitlab.com',
  'okta.com',
  'auth0.com',
  'yahoo.com',
  'amazon.com',
  // Payment
  'paypal.com',
  'stripe.com',
  'klarna.com',
  // Sharing
  'facebook.com',
  'twitter.com',
  'x.com',
  'linkedin.com',
  'reddit.com',
  'pinterest.com',
  'whatsapp.com',
  'wa.me',
  't.me',
  'telegram.me',
  'tumblr.com',
  'bsky.app',
];

/** Why a pop-up was closed. */
export type PopupReason =
  { kind: 'filter'; rule: NetworkRule } | { kind: 'site' } | { kind: 'guard'; link: string | null };

export interface PopupBlock {
  /** The tab of the page that opened the pop-up. */
  openerTabId: number;
  openerUrl: string;
  /** The address the pop-up was going to. */
  url: string;
  reason: PopupReason;
}

/** A blocked pop-up as the popup and the notice show it. */
export interface RecentPopup extends PopupBlock {
  id: number;
  at: number;
}

/** The last trusted click in a frame, as its content script saw it. */
export interface ClickInfo {
  /** The link (or form) address the click was on; null: not a link. */
  href: string | null;
  /** Milliseconds since the click. */
  age: number;
}

export interface PopupSettings {
  /** The site's policy, or null (filters and the guard decide). */
  site: PopupPolicy | null;
  /** NoAd is on for the site and in Medium mode or above. */
  guard: boolean;
}

export interface PopupGuardDeps {
  api: ExtensionApi;
  /** The `$popup` rule blocking `url` for a page at `opener`, or null. */
  popupRule(url: string, opener: string): Promise<NetworkRule | null>;
  /** The top page address of a tab, or null when unknown. */
  tabUrl(tabId: number): Promise<string | null>;
  /** The opener site's policy and whether the guard is on there. */
  settings?(opener: string): Promise<PopupSettings>;
  /** The last trusted click in a frame (from its content script), or null. */
  lastClick?(tabId: number, frameId: number): Promise<ClickInfo | null>;
  onBlocked?(block: RecentPopup): void;
  now?: () => number;
}

function isWeb(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://');
}

function siteOf(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return host === '' ? null : registrableDomain(host);
  } catch {
    return null;
  }
}

/**
 * The guard's verdict on a new tab to `url` from a page at `opener`: null to
 * let it through, or the reason to close it. Exported for tests.
 */
export function guardVerdict(url: string, opener: string, click: ClickInfo | null): PopupReason | null {
  const to = siteOf(url);
  const from = siteOf(opener);
  if (to === null || from === null || to === from) return null;
  if (POPUP_GUARD_SAFE_SITES.includes(to)) return null;
  if (click === null || click.age > POPUP_CLICK_MS) return null; // no evidence either way
  if (click.href !== null && siteOf(click.href) === to) return null; // a link to that site
  return { kind: 'guard', link: click.href !== null && isWeb(click.href) ? click.href : null };
}

interface Watch {
  openerTabId: number;
  opener: string;
  until: number;
  /** The frame that opened the tab (its last click). */
  frameId: number;
  /** The guard still has to check the first web address. */
  guard: boolean;
  /** `allow` policy: nothing is checked. */
  allowed: boolean;
}

export class PopupGuard {
  readonly #deps: PopupGuardDeps;
  /** New tabs still watched. */
  readonly #watched = new Map<number, Watch>();
  /** Blocked pop-ups per opener tab, newest last. */
  readonly #recent = new Map<number, RecentPopup[]>();
  #blocked = 0;
  #ids = 0;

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
    this.#deps.api.tabs.onRemoved?.addListener((tabId) => this.forgetTab(tabId));
    return true;
  }

  forgetTab(tabId: number): void {
    this.#watched.delete(tabId);
    this.#recent.delete(tabId);
  }

  /** Pop-ups closed since the background started. */
  get blocked(): number {
    return this.#blocked;
  }

  /** Pop-ups closed for pages in a tab, newest first. */
  recent(tabId: number): RecentPopup[] {
    return [...(this.#recent.get(tabId) ?? [])].reverse();
  }

  /** A blocked pop-up of a tab, by its id. */
  find(tabId: number, id: number): RecentPopup | undefined {
    return this.#recent.get(tabId)?.find((p) => p.id === id);
  }

  #now(): number {
    return this.#deps.now?.() ?? Date.now();
  }

  /** A page opened a new tab. Returns true when it was closed. */
  async opened(d: {
    sourceTabId: number;
    sourceFrameId?: number;
    tabId: number;
    url: string;
  }): Promise<boolean> {
    const opener = await this.#deps.tabUrl(d.sourceTabId);
    if (opener === null || !isWeb(opener)) return false;
    const s = (await this.#deps.settings?.(opener).catch(() => null)) ?? { site: null, guard: false };
    const w: Watch = {
      openerTabId: d.sourceTabId,
      opener,
      until: this.#now() + POPUP_WATCH_MS,
      frameId: d.sourceFrameId ?? 0,
      guard: s.guard && s.site === null,
      allowed: s.site === 'allow',
    };
    if (w.allowed) return false;
    this.#watched.set(d.tabId, w);
    if (s.site === 'block') return this.#close(d.tabId, w, d.url, { kind: 'site' });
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
    if (!this.#watched.has(tabId)) return false; // closed or decided meanwhile
    if (rule !== null) return this.#close(tabId, w, url, { kind: 'filter', rule });
    if (!w.guard) return false;
    w.guard = false; // the first web address only
    const click = (await this.#deps.lastClick?.(w.openerTabId, w.frameId).catch(() => null)) ?? null;
    const verdict = guardVerdict(url, w.opener, click);
    if (verdict === null || !this.#watched.has(tabId)) return false;
    return this.#close(tabId, w, url, verdict);
  }

  async #close(tabId: number, w: Watch, url: string, reason: PopupReason): Promise<boolean> {
    this.#watched.delete(tabId);
    await this.#deps.api.tabs.remove?.(tabId).catch(() => undefined); // already closed
    this.#blocked++;
    const block: RecentPopup = {
      id: ++this.#ids,
      at: this.#now(),
      openerTabId: w.openerTabId,
      openerUrl: w.opener,
      url: isWeb(url) ? url : '',
      reason,
    };
    const list = this.#recent.get(w.openerTabId) ?? [];
    list.push(block);
    if (list.length > POPUP_RECENT_MAX) list.shift();
    this.#recent.set(w.openerTabId, list);
    this.#deps.onBlocked?.(block);
    return true;
  }
}
