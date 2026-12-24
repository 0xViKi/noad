/**
 * Reader view, background side (ARCHITECTURE §11). The page script
 * `reader.js` is injected into the top frame on demand (isolated world;
 * `activeTab` gives access after the popup button or the keyboard shortcut)
 * and does the extraction and the overlay. The background chooses the
 * preferences and stores changes; a page can change only its own site's
 * settings.
 */
import type { ExtensionApi, NavigationCommit, RpcCallContext } from '@noad/browser-adapters';
import {
  ACCENT_COLOURS,
  type Config,
  READER_FONT_FILES,
  type ReaderFontFile,
  readerFontFiles,
  type ReaderPageConfig,
  type ReaderPrefs,
  type ReaderPrefsPatch,
  type ReaderSettings,
  type ReaderSitePatch,
  readerSiteFor,
  type ReaderTabState,
} from '@noad/shared-types';

interface ScriptingApi {
  executeScript(details: {
    target: { tabId: number; frameIds?: number[] };
    files?: string[];
    func?: (...args: never[]) => unknown;
    args?: unknown[];
  }): Promise<{ result?: unknown }[]>;
}

export interface ReaderConfigAccess {
  load(): Promise<{ config: Config }>;
  updateReaderDefaults(patch: ReaderPrefsPatch): Promise<Config>;
  updateReaderSite(host: string, patch: ReaderSitePatch): Promise<Config>;
}

export interface ReaderServiceDeps {
  api: ExtensionApi;
  config: ReaderConfigAccess;
}

type PageApi = {
  run(cfg: ReaderPageConfig): ReaderTabState;
  state(): ReaderTabState;
};

/** Runs in the page's isolated world: whether reader.js is there, and the font scripts it holds. */
function probeReader(): { reader: boolean; fonts: string[] } {
  const g = globalThis as { __noadReader?: unknown; __noadReaderFonts?: object };
  return {
    reader: typeof g.__noadReader === 'object',
    fonts: Object.keys(g.__noadReaderFonts ?? {}),
  };
}

/** The script file of a bundled Reader view font. */
export const readerFontPath = (name: ReaderFontFile) => `reader-fonts/${name}.js`;
function runInPage(cfg: ReaderPageConfig): ReaderTabState | null {
  return (globalThis as { __noadReader?: PageApi }).__noadReader?.run(cfg) ?? null;
}
function stateInPage(): ReaderTabState | null {
  return (globalThis as { __noadReader?: PageApi }).__noadReader?.state() ?? null;
}

function defined<T extends object>(o: T | undefined): Partial<{ [K in keyof T]: Exclude<T[K], undefined> }> {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<{
    [K in keyof T]: Exclude<T[K], undefined>;
  }>;
}

