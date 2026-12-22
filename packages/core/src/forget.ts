/**
 * Forget a site (P5): delete a site's cookies and stored data, with a button
 * or by itself when the site's last tab closes (or moves to another site).
 * Needs the optional `browsingData` permission. Sites on the keep-list are
 * never forgotten by themselves.
 *
 * Chromium removes data per origin (cookies match the origin's registrable
 * domain); Firefox per host name. NoAd remembers the page origins each tab
 * showed (browser session storage, so a sleeping service worker does not
 * lose them) to know which origins to clear.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import { registrableDomain } from '@noad/filter-engine';
import type { Config, ForgetResult } from '@noad/shared-types';
import { coversHost } from '@noad/shared-types';

export const FORGET_PERMISSION = 'browsingData';
/** Wait after the last tab closes: a quick reopen keeps the data. */
export const FORGET_DELAY_MS = 15_000;
const SESSION_KEY = 'noad.forget.tabs';

interface BrowsingData {
  remove(
    options: { origins?: string[]; hostnames?: string[] },
    types: Record<string, boolean>,
  ): Promise<void>;
}

const CHROMIUM_TYPES = {
  cookies: true,
  localStorage: true,
  indexedDB: true,
  cacheStorage: true,
  serviceWorkers: true,
  fileSystems: true,
  webSQL: true,
};
const FIREFOX_TYPES = { cookies: true, localStorage: true, indexedDB: true, serviceWorkers: true };
const FIREFOX_BASIC_TYPES = { cookies: true, localStorage: true };

export interface ForgetDeps {
  api: ExtensionApi;
  firefox: boolean;
  config: () => Promise<Config>;
  onForgotten?: (result: ForgetResult, automatic: boolean) => void;
  delayMs?: number;
}

/** Each tab's site (registrable domain) and the page origins it showed there. */
type TabSites = Record<string, { domain: string; origins: string[] }>;

const webOrigin = (url: string): URL | null => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
};

export class ForgetService {
  readonly #d: ForgetDeps;
  #tabs: TabSites = {};
  readonly #loaded: Promise<void>;
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Origins of a site whose tabs closed, until it is forgotten. */
  readonly #closedOrigins = new Map<string, string[]>();

  constructor(deps: ForgetDeps) {
    this.#d = deps;
    this.#loaded = (async () => {
      const got = await deps.api.storage.session?.get(SESSION_KEY).catch(() => undefined);
      const saved = got?.[SESSION_KEY];
      if (saved && typeof saved === 'object') this.#tabs = saved as TabSites;
    })();
  }

  start(): void {
    this.#d.api.webNavigation?.onCommitted.addListener((n) => {
      if (n.frameId === 0) void this.committed(n.tabId, n.url);
    });
    this.#d.api.tabs.onRemoved?.addListener((tabId) => void this.closed(tabId));
    // Tabs already open (their addresses are readable where NoAd has site access).
    const tabs = this.#d.api.tabs as {
      query?: (this: void, q: object) => Promise<{ id?: number; url?: string }[]>;
    };
    void tabs
      .query?.({})
      .then(async (open) => {
        await this.#loaded;
        for (const t of open) {
          if (t.id !== undefined && t.url && this.#tabs[String(t.id)] === undefined) {
            await this.committed(t.id, t.url);
          }
        }
      })
      .catch(() => undefined);
  }

  async granted(): Promise<boolean> {
    return this.#d.api.permissions.contains({ permissions: [FORGET_PERMISSION] }).catch(() => false);
  }

  /** A tab shows a new page. */
  async committed(tabId: number, url: string): Promise<void> {
    await this.#loaded;
    const u = webOrigin(url);
    const key = String(tabId);
    const before = this.#tabs[key];
    if (!u) {
      if (before) {
        delete this.#tabs[key];
        this.#left(before);
      }
      return this.#save();
    }
    const domain = registrableDomain(u.hostname);
    this.#cancel(domain);
    if (before?.domain === domain) {
      if (!before.origins.includes(u.origin)) before.origins = [...before.origins, u.origin].slice(-50);
    } else {
      this.#tabs[key] = { domain, origins: [u.origin] };
      if (before) this.#left(before);
    }
    return this.#save();
  }

  async closed(tabId: number): Promise<void> {
    await this.#loaded;
    const before = this.#tabs[String(tabId)];
    if (!before) return;
    delete this.#tabs[String(tabId)];
    this.#left(before);
    return this.#save();
  }

  /** The origins seen for a site in open tabs (and the ones it surely uses). */
  #origins(domain: string): string[] {
    const seen = Object.values(this.#tabs)
      .filter((t) => t.domain === domain)
      .flatMap((t) => t.origins);
    return [
      ...new Set([
        ...seen,
        ...this.#seen(domain),
        `https://${domain}`,
        `https://www.${domain}`,
        `http://${domain}`,
        `http://www.${domain}`,
      ]),
    ];
  }

  #seen(domain: string): string[] {
    return this.#closedOrigins.get(domain) ?? [];
  }

  #left({ domain, origins }: { domain: string; origins: string[] }): void {
    this.#closedOrigins.set(domain, [...new Set([...this.#seen(domain), ...origins])].slice(-50));
    if (Object.values(this.#tabs).some((t) => t.domain === domain)) return;
    this.#cancel(domain);
    this.#timers.set(
      domain,
      setTimeout(() => {
        this.#timers.delete(domain);
        void this.#auto(domain).catch(() => undefined);
      }, this.#d.delayMs ?? FORGET_DELAY_MS),
    );
  }

  #cancel(domain: string): void {
    const t = this.#timers.get(domain);
    if (t !== undefined) clearTimeout(t);
    this.#timers.delete(domain);
  }

  async #auto(domain: string): Promise<void> {
    const { privacy } = await this.#d.config();
    if (!privacy.forget.onClose) return;
    if (privacy.forget.keep.some((k) => coversHost(k, domain))) return;
    if (Object.values(this.#tabs).some((t) => t.domain === domain)) return;
    if (!(await this.granted())) return;
    const r = await this.forget(domain);
    this.#closedOrigins.delete(domain);
    this.#d.onForgotten?.(r, true);
  }

  /** Deletes a site's cookies and stored data now. */
  async forget(host: string): Promise<ForgetResult> {
    await this.#loaded;
    const name = host.trim().toLowerCase().replace(/\.$/, '');
    if (!/^[a-z0-9.-]{1,253}$/.test(name) || !name.includes('.')) throw new Error(`Not a site name: ${host}`);
    const domain = registrableDomain(name);
    const bd = (this.#d.api as unknown as { browsingData?: BrowsingData }).browsingData;
    if (!bd || !(await this.granted())) throw new Error('Allow NoAd to delete site data first.');
    const origins = this.#origins(domain);
    let types: string[];
    if (this.#d.firefox) {
      const hostnames = [...new Set(origins.map((o) => new URL(o).hostname))];
      try {
        await bd.remove({ hostnames }, FIREFOX_TYPES);
        types = Object.keys(FIREFOX_TYPES);
      } catch {
        await bd.remove({ hostnames }, FIREFOX_BASIC_TYPES);
        types = Object.keys(FIREFOX_BASIC_TYPES);
      }
    } else {
      await bd.remove({ origins }, CHROMIUM_TYPES);
      types = Object.keys(CHROMIUM_TYPES);
    }
    return { domain, origins: origins.length, types };
  }

  #save(): Promise<void> {
    return (
      this.#d.api.storage.session?.set({ [SESSION_KEY]: this.#tabs }).catch(() => undefined) ??
      Promise.resolve()
    );
  }
}
