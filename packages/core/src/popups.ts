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
 * tab's next navigations are checked too, for a few seconds after it opened.
 * A tab that starts on the opener's own site and then goes to another one is
 * closed by the guard, unless the user clicked the link that opened it (sites
 * use their own redirect links) or clicked in the new tab. A tab that starts
 * with a tracking redirect of the opener's own site which NoAd skips (a button
 * on Instagram that opens l.instagram.com/?u=…) goes where the user wanted;
 * another site's redirect does not count, so an ad cannot hide behind one.
 *
 * Tab-under: a page opens a new tab and sends its own tab to an ad. For a few
 * seconds after a pop-up the guard watches the opener too: it stops such a
 * navigation, or loads the page again when the ad already replaced it.
 */
import type { ExtensionApi, NavigationCommit } from '@noad/browser-adapters';
import { registrableDomain } from '@noad/filter-engine';
import type { NetworkRule, PopupPolicy } from '@noad/shared-types';

/** How long after it opened a new tab's navigations are still checked. */
export const POPUP_WATCH_MS = 5000;
/** A click older than this does not explain a pop-up (the guard then does nothing). */
export const POPUP_CLICK_MS = 5000;
/** How long after a pop-up its opener's own navigations are checked (tab-under). */
export const POPUP_UNDER_MS = 3000;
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
  | { kind: 'filter'; rule: NetworkRule }
  | { kind: 'site' }
  /** `under`: the page sent its own tab there after it opened a pop-up. */
  | { kind: 'guard'; link: string | null; under?: true };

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
  /** NoAd skips this address: a tracking redirect whose target it can read (`$urlskip`). */
  isRedirect?(url: string): Promise<boolean>;
  /** The top page address of a tab, or null when unknown. */
  tabUrl(tabId: number): Promise<string | null>;
  /** The opener site's policy and whether the guard is on there. */
  settings?(opener: string): Promise<PopupSettings>;
  /** The last trusted click in a tab, the frame that opened the pop-up first, or null. */
  lastClick?(tabId: number, frameId: number): Promise<ClickInfo | null>;
  /** Asks the page in a tab to stop a navigation that has not replaced it yet. */
  stopNavigation?(tabId: number): Promise<unknown>;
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

