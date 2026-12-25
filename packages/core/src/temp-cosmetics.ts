/**
 * Temporary hiding (zapper) and "Unlock page", background side.
 *
 * The popup starts the zapper for its tab: NoAd injects `zapper.js` into the
 * top frame (isolated world; `activeTab` gives access) with a random token.
 * Each zap sends a selector with that token; the background checks the token
 * and the selector, takes the site from the browser, and keeps the selector
 * as a temporary filter for that site in that tab. Temporary filters apply
 * again after reloads (inserted at each commit) and end when the tab closes.
 * They live in session storage, so they survive a background restart but not
 * a browser restart.
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { checkPickerFilter } from '@noad/cosmetic-engine';
import { unlockScroll, type UnlockResult } from '@noad/cosmetic-engine/unlock';
import type { CosmeticScope, TempCosmeticsView } from '@noad/shared-types';
import { analyzeHostname } from '@noad/security-engine';

const KEY = 'noad.tempCosmetic';
/** Per site and tab. */
export const MAX_TEMP_FILTERS = 200;
export const ZAPPER_SESSION_MS = 60 * 60 * 1000;

interface Scripting {
  executeScript(d: {
    target: { tabId: number; frameIds?: number[] };
    files?: string[];
    func?: (...a: never[]) => unknown;
    args?: unknown[];
  }): Promise<unknown>;
  insertCSS(d: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER';
  }): Promise<void>;
  removeCSS?(d: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER';
  }): Promise<void>;
}

export interface TempCosmeticsDeps {
  api: ExtensionApi;
  myFilters: { addMyFilter(filter: string): Promise<string[]> };
  /** The panel shape for the zapper bar (Appearance → Shape). */
  shape?: () => Promise<string>;
  now?: () => number;
}

/** tabId → host → selectors (oldest first). */
type State = Record<string, Record<string, string[]>>;

const hideCss = (selectors: readonly string[]) =>
  selectors.map((s) => `${s}{display:none!important}`).join('\n');

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join('');
}

function startInPage(token: string, shape: string): void {
  (globalThis as { __noadZapper?: (t: string, s: string) => void }).__noadZapper?.(token, shape);
}

/** The filter that keeps `selector` for good, at the chosen scope. */
export function permanentFilter(host: string, selector: string, scope: CosmeticScope): string {
  if (scope === 'all') return `##${selector}`;
  if (scope === 'domain') return `${analyzeHostname(host).registrable}##${selector}`;
  return `${host}##${selector}`;
}

export class TempCosmetics {
  readonly #d: TempCosmeticsDeps;
  #state: State | null = null;
  readonly #sessions = new Map<number, { token: string; host: string; expires: number }>();

  constructor(deps: TempCosmeticsDeps) {
    this.#d = deps;
  }