export function webHost(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

/** The preferences that apply on `host`: the defaults with the site's own over them. */
export function readerPrefsFor(
  config: Config,
  host: string,
): { prefs: ReaderPrefs; siteOnly: boolean; selector: string | null; auto: boolean } {
  const site = readerSiteFor(config.reader.sites, host);
  const own = site?.prefs;
  return {
    prefs: { ...config.reader.defaults, ...defined(own) },
    siteOnly: own !== undefined && Object.keys(own).length > 0,
    selector: site?.selector ?? null,
    auto: site?.auto ?? false,
  };
}

export class ReaderService {
  readonly #d: ReaderServiceDeps;

  constructor(deps: ReaderServiceDeps) {
    this.#d = deps;
  }

  #scripting(): ScriptingApi {
    const s = this.#d.api.scripting as unknown as ScriptingApi | undefined;
    if (!s) throw new Error('The scripting API is not available.');
    return s;
  }

  async #url(tabId: number, url?: string): Promise<string | undefined> {
    return url ?? (await this.#d.api.tabs.get?.(tabId))?.url;
  }

  /** Opens, closes or toggles Reader view in a tab. */
  async run(
    tabId: number,
    action: ReaderPageConfig['action'] = 'toggle',
    knownUrl?: string,
  ): Promise<ReaderTabState> {
    const host = webHost(await this.#url(tabId, knownUrl));
    if (host === null) throw new Error('Reader view works on web pages (http and https) only.');
    const { config } = await this.#d.config.load();
    const { prefs, siteOnly, selector } = readerPrefsFor(config, host);
    const scripting = this.#scripting();
    const target = { tabId, frameIds: [0] };
    const [probe] = await scripting.executeScript({ target, func: probeReader });
    const found = (probe?.result ?? { reader: false, fonts: [] }) as { reader: boolean; fonts: string[] };
    if (!found.reader && action === 'close') return emptyState();
    // The fonts for these preferences go in first, so the view opens in its own fonts.
    const files = [
      ...(action === 'close' ? [] : readerFontFiles(prefs).filter((f) => !found.fonts.includes(f))),
    ].map(readerFontPath);
    if (!found.reader) files.push('reader.js');
    if (files.length > 0) await scripting.executeScript({ target, files });
    const colours = ACCENT_COLOURS[config.ui.accent];
    const accent = { fill: colours.fill, dark: colours.ink.dark, light: colours.ink.light };
    const cfg: ReaderPageConfig = { action, prefs, siteOnly, selector, host, accent };
    const [res] = await scripting.executeScript({ target, func: runInPage, args: [cfg] });
    return (res?.result as ReaderTabState | null | undefined) ?? emptyState();
  }

  /** The tab's Reader view state, without injecting anything. */
  async state(tabId: number): Promise<ReaderTabState> {
    const [res] = await this.#scripting().executeScript({
      target: { tabId, frameIds: [0] },
      func: stateInPage,
    });
    return (res?.result as ReaderTabState | null | undefined) ?? emptyState();
  }

  /**
   * Preference changes from the overlay. The site is the sender's top frame,
   * from the browser (never from the page).
   */
  async savePrefs(ctx: RpcCallContext, prefs: ReaderPrefs, siteOnly: boolean): Promise<{ saved: true }> {
    if (ctx.frameId !== 0) throw new Error('Reader view runs in the top frame only.');
    const host = webHost(ctx.tabUrl);
    if (host === null) throw new Error('Reader view works on web pages (http and https) only.');
    const { config } = await this.#d.config.load();
    const site = readerSiteFor(config.reader.sites, host);
    // A setting for a parent site (example.com) covers this page (news.example.com): change it there.
    const key = site?.host ?? host;
    if (siteOnly) await this.#d.config.updateReaderSite(key, { prefs });
    else {
      await this.#d.config.updateReaderDefaults(prefs);
      if (site?.prefs) await this.#d.config.updateReaderSite(key, { prefs: null });
    }
    return { saved: true };
  }

  /**
   * Font scripts asked for by an open Reader view (another font chosen, or
   * code blocks). Only into the sender's own top frame, and only bundled files.
   */
  async fonts(ctx: RpcCallContext, names: ReaderFontFile[]): Promise<{ injected: number }> {
    if (ctx.frameId !== 0 || ctx.tabId === undefined)
      throw new Error('Reader view runs in the top frame only.');
    if (webHost(ctx.tabUrl) === null)
      throw new Error('Reader view works on web pages (http and https) only.');
    const files = [...new Set(names)].filter((n) => READER_FONT_FILES.includes(n)).map(readerFontPath);
    if (files.length > 0)
      await this.#scripting().executeScript({ target: { tabId: ctx.tabId, frameIds: [0] }, files });
    return { injected: files.length };
  }

  async settings(): Promise<ReaderSettings> {
    return (await this.#d.config.load()).config.reader;
  }

  async setDefaults(patch: ReaderPrefsPatch): Promise<ReaderSettings> {
    return (await this.#d.config.updateReaderDefaults(patch)).reader;
  }

  async setSite(host: string, patch: ReaderSitePatch): Promise<ReaderSettings> {
    return (await this.#d.config.updateReaderSite(host, patch)).reader;
  }

  /** Keyboard shortcut. */
  onCommand(command: string, tab?: { id?: number; url?: string }): void {
    if (command !== 'toggle-reader' || tab?.id === undefined) return;
    void this.run(tab.id, 'toggle', tab.url).catch(() => undefined);
  }

  /** Auto-activation: a top-frame page of a site set to "open automatically" finished loading. */
  async onCompleted(nav: NavigationCommit): Promise<void> {
    if (nav.frameId !== 0) return;
    const host = webHost(nav.url);
    if (host === null) return;
    const { config } = await this.#d.config.load();
    if (!readerPrefsFor(config, host).auto) return;
    // Needs site access; without it the call fails and nothing happens.
    await this.run(nav.tabId, 'auto', nav.url);
  }
}

function emptyState(): ReaderTabState {
  return { active: false, title: null, words: 0, ms: 0, source: null, error: null, prefs: null };
}
