/**
 * NoAd's blocked page (P5.5c): what was blocked in each tab, and "proceed
 * once". The page only reads the record of its own tab, so a web page that
 * opens `blocked.html` itself gets nothing to show and nothing to proceed to.
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import type { BlockReason, BlockedInfo } from '@noad/shared-types';

export const BLOCKED_PAGE = 'blocked.html';
const SESSION_PREFIX = 'blocked:';

export interface BlockedPageDeps {
  api: ExtensionApi;
  /** Lets the tab load the page on `host` (the backend's session override). */
  allowDocument?(tabId: number, host: string): Promise<void>;
  now?: () => number;
}

function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

export class BlockedPageService {
  readonly #d: BlockedPageDeps;
  /** Memory first; storage.session keeps records across service-worker restarts. */
  readonly #records = new Map<number, BlockedInfo>();
  /** Called for each blocked page (the activity log, the popup's messages). */
  onRecord: ((info: BlockedInfo, tabId: number) => unknown) | null = null;
  /** Private windows (Chromium): NoAd's page cannot open there; this shows the block another way. */
  onPrivate: ((tabId: number, info: BlockedInfo) => Promise<void>) | null = null;

  constructor(deps: BlockedPageDeps) {
    this.#d = deps;
  }

  /** The blocked page's address. */
  pageUrl(): string {
    return this.#d.api.runtime.getURL(BLOCKED_PAGE);
  }

  /** Records a blocked page in a tab. Returns false for addresses NoAd does not show. */
  record(tabId: number, url: string, reason: BlockReason | null, afterError = false): boolean {
    const host = hostOf(url);
    if (host === null || tabId < 0) return false;
    const info: BlockedInfo = {
      url,
      host,
      reason,
      time: (this.#d.now ?? Date.now)(),
      ...(afterError ? { afterError: true } : {}),
    };
    this.#records.set(tabId, info);
    this.onRecord?.(info, tabId);
    void this.#d.api.storage.session?.set({ [`${SESSION_PREFIX}${tabId}`]: info }).catch(() => undefined);
    return true;
  }

  /** The page has two addresses: `getURL` gives one that changes (`use_dynamic_url`), errors name the fixed one. */
  isPage(url: string): boolean {
    return url === this.pageUrl() || url === `chrome-extension://${this.#d.api.runtime.id}/${BLOCKED_PAGE}`;
  }

  /** Chromium: the tab shows the browser's error page for a page NoAd recorded. Shows NoAd's instead. */
  async show(tabId: number): Promise<void> {
    const info = await this.info({ tabId });
    if (!info) return;
    const { tabs } = this.#d.api;
    if (this.onPrivate && (await tabs.get?.(tabId))?.incognito === true) return this.onPrivate(tabId, info);
    await tabs.update?.(tabId, { url: this.pageUrl() });
  }

  async info(ctx: Pick<RpcCallContext, 'tabId'>): Promise<BlockedInfo | null> {
    if (ctx.tabId === undefined) return null;
    const mem = this.#records.get(ctx.tabId);
    if (mem) return mem;
    const key = `${SESSION_PREFIX}${ctx.tabId}`;
    const stored = (await this.#d.api.storage.session?.get(key).catch(() => undefined))?.[key];
    return isInfo(stored) ? stored : null;
  }

  /** "Proceed once": the tab may load that page until it closes. Returns the address to open. */
  async proceed(ctx: Pick<RpcCallContext, 'tabId'>): Promise<{ url: string }> {
    const info = await this.info(ctx);
    if (!info || ctx.tabId === undefined) throw new Error('Nothing was blocked in this tab.');
    await this.allow(ctx.tabId, info.host);
    return { url: info.url };
  }

  /** The tab may load pages of `host` until it closes. */
  async allow(tabId: number, host: string): Promise<void> {
    if (!this.#d.allowDocument) throw new Error('This browser cannot make an exception for one tab.');
    await this.#d.allowDocument(tabId, host);
    this.forgetTab(tabId);
  }

  forgetTab(tabId: number): void {
    this.#records.delete(tabId);
    void this.#d.api.storage.session?.remove(`${SESSION_PREFIX}${tabId}`).catch(() => undefined);
  }
}

function isInfo(x: unknown): x is BlockedInfo {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return typeof o['url'] === 'string' && typeof o['host'] === 'string' && typeof o['time'] === 'number';
}
