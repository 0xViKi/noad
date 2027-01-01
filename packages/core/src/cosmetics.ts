/**
 * Cosmetic filtering in the background: keeps the merged cosmetic index of the
 * enabled lists, answers content scripts about their own frame, and injects
 * stylesheets with `scripting.insertCSS` (user origin, so page styles cannot
 * override them and page scripts cannot remove them).
 *
 * Content scripts are treated as compromised (ARCHITECTURE §4): the page is
 * always the sender's own frame, as reported by the browser.
 */
import type {
  EnforcementBackend,
  ExtensionApi,
  NavigationCommit,
  RpcCallContext,
} from '@noad/browser-adapters';
import { isSitePaused } from '@noad/browser-adapters';
import { type ListSelection, DEFAULT_SELECTION, engineListIds, trustsUrlSkip } from '@noad/catalog';
import {
  annoyanceCss,
  type CosmeticBundle,
  CosmeticIndex,
  type HtmlFilter,
  hideCss,
} from '@noad/cosmetic-engine';
import type { AnnoyanceKind } from '@noad/shared-types';
import {
  type UserScriptPlan,
  WAR_DIR,
  resolveScriptlet,
  runScriptlets,
  userScriptSteps,
} from '@noad/scriptlets';
import { inSlices } from './slices.ts';
import {
  type BackendStatus,
  type EnginePerf,
  type FrameCosmetics,
  type ProtectionSettings,
  type RuleBudget,
  sitePolicyFor,
  modeForSite,
  type ProtectionMode,
  type NetworkRule,
} from '@noad/shared-types';
import { USER_SCRIPT_PREFIX, type UserScriptStatus, UserScriptSync } from './user-scripts.ts';

interface ScriptingApi {
  insertCSS(details: {
    target: { tabId: number; frameIds?: number[] };
    css: string;
    origin?: 'USER' | 'AUTHOR';
  }): Promise<void>;
  executeScript(details: {
    target: { tabId: number; frameIds?: number[] };
    files?: string[];
    func?: (...args: never[]) => unknown;
    args?: unknown[];
    world?: 'MAIN' | 'ISOLATED';
    injectImmediately?: boolean;
  }): Promise<unknown>;
}

/**
 * The browser's error for a frame or tab that went away between the request
 * and the injection (the user navigated, the frame was removed). Normal on
 * busy pages; not a failure.
 */
export function isGoneTarget(error: unknown): boolean {
  const m = error instanceof Error ? error.message : String(error);
  return /^(Frame with ID \d+ was removed|No tab with id|No frame with id|Tab \d+ was (removed|closed))/i.test(
    m,
  );
}

export type FrameTarget = { tabId: number; frameId: number; url: string; tabUrl?: string | undefined };

export interface CosmeticServiceDeps {
  api: ExtensionApi;
  /** A list's cosmetic bundle for its active version. */
  loadBundle(id: string): Promise<CosmeticBundle>;
  /** Property the scriptlet files register under (per build). */
  scriptletKey?: string;
  /** Annoyance kinds the user turned on for a site (Popup → Hide). */
  annoyances?: (host: string) => Promise<AnnoyanceKind[]>;
}

export interface CosmeticStatus {
  ready: boolean;
  lists: number;
  error: string | null;
  userScripts: UserScriptStatus;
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

  readonly #userScripts: UserScriptSync;
  /** What the user scripts were last built from. */
  #userScriptsFor: { index: Promise<CosmeticIndex>; paused: string } | null = null;

  constructor(deps: CosmeticServiceDeps) {
    this.#deps = deps;
    this.#userScripts = new UserScriptSync(deps.api);
  }

  configure(settings: ProtectionSettings, lists: ListSelection = DEFAULT_SELECTION): void {
    this.#settings = settings;
    const ids = engineListIds(settings.mode, lists);
    if (ids.join('\n') !== this.#ids.join('\n')) {
      this.#ids = ids;
      this.#index = null;
    }
    if (lists !== this.#lists) {
      this.#lists = lists;
      this.#modeIndexes.clear();
    }
    this.#configured();
    this.#warm();
  }

