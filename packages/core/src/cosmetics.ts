/**
 * Cosmetic filtering in the background: keeps the merged cosmetic index of the
 * enabled lists, answers content scripts about their own frame, and injects
 * stylesheets with `scripting.insertCSS` (user origin, so page styles cannot
 * override them and page scripts cannot remove them).
 *
 * Content scripts are treated as compromised (ARCHITECTURE §4): the page is
 * always the sender's own frame, as reported by the browser.
 */
import type { EnforcementBackend, ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { isSitePaused } from '@noad/browser-adapters';
import { type ListSelection, DEFAULT_SELECTION, engineListIds } from '@noad/catalog';
import { type CosmeticBundle, CosmeticIndex, hideCss } from '@noad/cosmetic-engine';
import type { BackendStatus, FrameCosmetics, ProtectionSettings, RuleBudget } from '@noad/shared-types';

interface InsertCssApi {
  insertCSS(details: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER' | 'AUTHOR';
  }): Promise<void>;
}

export interface CosmeticServiceDeps {
  api: ExtensionApi;
  /** A list's cosmetic bundle for its active version. */
  loadBundle(id: string): Promise<CosmeticBundle>;
}

export interface CosmeticStatus {
  ready: boolean;
  lists: number;
  error: string | null;
}

function hostnameOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

/** An attribute name the page cannot predict. */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `noad-${[...bytes].map((b) => String.fromCharCode(97 + (b % 26))).join('')}`;
}

export class CosmeticService {
  readonly #deps: CosmeticServiceDeps;
  #settings: ProtectionSettings | null = null;
  #ids: string[] = [];
  #index: Promise<CosmeticIndex> | null = null;
  readonly #bundles = new Map<string, Promise<CosmeticBundle>>();
  #error: string | null = null;
  #configured!: () => void;
  readonly #ready = new Promise<void>((resolve) => (this.#configured = resolve));

  constructor(deps: CosmeticServiceDeps) {
    this.#deps = deps;
  }

  configure(settings: ProtectionSettings, lists: ListSelection = DEFAULT_SELECTION): void {
    this.#settings = settings;
    const ids = engineListIds(settings.mode, lists);
    if (ids.join('\n') !== this.#ids.join('\n')) {
      this.#ids = ids;
      this.#index = null;
    }
    this.#configured();
  }

  /** New versions of these lists are active: reload their bundles on next use. */
  invalidate(ids: readonly string[]): void {
    for (const id of ids) this.#bundles.delete(id);
    if (ids.some((id) => this.#ids.includes(id))) this.#index = null;
  }

  status(): CosmeticStatus {
    return {
      ready: this.#index !== null && this.#error === null,
      lists: this.#ids.length,
      error: this.#error,
    };
  }

  #bundle(id: string): Promise<CosmeticBundle> {
    let p = this.#bundles.get(id);
    if (p === undefined) {
      p = this.#deps.loadBundle(id);
      this.#bundles.set(id, p);
      p.catch(() => this.#bundles.delete(id));
    }
    return p;
  }

  /** The merged index; a list whose bundle fails to load is left out and reported. */
  index(): Promise<CosmeticIndex> {
    if (this.#index === null) {
      const ids = this.#ids;
      const built = (async () => {
        const results = await Promise.allSettled(ids.map((id) => this.#bundle(id)));
        const failed = ids.filter((_, i) => results[i]?.status === 'rejected');
        this.#error = failed.length > 0 ? `Cosmetic rules not loaded for: ${failed.join(', ')}` : null;
        return new CosmeticIndex(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
      })();
      this.#index = built;
      built.catch(() => {
        if (this.#index === built) this.#index = null;
      });
    }
    return this.#index;
  }

  /** Null when cosmetic filtering is off for this frame (protection off, site paused, not a web page). */
  async #context(
    ctx: RpcCallContext,
  ): Promise<{ tabId: number; frameId: number; url: string; host: string } | null> {
    await this.#ready;
    const s = this.#settings;
    const host = hostnameOf(ctx.url);
    if (s === null || !s.enabled || host === null || ctx.tabId === undefined || ctx.url === undefined)
      return null;
    const top = hostnameOf(ctx.tabUrl) ?? (ctx.frameId === 0 ? host : null);
    if (top !== null && isSitePaused(s.pausedSites, top)) return null;
    return { tabId: ctx.tabId, frameId: ctx.frameId ?? 0, url: ctx.url, host };
  }

  async #insert(tabId: number, frameId: number, css: string): Promise<void> {
    if (css === '') return;
    const scripting = this.#deps.api.scripting as unknown as InsertCssApi | undefined;
    if (!scripting) throw new Error('The scripting API is not available.');
    await scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css, origin: 'USER' });
  }

  /** `cosmetic.page`: injects the frame's stylesheet and returns what the content script runs. */
  async frame(ctx: RpcCallContext): Promise<FrameCosmetics | null> {
    const c = await this.#context(ctx);
    if (c === null) return null;
    const page = (await this.index()).page(c.url, c.host);
    const token = randomToken();
    let css = hideCss(page.hide);
    for (const [sel, decls] of page.styles) css += `${sel}{${decls}}\n`;
    if (page.procedural.length > 0) {
      css += `[${token}]{display:none!important}\n`;
      page.procedural.forEach((f, i) => {
        if (f.action.type === 'style') css += `[${token}-${i}]{${f.action.decls}}\n`;
      });
    }
    await this.#insert(c.tabId, c.frameId, css);
    return { token, procedural: page.procedural, generic: page.generic };
  }

  /** `cosmetic.generic`: injects low-generic rules for the classes and ids a frame reported. */
  async generic(ctx: RpcCallContext, keys: readonly string[]): Promise<{ injected: number }> {
    const c = await this.#context(ctx);
    if (c === null) return { injected: 0 };
    const selectors = (await this.index()).generic(c.url, c.host, keys);
    await this.#insert(c.tabId, c.frameId, hideCss(selectors));
    return { injected: selectors.length };
  }
}

/**
 * Network enforcement plus cosmetic filtering: settings and list changes reach
 * both. Cosmetic problems are reported, never allowed to fail network blocking.
 */
export class WithCosmetics implements EnforcementBackend {
  readonly #inner: EnforcementBackend;
  readonly cosmetics: CosmeticService;
  readonly budget?: () => Promise<RuleBudget>;

  constructor(inner: EnforcementBackend, cosmetics: CosmeticService) {
    this.#inner = inner;
    this.cosmetics = cosmetics;
    if (inner.budget) this.budget = () => inner.budget!();
  }

  get kind(): BackendStatus['kind'] {
    return this.#inner.kind;
  }

  async apply(settings: ProtectionSettings, lists?: ListSelection): Promise<void> {
    this.cosmetics.configure(settings, lists);
    await this.#inner.apply(settings, lists);
  }

  async refresh(ids: readonly string[]): Promise<void> {
    await this.#inner.refresh(ids);
    this.cosmetics.invalidate(ids);
  }

  status(): BackendStatus {
    return this.#inner.status();
  }
}