  get #scripting(): Scripting {
    const s = this.#d.api.scripting as unknown as Scripting | undefined;
    if (!s) throw new Error('The scripting API is not available.');
    return s;
  }

  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  start(): void {
    this.#d.api.webNavigation?.onCommitted.addListener((d) => {
      if (d.frameId !== 0) return;
      void this.#apply(d.tabId, d.url);
    });
    this.#d.api.tabs.onRemoved?.addListener((tabId) => {
      this.#sessions.delete(tabId);
      void this.#update((s) => {
        delete s[String(tabId)];
      });
    });
  }

  async #load(): Promise<State> {
    if (this.#state) return this.#state;
    const area = this.#d.api.storage.session ?? this.#d.api.storage.local;
    const got: Record<string, unknown> = await area.get(KEY).catch(() => ({}));
    const v = got[KEY];
    this.#state = typeof v === 'object' && v !== null ? (v as State) : {};
    return this.#state;
  }

  async #update(f: (s: State) => void): Promise<void> {
    const s = structuredClone(await this.#load());
    f(s);
    this.#state = s;
    const area = this.#d.api.storage.session ?? this.#d.api.storage.local;
    await area.set({ [KEY]: s }).catch(() => undefined);
  }

  async #apply(tabId: number, url: string): Promise<void> {
    const host = hostOf(url);
    if (host === null) return;
    const list = (await this.#load())[String(tabId)]?.[host] ?? [];
    if (list.length === 0) return;
    await this.#scripting
      .insertCSS({ target: { tabId, frameIds: [0] }, css: hideCss(list), origin: 'USER' })
      .catch(() => undefined); // no access to the site any more
  }

  async #hostOfTab(tabId: number): Promise<string> {
    const tab = await this.#d.api.tabs.get?.(tabId);
    const host = hostOf(tab?.url);
    if (host === null) throw new Error('Hiding works on web pages (http and https) only.');
    return host;
  }

  async startZapper(tabId: number): Promise<{ started: true }> {
    const host = await this.#hostOfTab(tabId);
    const token = newToken();
    this.#sessions.set(tabId, { token, host, expires: this.#now() + ZAPPER_SESSION_MS });
    const target = { tabId, frameIds: [0] };
    await this.#scripting.executeScript({ target, files: ['zapper.js'] });
    const shape = (await this.#d.shape?.().catch(() => undefined)) ?? 'neon';
    await this.#scripting.executeScript({ target, func: startInPage, args: [token, shape] });
    return { started: true };
  }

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
      throw new Error('This zapper session has ended. Start it again from the NoAd button.');
    }
    if (hostOf(ctx.tabUrl) !== s.host) throw new Error('The page changed. Start the zapper again.');
    return { tabId, host: s.host };
  }

  #checked(host: string, selector: string): string {
    const c = checkPickerFilter(`${host}##${selector}`, host);
    if (!c.ok) throw new Error(c.error);
    if (c.kind !== 'cosmetic' || c.procedural) throw new Error('The zapper keeps plain CSS selectors only.');
    return c.selector;
  }

  async zap(ctx: RpcCallContext, token: string, selector: string): Promise<{ count: number }> {
    const { tabId, host } = this.#session(ctx, token);
    return this.#add(tabId, host, this.#checked(host, selector));
  }

  async #add(tabId: number, host: string, selector: string): Promise<{ count: number }> {
    let count = 0;
    await this.#update((s) => {
      const tab = (s[String(tabId)] ??= {});
      const list = (tab[host] ??= []);
      if (!list.includes(selector)) list.push(selector);
      if (list.length > MAX_TEMP_FILTERS) list.splice(0, list.length - MAX_TEMP_FILTERS);
      count = list.length;
    });
    await this.#scripting
      .insertCSS({ target: { tabId, frameIds: [0] }, css: hideCss([selector]), origin: 'USER' })
      .catch(() => undefined);
    return { count };
  }

  async undoZap(ctx: RpcCallContext, token: string, selector: string): Promise<{ removed: boolean }> {
    const { tabId, host } = this.#session(ctx, token);
    return this.#remove(tabId, host, selector);
  }

  async #remove(tabId: number, host: string, selector: string): Promise<{ removed: boolean }> {
    let removed = false;
    await this.#update((s) => {
      const list = s[String(tabId)]?.[host];
      const i = list?.indexOf(selector) ?? -1;
      if (list && i >= 0) {
        list.splice(i, 1);
        removed = true;
      }
    });
    if (removed) {
      await this.#scripting
        .removeCSS?.({ target: { tabId, frameIds: [0] }, css: hideCss([selector]), origin: 'USER' })
        .catch(() => undefined);
    }
    return { removed };
  }

  /** This tab's temporary filters for its current site (popup). */
  async view(tabId: number): Promise<TempCosmeticsView> {
    const host = await this.#hostOfTab(tabId);
    return { host, selectors: [...((await this.#load())[String(tabId)]?.[host] ?? [])] };
  }

  /** Every tab's temporary filters (Dashboard). */
  async all(): Promise<{ tabId: number; host: string; selectors: string[] }[]> {
    const out: { tabId: number; host: string; selectors: string[] }[] = [];
    for (const [tab, hosts] of Object.entries(await this.#load())) {
      for (const [host, selectors] of Object.entries(hosts)) {
        if (selectors.length > 0) out.push({ tabId: Number(tab), host, selectors: [...selectors] });
      }
    }
    return out;
  }

  async removeTemp(tabId: number, host: string | undefined, selector: string): Promise<TempCosmeticsView> {
    await this.#remove(tabId, host ?? (await this.#hostOfTab(tabId)), selector);
    return this.view(tabId).catch(() => ({ host: host ?? '', selectors: [] }));
  }

  async clear(tabId: number): Promise<TempCosmeticsView> {
    const host = await this.#hostOfTab(tabId);
    for (const sel of [...((await this.#load())[String(tabId)]?.[host] ?? [])]) {
      await this.#remove(tabId, host, sel);
    }
    return this.view(tabId);
  }

  /** Keeps a temporary filter for good (My filters), at the chosen scope. */
  async keep(
    tabId: number,
    hostArg: string | undefined,
    selector: string,
    scope: CosmeticScope,
  ): Promise<{ filter: string }> {
    const host = hostArg ?? (await this.#hostOfTab(tabId));
    const list = (await this.#load())[String(tabId)]?.[host] ?? [];
    if (!list.includes(selector)) throw new Error('This temporary filter no longer exists.');
    const filter = permanentFilter(host, selector, scope);
    const c = checkPickerFilter(filter, host, { allowGeneric: scope === 'all' });
    if (!c.ok) throw new Error(c.error);
    await this.#d.myFilters.addMyFilter(c.filter);
    await this.#update((s) => {
      const l = s[String(tabId)]?.[host];
      if (l) l.splice(l.indexOf(selector), 1);
    });
    return { filter: c.filter };
  }

  /** "Unlock page" for the tab's top frame. */
  async unlock(tabId: number): Promise<UnlockResult> {
    await this.#hostOfTab(tabId);
    const res = (await this.#scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: unlockScroll,
    })) as { result?: UnlockResult }[] | undefined;
    return res?.[0]?.result ?? { unlocked: false, backdrops: 0, unblurred: 0 };
  }
}