  /** Scriptlets at document start: registered from the index (see UserScriptSync). */
  #syncUserScripts(): void {
    const key = this.#deps.scriptletKey;
    const s = this.#settings;
    if (key === undefined || s === null) return;
    if (!s.enabled) {
      this.#userScriptsFor = null;
      void this.#userScripts.sync(null).catch(() => undefined);
      return;
    }
    const index = this.index();
    // Sites with cosmetic filtering off get no scriptlets either. A subdomain
    // listed with it back on is excluded with its parent here (an edge case:
    // it still gets scriptlets through the later injection path).
    // Sites with a mode of their own get their scriptlets when a frame commits,
    // from their mode's lists (registrations follow the global mode).
    const off = [
      ...s.pausedSites,
      ...(s.sites ?? [])
        .filter((p) => !p.cosmetic || (p.mode !== undefined && p.mode !== s.mode))
        .map((p) => p.host),
    ];
    const paused = off.join('\n');
    const f = this.#userScriptsFor;
    if (f !== null && f.index === index && f.paused === paused) return;
    this.#userScriptsFor = { index, paused };
    void index
      .then((ix) => {
        if (this.#userScriptsFor?.index !== index) return; // superseded
        // Built only when the browser allows user scripts, and once.
        let plan: Promise<UserScriptPlan> | null = null;
        return this.#userScripts.sync(
          () =>
            (plan ??= inSlices(
              userScriptSteps(ix.scriptletPlan(), {
                key,
                globals: { warOrigin: this.#deps.api.runtime.getURL(WAR_DIR) },
                paused: off,
                idPrefix: USER_SCRIPT_PREFIX,
              }),
            )),
        );
      })
      .catch(() => undefined);
  }

