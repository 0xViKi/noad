/**
 * Overlay aftercare (Strong and Aggressive modes, top frame): when NoAd hid a
 * cookie banner or a modal that had locked the page's scrolling, scrolling
 * comes back. NoAd never clicks a consent button: hiding is not consent.
 *
 * Scrolling is given back only when all of these hold:
 *  1. `html` or `body` has `overflow: hidden` (or `clip`);
 *  2. the content is taller than the window;
 *  3. no fixed element the page shows covers the centre of the window
 *     (the page's own open dialog keeps its lock);
 *  4. a fixed element near the top of the document is not rendered
 *     (the hidden overlay).
 * If the page later shows a fixed overlay again, its own styles come back.
 */

/** Main-thread time the content script spent in this frame, measured by itself. */
export interface CostMeter {
  ms: number;
  passes: number;
}

const LOCKED = new Set(['hidden', 'clip']);
/** Elements looked at for a hidden overlay: this deep under `body`, at most this many. */
const MAX_DEPTH = 4;
const MAX_SCANNED = 400;

type Saved = { el: HTMLElement; value: string; priority: string };

export class ScrollGuard {
  readonly #doc: Document;
  readonly #meter: CostMeter | null;
  #saved: Saved[] | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(doc: Document, meter: CostMeter | null = null) {
    this.#doc = doc;
    this.#meter = meter;
  }

  /** True while NoAd holds the page's scrolling open. */
  get restored(): boolean {
    return this.#saved !== null;
  }

  /** Checks a moment later (DOM changes come in bursts). */
  schedule(delay = 250): void {
    if (this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      const start = performance.now();
      try {
        this.check();
      } finally {
        if (this.#meter) this.#meter.ms += performance.now() - start;
      }
    }, delay);
  }

  check(): void {
    const doc = this.#doc;
    const win = doc.defaultView;
    const html = doc.documentElement as HTMLElement | null;
    const body = doc.body as HTMLElement | null;
    if (!win || !html || !body) return;
    if (this.#saved !== null) {
      if (this.#visibleOverlay(win)) this.#undo();
      return;
    }
    const locked = [html, body].filter((el) => LOCKED.has(win.getComputedStyle(el).overflowY));
    if (locked.length === 0) return;
    if (Math.max(html.scrollHeight, body.scrollHeight) <= win.innerHeight + 16) return;
    if (this.#visibleOverlay(win)) return;
    if (!this.#hiddenOverlay(win, body)) return;
    this.#saved = locked.map((el) => ({
      el,
      value: el.style.getPropertyValue('overflow-y'),
      priority: el.style.getPropertyPriority('overflow-y'),
    }));
    for (const el of locked) el.style.setProperty('overflow-y', 'auto', 'important');
  }

  #undo(): void {
    for (const s of this.#saved ?? []) {
      if (s.value === '') s.el.style.removeProperty('overflow-y');
      else s.el.style.setProperty('overflow-y', s.value, s.priority);
    }
    this.#saved = null;
  }

  /** A fixed element the page shows over the centre of the window, covering a quarter of it or more. */
  #visibleOverlay(win: Window): boolean {
    const w = win.innerWidth;
    const h = win.innerHeight;
    const stack = this.#doc.elementsFromPoint(w / 2, h / 2).slice(0, 30);
    for (const el of stack) {
      if (el === this.#doc.documentElement || el === this.#doc.body) break;
      const cs = win.getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height >= (w * h) / 4) return true;
    }
    return false;
  }

  /** A fixed element near the top of the document that is not rendered. */
  #hiddenOverlay(win: Window, body: HTMLElement): boolean {
    let scanned = 0;
    let level: Element[] = [...body.children];
    for (let depth = 1; depth <= MAX_DEPTH && level.length > 0; depth++) {
      const next: Element[] = [];
      for (const el of level) {
        if (++scanned > MAX_SCANNED) return false;
        if (el.getClientRects().length === 0 && win.getComputedStyle(el).position === 'fixed') return true;
        next.push(...el.children);
      }
      level = next;
    }
    return false;
  }
}

const MAX_JSON_LD = 20;
const MAX_JSON_LD_CHARS = 200_000;

/** True when an object in the JSON-LD says `isAccessibleForFree: false`. */
function notFree(x: unknown, depth: number): boolean {
  if (depth > 6 || typeof x !== 'object' || x === null) return false;
  if (Array.isArray(x)) return x.some((v) => notFree(v, depth + 1));
  const o = x as Record<string, unknown>;
  const v = o['isAccessibleForFree'];
  if (v === false || (typeof v === 'string' && v.trim().toLowerCase() === 'false')) return true;
  return Object.values(o).some((c) => typeof c === 'object' && notFree(c, depth + 1));
}

/**
 * The site's own mark that the page is for subscribers (schema.org
 * `isAccessibleForFree: false`, the markup search engines ask paywalled sites
 * to use). NoAd only reports it; it never bypasses a paywall.
 */
export function marksPaywall(doc: Document): boolean {
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')].slice(0, MAX_JSON_LD);
  for (const s of scripts) {
    const text = s.textContent ?? '';
    if (text.length > MAX_JSON_LD_CHARS || !text.includes('isAccessibleForFree')) continue;
    try {
      if (notFree(JSON.parse(text), 0)) return true;
    } catch {
      // Not valid JSON: ignore.
    }
  }
  return false;
}
