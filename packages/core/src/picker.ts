/**
 * Element picker (Banish in the UI), background side (ARCHITECTURE §4, item 3).
 *
 * The popup starts a session for its tab: NoAd injects `picker.js` into the
 * top frame (isolated world; `activeTab` gives access even without site
 * access) and hands it a random token with the page's site and domain. The
 * page script shows the picker (a bar in a closed shadow root) and saves
 * with the token. The background accepts the token only from the top frame
 * of that tab, takes the site from the browser (never from the page), checks
 * the filter again and saves it to "My filters".
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { checkPickerFilter } from '@noad/cosmetic-engine';
import { analyzeHostname } from '@noad/security-engine';
import type { ToolLook } from '@noad/shared-types';

interface ScriptingApi {
  executeScript(details: {
    target: { tabId: number; frameIds?: number[] };
    files?: string[];
    func?: (...args: never[]) => unknown;
    args?: unknown[];
  }): Promise<unknown>;
  insertCSS(details: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER';
  }): Promise<void>;
  removeCSS?(details: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER';
  }): Promise<void>;
}

export interface PickerServiceDeps {
  api: ExtensionApi;
  myFilters: {
    addMyFilter(filter: string): Promise<string[]>;
    removeMyFilter(filter: string): Promise<string[]>;
  };
  /** The dashboard's look for the picker panel (Dashboard → Appearance). */
  look: () => Promise<ToolLook>;
  now?: () => number;
}

/** A session ends after this long, or when its tab closes. */
export const PICKER_SESSION_MS = 60 * 60 * 1000;

interface Session {
  token: string;
  host: string;
  expires: number;
}

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join('');
}

/** Runs in the page's isolated world, after picker.js defined its entry point. */
function startInPage(token: string, host: string, domain: string, look: ToolLook): void {
  const start = (
    globalThis as { __noadPicker?: (token: string, host: string, domain: string, look: ToolLook) => void }
  ).__noadPicker;
  start?.(token, host, domain, look);
}

const hideCss = (selector: string) => `${selector}{display:none!important}\n`;

export class PickerService {
  readonly #d: PickerServiceDeps;
  readonly #sessions = new Map<number, Session>();

  constructor(deps: PickerServiceDeps) {
    this.#d = deps;
  }

  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  #scripting(): ScriptingApi {
    const s = this.#d.api.scripting as unknown as ScriptingApi | undefined;
    if (!s) throw new Error('The scripting API is not available.');
    return s;
  }

  forgetTab(tabId: number): void {
    this.#sessions.delete(tabId);
  }

  async start(tabId: number): Promise<{ started: true }> {
    const tab = await this.#d.api.tabs.get?.(tabId);
    const host = hostOf(tab?.url);
    if (host === null) throw new Error('Banish works on web pages (http and https) only.');
    const token = newToken();
    this.#sessions.set(tabId, { token, host, expires: this.#now() + PICKER_SESSION_MS });
    const target = { tabId, frameIds: [0] };
    const scripting = this.#scripting();
    await scripting.executeScript({ target, files: ['picker.js'] });
    const look = await this.#d.look();
    await scripting.executeScript({
      target,
      func: startInPage,
      args: [token, host, analyzeHostname(host).registrable || host, look],
    });
    return { started: true };
  }

  /** The session of the calling picker (the page script in the tab's top frame). */
  #session(ctx: RpcCallContext, token: string): { tabId: number; host: string } {
    const tabId = ctx.tabId;
    const s = tabId === undefined ? undefined : this.#sessions.get(tabId);
    if (
      tabId === undefined ||
      ctx.frameId !== 0 ||
      s === undefined ||
      s.token !== token ||
      s.expires < this.#now()
    ) {
      throw new Error('This Banish session has ended. Start it again from the NoAd button.');
    }
    // The page may have navigated since the session started.
    const now = hostOf(ctx.tabUrl);
    if (now !== null && now !== s.host) throw new Error('The page changed. Start Banish again.');
    return { tabId, host: s.host };
  }

  async save(
    ctx: RpcCallContext,
    token: string,
    filter: string,
    generic = false,
  ): Promise<{ filter: string; kind: 'cosmetic' | 'network' }> {
    const { tabId, host } = this.#session(ctx, token);
    const check = checkPickerFilter(filter, host, { allowGeneric: generic });
    if (!check.ok) throw new Error(check.error);
    await this.#d.myFilters.addMyFilter(check.filter);
    // Hide it on this page now; the saved filter covers later loads.
    if (check.kind === 'cosmetic' && !check.procedural) {
      await this.#scripting()
        .insertCSS({ target: { tabId, frameIds: [0] }, css: hideCss(check.selector), origin: 'USER' })
        .catch(() => undefined);
    }
    return { filter: check.filter, kind: check.kind };
  }

  async undo(ctx: RpcCallContext, token: string, filter: string): Promise<{ removed: boolean }> {
    const { tabId, host } = this.#session(ctx, token);
    const check = checkPickerFilter(filter, host, { allowGeneric: true });
    if (!check.ok) throw new Error(check.error);
    const after = await this.#d.myFilters.removeMyFilter(check.filter);
    if (check.kind === 'cosmetic' && !check.procedural) {
      await this.#scripting()
        .removeCSS?.({ target: { tabId, frameIds: [0] }, css: hideCss(check.selector), origin: 'USER' })
        .catch(() => undefined);
    }
    return { removed: !after.includes(check.filter) };
  }
}
