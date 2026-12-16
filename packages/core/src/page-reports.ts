/**
 * What content scripts report about their own page, in memory only: their
 * main-thread cost (content-script budget, ARCHITECTURE §10) and whether the
 * site marks the page as not free to read. Cleared when the tab loads a new
 * page or closes.
 */
import { type RpcCallContext, summarize } from '@noad/browser-adapters';
import type { ContentCost, PageInfo, TimingSummary } from '@noad/shared-types';

const MAX_FRAMES = 50;
const MAX_TABS = 500;

interface TabReport {
  paywall: boolean;
  frames: ContentCost[];
}

export class PageReports {
  readonly #tabs = new Map<number, TabReport>();

  report(ctx: RpcCallContext, p: { costMs: number; passes: number; paywall?: boolean | undefined }): null {
    if (ctx.tabId === undefined || ctx.tabId < 0 || ctx.url === undefined) return null;
    let t = this.#tabs.get(ctx.tabId);
    if (t === undefined) {
      if (this.#tabs.size >= MAX_TABS) this.#tabs.delete(this.#tabs.keys().next().value as number);
      t = { paywall: false, frames: [] };
      this.#tabs.set(ctx.tabId, t);
    }
    const frameId = ctx.frameId ?? 0;
    // Only the top frame speaks for the page.
    if (frameId === 0 && p.paywall === true) t.paywall = true;
    t.frames.unshift({
      frameId,
      url: ctx.url.slice(0, 2048),
      ms: Math.round(p.costMs * 100) / 100,
      passes: p.passes,
    });
    if (t.frames.length > MAX_FRAMES) t.frames.length = MAX_FRAMES;
    return null;
  }

  info(tabId: number): PageInfo {
    const t = this.#tabs.get(tabId);
    return { paywall: t?.paywall ?? false, contentCost: t ? [...t.frames] : [] };
  }

  /** Main-thread cost per frame over every open tab NoAd has a report from. */
  costSummary(): TimingSummary | null {
    const ms: number[] = [];
    for (const t of this.#tabs.values()) for (const f of t.frames) ms.push(f.ms);
    return summarize(ms);
  }

  forgetTab(tabId: number): void {
    this.#tabs.delete(tabId);
  }
}