/** The click was on a link (or form) to this address; the query and hash may differ. */
function clickedLinkTo(click: ClickInfo | null, url: string): boolean {
  if (click === null || click.href === null) return false;
  try {
    const a = new URL(click.href);
    const b = new URL(url);
    return a.origin === b.origin && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

/** The user made this navigation in the browser's own controls (address bar, bookmark, back). */
export function byBrowserControls(d: NavigationCommit): boolean {
  const q = d.transitionQualifiers ?? [];
  return (
    q.includes('from_address_bar') ||
    q.includes('forward_back') ||
    ['typed', 'auto_bookmark', 'generated', 'keyword', 'reload'].includes(d.transitionType ?? '')
  );
}

interface OpenedTab {
  sourceTabId: number;
  sourceFrameId?: number;
  tabId: number;
  url: string;
}

interface Watch {
  openerTabId: number;
  opener: string;
  since: number;
  until: number;
  /** The guard still checks the tab's addresses. */
  guard: boolean;
  /** The click that opened the tab. */
  click: Promise<ClickInfo | null>;
  /** The first web address, or null while the tab is blank. */
  first: string | null;
  /** It started with a tracking redirect of the opener's own site. */
  ownRedirect: Promise<boolean>;
  /** `allow` policy: nothing is checked. */
  allowed: boolean;
}

/** The tab of a page that opened a pop-up (tab-under check). */
interface Under {
  until: number;
  frameId: number;
  /** The page and the click that opened the pop-up; null: the guard is off there. */
  page: Promise<{ opener: string; click: ClickInfo | null } | null>;
  /** The ad address the page is on its way to, once the guard decided. */
  ad: string | null;
}

export class PopupGuard {
  readonly #deps: PopupGuardDeps;
  /** New tabs still watched. */
  readonly #watched = new Map<number, Watch>();
  /** New tabs NoAd still asks about (slow while the background wakes): the addresses they went to meanwhile. */
  readonly #opening = new Map<number, { url: string; committed: boolean }[]>();
  /** Tabs whose page just opened a pop-up. */
  readonly #under = new Map<number, Under>();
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
      if (d.frameId !== 0) return;
      void this.navigated(d.tabId, d.url).catch(() => undefined);
      void this.openerLeaving(d.tabId, d.url).catch(() => undefined);
    });
    nav.onCommitted.addListener((d) => {
      if (d.frameId !== 0) return;
      if (byBrowserControls(d)) {
        this.#watched.delete(d.tabId);
        this.#opening.delete(d.tabId);
        this.#under.delete(d.tabId);
        return;
      }
      void this.navigated(d.tabId, d.url, true).catch(() => undefined);
      void this.openerLeft(d.tabId, d.url).catch(() => undefined);
    });
    this.#deps.api.tabs.onRemoved?.addListener((tabId) => this.forgetTab(tabId));
    return true;
  }

  forgetTab(tabId: number): void {
    this.#opening.delete(tabId);
    this.#watched.delete(tabId);
    this.#under.delete(tabId);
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
  async opened(d: OpenedTab): Promise<boolean> {
    const hops: { url: string; committed: boolean }[] = [];
    this.#opening.set(d.tabId, hops);
    try {
      return await this.#opened(d, hops);
    } finally {
      if (this.#opening.get(d.tabId) === hops) this.#opening.delete(d.tabId);
    }
  }

  async #opened(d: OpenedTab, hops: { url: string; committed: boolean }[]): Promise<boolean> {
    const since = this.#now();
    const frameId = d.sourceFrameId ?? 0;
    // The opener can leave at once: watch it before anything is awaited.
    let settle: (page: Awaited<Under['page']>) => void = () => undefined;
    const under: Under = {
      until: since + POPUP_UNDER_MS,
      frameId,
      page: new Promise((resolve) => (settle = resolve)),
      ad: null,
    };
    this.#under.set(d.sourceTabId, under);
    const off = () => {
      settle(null);
      if (this.#under.get(d.sourceTabId) === under) this.#under.delete(d.sourceTabId);
    };
    const opener = await this.#deps.tabUrl(d.sourceTabId);
    if (opener === null || !isWeb(opener)) {
      off();
      return false;
    }
    const s = (await this.#deps.settings?.(opener).catch(() => null)) ?? { site: null, guard: false };
    // Ask now: the opener's page may be gone a moment later.
    const watchOpener = s.guard && s.site !== 'allow';
    const click = watchOpener ? this.#click(d.sourceTabId, frameId) : Promise.resolve(null);
    if (watchOpener) void click.then((c) => settle({ opener, click: c }));
    else off();
    const w: Watch = {
      openerTabId: d.sourceTabId,
      opener,
      since,
      until: since + POPUP_WATCH_MS,
      guard: s.guard && s.site === null,
      click,
      first: null,
      ownRedirect: Promise.resolve(false),
      allowed: s.site === 'allow',
    };
    // Not there any more: the user took the tab elsewhere, or closed it.
    if (w.allowed || this.#opening.get(d.tabId) !== hops) return false;
    this.#opening.delete(d.tabId);
    this.#watched.set(d.tabId, w);
    if (s.site === 'block') return this.#close(d.tabId, w, d.url, { kind: 'site' });
    // In order: the first address, then where the tab went while NoAd asked.
    if (await this.navigated(d.tabId, d.url)) return true;
    for (const h of hops) if (await this.navigated(d.tabId, h.url, h.committed)) return true;
    return false;
  }

  async #click(tabId: number, frameId: number): Promise<ClickInfo | null> {
    return (await this.#deps.lastClick?.(tabId, frameId).catch(() => null)) ?? null;
  }

  /**
   * A watched tab navigates (`committed`: the new page is there, after any
   * redirects). Returns true when it was closed.
   */
  async navigated(tabId: number, url: string, committed = false): Promise<boolean> {
    const w = this.#watched.get(tabId);
    if (w === undefined) {
      this.#opening.get(tabId)?.push({ url, committed });
      return false;
    }
    if (this.#now() > w.until) {
      this.#watched.delete(tabId);
      return false;
    }
    if (!isWeb(url)) return false; // about:blank first, then the real address
    const isFirst = w.first === null;
    w.first ??= url;
    if (isFirst && w.guard && siteOf(url) === siteOf(w.opener))
      w.ownRedirect = this.#deps.isRedirect?.(url).catch(() => false) ?? w.ownRedirect;
    const first = w.first;
    // The user clicked in the new tab: what it opens next is their choice.
    if (!isFirst && !committed && w.guard) {
      const own = await this.#click(tabId, 0);
      if (own !== null && own.age < this.#now() - w.since) w.guard = false;
    }
    const rule = await this.#deps.popupRule(url, w.opener);
    if (!this.#watched.has(tabId)) return false; // closed or decided meanwhile
    if (rule !== null) return this.#close(tabId, w, url, { kind: 'filter', rule });
    // Later addresses are judged once they commit: a redirect hop is not the end.
    if (!w.guard || (!isFirst && (!committed || url === first))) return false;
    const click = await w.click;
    const verdict = guardVerdict(url, w.opener, click);
    if (await w.ownRedirect) w.guard = false;
    if (!this.#watched.has(tabId)) return false;
    if (verdict !== null && w.guard) return this.#close(tabId, w, url, verdict);
    // Done when the tab went somewhere the user chose; a tab that starts on the
    // opener's own site is watched on, unless the user clicked its link.
    if (siteOf(url) !== siteOf(w.opener) || clickedLinkTo(click, first)) w.guard = false;
    return false;
  }

  #underOf(tabId: number): Under | undefined {
    const u = this.#under.get(tabId);
    if (u !== undefined && this.#now() > u.until) {
      this.#under.delete(tabId);
      return undefined;
    }
    return u;
  }

  /**
   * The page that opened a pop-up starts to leave for `url`. Returns true when
   * the guard asked it to stay (tab-under).
   */
  async openerLeaving(tabId: number, url: string): Promise<boolean> {
    const u = this.#underOf(tabId);
    if (u === undefined || !isWeb(url)) return false;
    const page = await u.page;
    if (page === null || this.#under.get(tabId) !== u) return false;
    // A newer click (the user went on in the old tab) counts before the first one.
    const click = (await this.#click(tabId, u.frameId)) ?? page.click;
    if (this.#under.get(tabId) !== u) return false;
    const verdict = guardVerdict(url, page.opener, click);
    if (verdict === null) {
      if (siteOf(url) !== siteOf(page.opener) || clickedLinkTo(click, url)) this.#under.delete(tabId);
      return false;
    }
    const again = u.ad !== null;
    u.ad = url;
    u.until = this.#now() + POPUP_WATCH_MS; // a slow ad server
    await this.#deps.stopNavigation?.(tabId).catch(() => undefined);
    if (!again) this.#underBlocked(tabId, page.opener, url, verdict);
    return true;
  }

  /** The page that opened a pop-up is gone; `url` took its place. True when it was sent back. */
  async openerLeft(tabId: number, url: string): Promise<boolean> {
    const u = this.#underOf(tabId);
    if (u === undefined || !isWeb(url)) return false;
    const page = await u.page;
    if (page === null || this.#under.get(tabId) !== u) return false;
    const verdict = guardVerdict(url, page.opener, page.click);
    if (verdict === null) return false;
    this.#under.delete(tabId);
    await this.#deps.api.tabs.update?.(tabId, { url: page.opener });
    if (u.ad === null) this.#underBlocked(tabId, page.opener, url, verdict);
    return true;
  }

  #underBlocked(tabId: number, opener: string, url: string, reason: PopupReason): void {
    if (reason.kind !== 'guard') return;
    this.#record(tabId, opener, url, { ...reason, under: true });
  }

  async #close(tabId: number, w: Watch, url: string, reason: PopupReason): Promise<boolean> {
    this.#watched.delete(tabId);
    await this.#deps.api.tabs.remove?.(tabId).catch(() => undefined); // already closed
    this.#record(w.openerTabId, w.opener, url, reason);
    return true;
  }

  #record(openerTabId: number, openerUrl: string, url: string, reason: PopupReason): void {
    this.#blocked++;
    const block: RecentPopup = {
      id: ++this.#ids,
      at: this.#now(),
      openerTabId,
      openerUrl,
      url: isWeb(url) ? url : '',
      reason,
    };
    const list = this.#recent.get(openerTabId) ?? [];
    list.push(block);
    if (list.length > POPUP_RECENT_MAX) list.shift();
    this.#recent.set(openerTabId, list);
    this.#deps.onBlocked?.(block);
  }
}
