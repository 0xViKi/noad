/**
 * Content-script side of cosmetic filtering: runs procedural filters and
 * reports the page's classes and ids for generic rules. One MutationObserver
 * per frame feeds both, and work is batched and slowed down when a page
 * mutates heavily. Stylesheets are injected by the background
 * (`scripting.insertCSS`, user origin), never by this script.
 */
import type { FrameCosmetics, ProceduralFilter } from '@noad/shared-types';
import { select, validate, watchedAttributes } from './evaluate.ts';
import { type CostMeter, ScrollGuard } from './overlays.ts';
import { watchAnnoyances } from './annoyances.ts';

export { select, validate, watchedAttributes } from './evaluate.ts';
export { type CostMeter, ScrollGuard, marksPaywall } from './overlays.ts';

/** Sends one request to the background; resolves to null when it fails. */
export type Send = <T>(method: string, params?: unknown) => Promise<T | null>;

/** Initial delay between a mutation and the next pass; grows while passes are slow. */
const BASE_DELAY_MS = 16;
const MAX_DELAY_MS = 2000;
/** A pass over budget doubles the delay. */
const PASS_BUDGET_MS = 20;
/** Classes and ids reported per page, at most (pages generating random class names). */
const MAX_SURVEYED = 20_000;
const BATCH = 1000;

type Pass = (records: readonly MutationRecord[] | null) => void;

/** Runs `pass` after DOM changes, at most once per delay, slowing down when passes are expensive. */
class Scheduler {
  #delay = BASE_DELAY_MS;
  readonly #meter: CostMeter | null;

  constructor(meter: CostMeter | null) {
    this.#meter = meter;
  }

  #timer: ReturnType<typeof setTimeout> | null = null;
  #records: MutationRecord[] = [];
  readonly #passes: Pass[] = [];

  add(pass: Pass): void {
    this.#passes.push(pass);
  }

  #full = false;

  /** `null`: a full pass (rescan the document). */
  queue(records: readonly MutationRecord[] | null): void {
    if (records === null) this.#full = true;
    else this.#records.push(...records);
    if (this.#timer === null) this.#timer = setTimeout(() => this.#run(), this.#delay);
  }

  #run(): void {
    this.#timer = null;
    const records = this.#full ? null : this.#records;
    this.#full = false;
    this.#records = [];
    const start = performance.now();
    for (const pass of this.#passes) {
      try {
        pass(records);
      } catch {
        // One failing pass must not stop the others.
      }
    }
    const spent = performance.now() - start;
    if (this.#meter) {
      this.#meter.ms += spent;
      this.#meter.passes++;
    }
    this.#delay = spent > PASS_BUDGET_MS ? Math.min(this.#delay * 2, MAX_DELAY_MS) : BASE_DELAY_MS;
  }
}

/** Applies procedural filters and undoes hiding when an element stops matching. */
export class ProceduralRunner {
  readonly #doc: Document;
  readonly #token: string;
  readonly #filters: { f: ProceduralFilter; i: number; matched: Set<Element> }[];

  constructor(doc: Document, token: string, filters: readonly ProceduralFilter[]) {
    this.#doc = doc;
    this.#token = token;
    this.#filters = filters.flatMap((f, i) => (validate(f) ? [{ f, i, matched: new Set<Element>() }] : []));
  }

  get size(): number {
    return this.#filters.length;
  }

  run(): void {
    for (let n = 0; n < this.#filters.length; n++) {
      const entry = this.#filters[n]!;
      let found: Element[];
      try {
        found = select(this.#doc, entry.f, null);
      } catch {
        // Invalid selector or XPath for this browser: drop the filter for the page.
        this.#filters.splice(n--, 1);
        continue;
      }
      this.#apply(entry, found);
    }
  }

  #apply(entry: { f: ProceduralFilter; i: number; matched: Set<Element> }, found: Element[]): void {
    const a = entry.f.action;
    switch (a.type) {
      case 'hide':
      case 'style': {
        const attr = a.type === 'hide' ? this.#token : `${this.#token}-${entry.i}`;
        const now = new Set(found);
        for (const el of entry.matched) if (!now.has(el)) el.removeAttribute(attr);
        for (const el of now) if (!entry.matched.has(el)) el.setAttribute(attr, '');
        entry.matched = now;
        return;
      }
      case 'remove':
        for (const el of found) el.remove();
        return;
      case 'remove-attr': {
        const re = new RegExp(a.p.re, a.p.flags);
        for (const el of found) {
          for (const name of el.getAttributeNames()) if (re.test(name)) el.removeAttribute(name);
        }
        return;
      }
      case 'remove-class': {
        const re = new RegExp(a.p.re, a.p.flags);
        for (const el of found) for (const c of [...el.classList]) if (re.test(c)) el.classList.remove(c);
        return;
      }
    }
  }
}

