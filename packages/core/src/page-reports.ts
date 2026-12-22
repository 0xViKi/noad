/**
 * What NoAd knows about each tab's current page, in memory only:
 * - content scripts' main-thread cost (content-script budget, ARCHITECTURE §10);
 * - whether the site marks the page as not free to read;
 * - signs that blocking broke the page ("This site may be broken"): blocks to the
 *   page's own site, quick reloads of the same address, an anti-adblock message.
 * Cleared when the tab loads a new page or closes (the reload history stays with
 * the tab until it closes).
 */
import { type RpcCallContext, summarize } from '@noad/browser-adapters';
import {
  BREAKAGE_FIRST_PARTY_MIN,
  BREAKAGE_RELOAD_WINDOW_MS,
  BREAKAGE_RELOADS_MIN,
  type BreakageReason,
  type ContentCost,
  type PageInfo,
  type TimingSummary,
} from '@noad/shared-types';

const MAX_FRAMES = 50;
const MAX_TABS = 500;

interface TabReport {
  paywall: boolean;
  antiAdblock: boolean;
  firstPartyBlocks: number;
  frames: ContentCost[];
  recorders: string[];
}

interface LoadHistory {
  url: string;
  /** Load times of `url`, oldest first, inside the reload window. */
  times: number[];
}

export interface PageReportReport {
  costMs: number;
  passes: number;
  paywall?: boolean | undefined;
  antiAdblock?: boolean | undefined;
}

export class PageReports {
  readonly #tabs = new Map<number, TabReport>();
  readonly #loads = new Map<number, LoadHistory>();
  /** Tabs whose navigations NoAd sees (webNavigation): their "loading" signals are ignored. */
  readonly #started = new Set<number>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  #tab(tabId: number): TabReport {
    let t = this.#tabs.get(tabId);
    if (t === undefined) {
      if (this.#tabs.size >= MAX_TABS) this.#tabs.delete(this.#tabs.keys().next().value as number);
      t = { paywall: false, antiAdblock: false, firstPartyBlocks: 0, frames: [], recorders: [] };
      this.#tabs.set(tabId, t);
    }
    return t;
  }

  report(ctx: RpcCallContext, p: PageReportReport): null {
    if (ctx.tabId === undefined || ctx.tabId < 0 || ctx.url === undefined) return null;
    const t = this.#tab(ctx.tabId);
    const frameId = ctx.frameId ?? 0;
    // Only the top frame speaks for the page.
    if (frameId === 0 && p.paywall === true) t.paywall = true;
    if (frameId === 0 && p.antiAdblock === true) t.antiAdblock = true;
    t.frames.unshift({
      frameId,
      url: ctx.url.slice(0, 2048),
      ms: Math.round(p.costMs * 100) / 100,
      passes: p.passes,
    });
    if (t.frames.length > MAX_FRAMES) t.frames.length = MAX_FRAMES;
    return null;
  }

  /** Session recorders the top frame found (P8). */
  recorders(ctx: RpcCallContext, ids: readonly string[]): null {
    if (ctx.tabId === undefined || ctx.tabId < 0 || (ctx.frameId ?? 0) !== 0) return null;
    const t = this.#tab(ctx.tabId);
    t.recorders = [...new Set([...t.recorders, ...ids])];
    return null;
  }

  /** NoAd blocked a request in this tab; `firstParty` when it went to the page's own site. */
  noteBlock(tabId: number, firstParty: boolean): void {
    if (tabId < 0 || !firstParty) return;
    this.#tab(tabId).firstPartyBlocks++;
  }

  /**
   * A top-frame navigation starts (before its request): forget the old page and
   * remember the load for reload loops. From then on the tab's own "loading"
   * signals are ignored (`tabLoading`): Chromium can send more than one for a
   * load, and a late one would drop the blocks already counted (R-0011).
   */
  navigationStart(tabId: number, url: string | undefined): void {
    this.#started.add(tabId);
    this.#pageLoad(tabId, url);
  }

  /** The tab reports "loading": a new page, for tabs whose navigations NoAd does not see. */
  tabLoading(tabId: number, url: string | undefined): void {
    if (this.#started.has(tabId)) return;
    this.#pageLoad(tabId, url);
  }

  #pageLoad(tabId: number, url: string | undefined): void {
    const now = this.#now();
    const key = url?.split('#')[0]!.slice(0, 2048);
    const h = this.#loads.get(tabId);
    this.#tabs.delete(tabId);
    if (key === undefined || !/^https?:/.test(key)) {
      this.#loads.delete(tabId);
      return;
    }
    if (h === undefined || h.url !== key) {
      if (this.#loads.size >= MAX_TABS) this.#loads.delete(this.#loads.keys().next().value as number);
      this.#loads.set(tabId, { url: key, times: [now] });
      return;
    }
    h.times.push(now);
    while (h.times.length > 0 && now - h.times[0]! > BREAKAGE_RELOAD_WINDOW_MS) h.times.shift();
    if (h.times.length > BREAKAGE_RELOADS_MIN * 2)
      h.times.splice(0, h.times.length - BREAKAGE_RELOADS_MIN * 2);
  }

  info(tabId: number): PageInfo {
    const t = this.#tabs.get(tabId);
    const breakage: BreakageReason[] = [];
    if ((t?.firstPartyBlocks ?? 0) >= BREAKAGE_FIRST_PARTY_MIN) breakage.push('first-party');
    const h = this.#loads.get(tabId);
    const now = this.#now();
    const recent = h?.times.filter((x) => now - x <= BREAKAGE_RELOAD_WINDOW_MS).length ?? 0;
    if (recent >= BREAKAGE_RELOADS_MIN) breakage.push('reloads');
    if (t?.antiAdblock === true) breakage.push('anti-adblock');
    return {
      paywall: t?.paywall ?? false,
      contentCost: t ? [...t.frames] : [],
      firstPartyBlocks: t?.firstPartyBlocks ?? 0,
      breakage,
      recorders: t ? [...t.recorders] : [],
    };
  }

  /** Main-thread cost per frame over every open tab NoAd has a report from. */
  costSummary(): TimingSummary | null {
    const ms: number[] = [];
    for (const t of this.#tabs.values()) for (const f of t.frames) ms.push(f.ms);
    return summarize(ms);
  }

  forgetTab(tabId: number): void {
    this.#started.delete(tabId);
    this.#tabs.delete(tabId);
    this.#loads.delete(tabId);
  }
}