  /** New versions of these lists are active: reload their bundles. */
  invalidate(ids: readonly string[]): void {
    for (const id of ids) this.#bundles.delete(id);
    this.#modeIndexes.clear();
    if (ids.some((id) => this.#ids.includes(id))) {
      this.#index = null;
      this.#warm();
    }
  }

  /**
   * Builds the index now rather than at the first page: scriptlets are
   * injected when a frame commits, and a page that commits before the index
   * is ready runs without them.
   */
  #warm(): void {
    if (this.#settings?.enabled === true) void this.index().catch(() => undefined);
    this.#syncUserScripts();
  }

  status(): CosmeticStatus {
    return {
      ready: this.#index !== null && this.#error === null,
      lists: this.#ids.length,
      error: this.#error,
      userScripts: this.#userScripts.status(),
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
        return inSlices(
          CosmeticIndex.build(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))),
        );
      })();
      this.#index = built;
      built.catch(() => {
        if (this.#index === built) this.#index = null;
      });
    }
    return this.#index;
  }

  #lists: ListSelection = DEFAULT_SELECTION;
  /** Indexes of site modes other than the global one, built when a page needs one. */
  readonly #modeIndexes = new Map<ProtectionMode, Promise<CosmeticIndex>>();

  /** The index for pages in `mode`: the global one, or a site mode's. */
  #indexFor(mode: ProtectionMode): Promise<CosmeticIndex> {
    if (this.#settings === null || mode === this.#settings.mode) return this.index();
    let p = this.#modeIndexes.get(mode);
    if (p === undefined) {
      const ids = engineListIds(mode, this.#lists);
      p = Promise.allSettled(ids.map((id) => this.#bundle(id))).then((results) =>
        inSlices(CosmeticIndex.build(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))),
      );
      this.#modeIndexes.set(mode, p);
      p.catch(() => this.#modeIndexes.delete(mode));
    }
    return p;
  }

  /** Top-level page address per tab, from navigations (frames' pause check). */
  readonly #tabUrls = new Map<number, string>();

  /** Null when cosmetic filtering is off for this frame (protection off, site paused, not a web page). */
  async #context(
    ctx: RpcCallContext | FrameTarget,
  ): Promise<{ tabId: number; frameId: number; url: string; host: string; mode: ProtectionMode } | null> {
    await this.#ready;
    const s = this.#settings;
    const host = hostnameOf(ctx.url);
    if (s === null || !s.enabled || host === null || ctx.tabId === undefined || ctx.url === undefined)
      return null;
    let tabUrl = ctx.tabUrl ?? this.#tabUrls.get(ctx.tabId);
    if (tabUrl === undefined && ctx.frameId !== 0) {
      tabUrl = (await this.#deps.api.tabs.get?.(ctx.tabId).catch(() => undefined))?.url;
    }
    const top = hostnameOf(tabUrl) ?? (ctx.frameId === 0 ? host : null);
    if (top !== null && isSitePaused(s.pausedSites, top)) return null;
    if (top !== null && sitePolicyFor(s.sites, top)?.cosmetic === false) return null;
    return { tabId: ctx.tabId, frameId: ctx.frameId ?? 0, url: ctx.url, host, mode: modeForSite(s, top) };
  }

  /**
   * A blank, srcdoc or data frame has no site of its own: it gets the rules of
   * the nearest frame around it that has one. The browser names the frames
   * around it, not the page.
   */
  async #withSite(ctx: RpcCallContext): Promise<RpcCallContext> {
    if (hostnameOf(ctx.url) !== null || ctx.tabId === undefined || !ctx.frameId) return ctx;
    const nav = this.#deps.api.webNavigation;
    let id = ctx.frameId;
    for (let depth = 0; depth < 10; depth++) {
      const f = await nav?.getFrame?.({ tabId: ctx.tabId, frameId: id }).catch(() => null);
      if (!f) break;
      if (hostnameOf(f.url) !== null) return { ...ctx, url: f.url };
      if (f.parentFrameId === undefined || f.parentFrameId < 0) break;
      id = f.parentFrameId;
    }
    return { ...ctx, url: ctx.tabUrl };
  }

  #scripting(): ScriptingApi {
    const scripting = this.#deps.api.scripting as unknown as ScriptingApi | undefined;
    if (!scripting) throw new Error('The scripting API is not available.');
    return scripting;
  }

  /** Inserts `css` into the frame. False: the frame or its tab is gone (navigated away, closed). */
  async #insert(tabId: number, frameId: number, css: string): Promise<boolean> {
    if (css === '') return true;
    return this.#scripting()
      .insertCSS({ target: { tabId, frameIds: [frameId] }, css, origin: 'USER' })
      .then(
        () => true,
        (error: unknown) => {
          if (isGoneTarget(error)) return false;
          throw error;
        },
      );
  }

  /**
   * A frame committed a navigation: injects its scriptlets (uBlock Origin's,
   * vendored) as early as the browser allows. Returns how many calls were made.
   */
  async onCommitted(nav: NavigationCommit): Promise<number> {
    if (nav.frameId === 0) this.#tabUrls.set(nav.tabId, nav.url);
    const key = this.#deps.scriptletKey;
    if (key === undefined) return 0;
    const c = await this.#context({ tabId: nav.tabId, frameId: nav.frameId, url: nav.url });
    if (c === null) return 0;
    this.#userScripts.probe();
    // Calls registered as user scripts already ran, at document start.
    const covered = this.#userScripts.covered(c.host);
    const calls = (await this.#indexFor(c.mode))
      .page(c.url, c.host)
      .scriptlets.filter((call) => !covered.has(JSON.stringify(call)));
    if (calls.length === 0) return 0;
    const byWorld = {
      MAIN: { files: new Set<string>(), calls: [] as string[][] },
      ISOLATED: { files: new Set<string>(), calls: [] as string[][] },
    };
    for (const call of calls) {
      const t = resolveScriptlet(call[0] ?? '');
      if (t === null) continue;
      if (t.kind === 'resource') {
        byWorld.MAIN.files.add(`${WAR_DIR}/${t.info.name}`);
        continue;
      }
      byWorld[t.info.world].files.add(t.info.file);
      byWorld[t.info.world].calls.push(call);
    }
    const target = { tabId: c.tabId, frameIds: [c.frameId] };
    const globals = { warOrigin: this.#deps.api.runtime.getURL(WAR_DIR) };
    const scripting = this.#scripting();
    const pending: Promise<unknown>[] = [];
    for (const world of ['MAIN', 'ISOLATED'] as const) {
      const w = byWorld[world];
      if (w.files.size === 0) continue;
      // Both without waiting: whichever runs second performs the calls.
      if (w.calls.length > 0) {
        pending.push(
          scripting.executeScript({
            target,
            func: runScriptlets,
            args: [key, globals, w.calls],
            world,
            injectImmediately: true,
          }),
        );
      }
      pending.push(scripting.executeScript({ target, files: [...w.files], world, injectImmediately: true }));
    }
    // A frame removed meanwhile needs nothing more.
    const results = await Promise.allSettled(pending);
    for (const r of results) if (r.status === 'rejected' && !isGoneTarget(r.reason)) throw r.reason;
    return calls.length;
  }

  /**
   * HTML filters (Firefox) for a document about to load: none while
   * protection is off, on a paused site or one with cosmetic filtering off.
   */
  async htmlFilters(target: FrameTarget): Promise<HtmlFilter[]> {
    const c = await this.#context(target);
    if (c === null) return [];
    return (await this.#indexFor(c.mode)).html(c.url, c.host);
  }

  /** The user may just have allowed user scripts: register now rather than at the next page load. */
  recheckUserScripts(): void {
    this.#userScripts.probe(Date.now(), true);
  }

  forgetTab(tabId: number): void {
    this.#tabUrls.delete(tabId);
  }

  /** The address of a tab's top page, as last committed (null when unknown). */
  async tabUrl(tabId: number): Promise<string | null> {
    const known = this.#tabUrls.get(tabId);
    if (known !== undefined) return known;
    // Pages loaded before the background (re)started: `tabs.get` gives no
    // address without site access; `webNavigation.getFrame` does.
    const api = this.#deps.api;
    const frame = await api.webNavigation?.getFrame?.({ tabId, frameId: 0 }).catch(() => null);
    return frame?.url ?? (await api.tabs.get?.(tabId).catch(() => undefined))?.url ?? null;
  }

  /**
   * The `$popup` rule that blocks a page at `opener` from opening `url` in a
   * new tab or window, or null. Follows protection on/off, paused sites and
   * the opener site's mode. Site cosmetic settings do not apply: this is not
   * element hiding.
   */
  /** Where a page load of `url` goes instead (`$urlskip` from trusted lists); follows on/off and pauses. */
  async urlSkipTarget(url: string): Promise<{ url: string; rule: NetworkRule } | null> {
    await this.#ready;
    const s = this.#settings;
    const host = hostnameOf(url);
    if (s === null || !s.enabled || host === null || isSitePaused(s.pausedSites, host)) return null;
    return (await this.#indexFor(modeForSite(s, host))).urlSkip(url, trustsUrlSkip);
  }

  async popupRule(url: string, opener: string): Promise<NetworkRule | null> {
    await this.#ready;
    const s = this.#settings;
    const top = hostnameOf(opener);
    if (s === null || !s.enabled || top === null || hostnameOf(url) === null) return null;
    if (isSitePaused(s.pausedSites, top)) return null;
    return (await this.#indexFor(modeForSite(s, top))).popup(url, opener);
  }

  /**
   * Pop-up blocking at the opener's site: `on` when NoAd is on there (not
   * paused); `guard` when the pop-up guard applies too (Medium mode and up).
   */
  async popupState(opener: string): Promise<{ on: boolean; guard: boolean }> {
    await this.#ready;
    const s = this.#settings;
    const top = hostnameOf(opener);
    if (s === null || !s.enabled || top === null || isSitePaused(s.pausedSites, top)) {
      return { on: false, guard: false };
    }
    return { on: true, guard: modeForSite(s, top) !== 'light' };
  }

  /** `cosmetic.page`: injects the frame's stylesheet and returns what the content script runs. */
  async frame(ctx: RpcCallContext): Promise<FrameCosmetics | null> {
    const c = await this.#context(await this.#withSite(ctx));
    if (c === null) return null;
    const page = (await this.#indexFor(c.mode)).page(c.url, c.host);
    const token = randomToken();
    const kinds = c.frameId === 0 ? ((await this.#deps.annoyances?.(c.host).catch(() => [])) ?? []) : [];
    let css = hideCss(page.hide) + annoyanceCss(kinds);
    for (const [sel, decls] of page.styles) css += `${sel}{${decls}}\n`;
    if (page.procedural.length > 0) {
      css += `[${token}]{display:none!important}\n`;
      page.procedural.forEach((f, i) => {
        if (f.action.type === 'style') css += `[${token}-${i}]{${f.action.decls}}\n`;
      });
    }
    if (!(await this.#insert(c.tabId, c.frameId, css))) return null;
    const mode = c.mode;
    return {
      token,
      procedural: page.procedural,
      generic: page.generic,
      overlays: c.frameId === 0 && (mode === 'strong' || mode === 'aggressive'),
      ...(kinds.length > 0 ? { annoyances: kinds } : {}),
    };
  }

  /** `cosmetic.generic`: injects low-generic rules for the classes and ids a frame reported. */
  async generic(ctx: RpcCallContext, keys: readonly string[]): Promise<{ injected: number }> {
    const c = await this.#context(await this.#withSite(ctx));
    if (c === null) return { injected: 0 };
    const selectors = (await this.#indexFor(c.mode)).generic(c.url, c.host, keys);
    if (!(await this.#insert(c.tabId, c.frameId, hideCss(selectors)))) return { injected: 0 };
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
  readonly siteScope?: () => Promise<'top' | 'initiator'>;
  readonly allowDocument?: (tabId: number, host: string) => Promise<void>;
  readonly forgetTab?: (tabId: number) => void;
  readonly setSessionRules?: (rules: readonly NetworkRule[]) => Promise<void>;
  readonly perf?: () => EnginePerf;

  constructor(inner: EnforcementBackend, cosmetics: CosmeticService) {
    this.#inner = inner;
    this.cosmetics = cosmetics;
    if (inner.budget) this.budget = () => inner.budget!();
    if (inner.siteScope) this.siteScope = () => inner.siteScope!();
    if (inner.allowDocument) this.allowDocument = (t, h) => inner.allowDocument!(t, h);
    if (inner.forgetTab) this.forgetTab = (t) => inner.forgetTab!(t);
    if (inner.setSessionRules) this.setSessionRules = (r) => inner.setSessionRules!(r);
    if (inner.perf) this.perf = () => inner.perf!();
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