const KEY_NAME = /^[\w-]+$/;

/** Collects classes and ids not reported yet, for low-generic selectors. */
export class Surveyor {
  readonly #seen = new Set<string>();
  #pending: string[] = [];

  #add(key: string): void {
    if (this.#seen.size >= MAX_SURVEYED || this.#seen.has(key)) return;
    this.#seen.add(key);
    this.#pending.push(key);
  }

  #element(el: Element): void {
    const id = el.getAttribute('id');
    if (id !== null && id !== '' && KEY_NAME.test(id)) this.#add(`#${id}`);
    const cls = el.getAttribute('class');
    if (cls === null || cls === '') return;
    // The attribute string, not classList: no token list object per element.
    if (!cls.includes(' ') && !cls.includes('\t') && !cls.includes('\n')) {
      if (KEY_NAME.test(cls)) this.#add(`.${cls}`);
      return;
    }
    for (const c of cls.split(/\s+/)) if (c !== '' && KEY_NAME.test(c)) this.#add(`.${c}`);
  }

  scan(root: Element): void {
    this.#element(root);
    for (const el of root.querySelectorAll('[id],[class]')) this.#element(el);
  }

  /** Scans what changed (or the whole document); returns new keys in batches. */
  survey(doc: Document, records: readonly MutationRecord[] | null): string[][] {
    if (records === null) {
      if (doc.documentElement) this.scan(doc.documentElement);
    } else {
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element) this.#element(r.target);
        for (const n of r.addedNodes) if (n instanceof Element) this.scan(n);
      }
    }
    const batches: string[][] = [];
    for (let i = 0; i < this.#pending.length; i += BATCH) batches.push(this.#pending.slice(i, i + BATCH));
    this.#pending = [];
    return batches;
  }
}

/** Starts cosmetic filtering in this frame. Returns a stop function. */
export async function startCosmetics(
  doc: Document,
  send: Send,
  meter: CostMeter | null = null,
): Promise<() => void> {
  const page = await send<FrameCosmetics>('cosmetic.page');
  const started = performance.now();
  try {
    return start(doc, send, page, meter);
  } finally {
    if (meter) meter.ms += performance.now() - started;
  }
}

function start(doc: Document, send: Send, page: FrameCosmetics | null, meter: CostMeter | null): () => void {
  const top = doc.defaultView !== null && doc.defaultView === doc.defaultView.top;
  const overlays = page?.overlays === true && top;
  // Per-site annoyance kinds (Popup → Hide): page checks once the body exists.
  const kinds = top ? (page?.annoyances ?? []) : [];
  if (kinds.length > 0) {
    const go = () => watchAnnoyances(doc, kinds, meter);
    if (doc.body) go();
    else doc.addEventListener('DOMContentLoaded', go, { once: true });
  }
  if (page === null || (page.procedural.length === 0 && !page.generic && !overlays)) return () => undefined;

  const scheduler = new Scheduler(meter);
  const runner = page.procedural.length > 0 ? new ProceduralRunner(doc, page.token, page.procedural) : null;
  if (runner !== null && runner.size > 0) scheduler.add(() => runner.run());
  if (page.generic) {
    const surveyor = new Surveyor();
    scheduler.add((records) => {
      for (const keys of surveyor.survey(doc, records)) void send('cosmetic.generic', { keys });
    });
  }

  if (overlays) {
    const guard = new ScrollGuard(doc, meter);
    scheduler.add(() => guard.schedule());
    const later = () => {
      guard.schedule(0);
      setTimeout(() => guard.schedule(0), 1000);
      setTimeout(() => guard.schedule(0), 3000);
    };
    if (doc.readyState === 'complete') later();
    else doc.defaultView?.addEventListener('load', later, { once: true });
    // Scroll locks are often set on <html> or <body> alone (a class or inline style).
    const lockWatch = new MutationObserver(() => guard.schedule());
    const watchRoot = (el: Element | null) =>
      el && lockWatch.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    watchRoot(doc.documentElement);
    if (doc.body) watchRoot(doc.body);
    else doc.addEventListener('DOMContentLoaded', () => watchRoot(doc.body), { once: true });
  }

  const attrs = ['id', 'class', ...(runner ? watchedAttributes(page.procedural) : [])];
  const observer = new MutationObserver((records) => scheduler.queue(records));
  // The document, not its root: a script that writes a blank frame replaces the root.
  observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: attrs });

  // A full pass now (elements parsed so far). The observer reports every
  // element the parser adds later, so the document is not scanned again; at
  // DOMContentLoaded only the procedural filters run once more (styles loaded).
  scheduler.queue(null);
  if (doc.readyState === 'loading' && runner !== null && runner.size > 0) {
    doc.addEventListener('DOMContentLoaded', () => scheduler.queue([]), { once: true });
  }
  return () => observer.disconnect();
}
