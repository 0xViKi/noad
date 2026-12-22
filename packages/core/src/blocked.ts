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
  /** Called for each blocked page (the activity log). */
  onRecord: ((info: BlockedInfo) => void) | null = null;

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
    this.onRecord?.(info);
    void this.#d.api.storage.session?.set({ [`${SESSION_PREFIX}${tabId}`]: info }).catch(() => undefined);
    return true;
  }

  async info(ctx: RpcCallContext): Promise<BlockedInfo | null> {
    if (ctx.tabId === undefined) return null;
    const mem = this.#records.get(ctx.tabId);
    if (mem) return mem;
    const key = `${SESSION_PREFIX}${ctx.tabId}`;
    const stored = (await this.#d.api.storage.session?.get(key).catch(() => undefined))?.[key];
    return isInfo(stored) ? stored : null;
  }

  /** "Proceed once": the tab may load that page until it closes. Returns the address to open. */
  async proceed(ctx: RpcCallContext): Promise<{ url: string }> {
    const info = await this.info(ctx);
    if (!info || ctx.tabId === undefined) throw new Error('Nothing was blocked in this tab.');
    if (!this.#d.allowDocument) throw new Error('This browser cannot make an exception for one tab.');
    await this.#d.allowDocument(ctx.tabId, info.host);
    this.forgetTab(ctx.tabId);
    return { url: info.url };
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
