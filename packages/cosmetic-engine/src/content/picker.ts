/**
 * Element picker, page side (isolated world, top frame). It highlights the
 * element under the pointer, proposes selectors for the clicked one and tests
 * selectors the UI sends. All of its own nodes are in a closed shadow root,
 * so the page cannot read or restyle them. The UI is an extension page in a
 * frame; it talks to this script over a MessageChannel that it accepts only
 * with the session's token.
 *
 * Messages, UI to page: test, preview, repick, saved, close.
 * Messages, page to UI: picking, picked, tested.
 */
import { parseProcedural, containsProcedural } from '../procedural.ts';
import { isSafeSelector } from '../css.ts';
import { networkFilterFor } from '../picker-net.ts';
import { select } from './evaluate.ts';

export interface PickerCandidate {
  selector: string;
  count: number;
}

export interface PickedMessage {
  type: 'picked';
  host: string;
  candidates: PickerCandidate[];
  network: string[];
}

export interface TestedMessage {
  type: 'tested';
  selector: string;
  /** -1: the selector is invalid. */
  count: number;
  /** Matches the root element or the body: never saved. */
  root: boolean;
  /** Matches the page's main content: saved only after the user confirms. */
  main: boolean;
}

export type PageToUi = { type: 'picking' } | PickedMessage | TestedMessage;
export type UiToPage =
  | { type: 'test'; selector: string }
  | { type: 'preview'; selector: string | null }
  | { type: 'repick' }
  | { type: 'saved'; selector: string }
  | { type: 'close' };

/** Ancestors considered for candidates. */
const MAX_DEPTH = 8;
const MAX_CLASSES = 3;
const MAX_CANDIDATES = 12;

/** Generated names (hashes, CSS-in-JS) change between page loads: not used in selectors. */
export function looksRandom(name: string): boolean {
  if (name.length > 40) return true;
  if (/^(css|sc|jsx|emotion|styled)-[a-z0-9]+$/i.test(name)) return true;
  const digits = (name.match(/\d/g) ?? []).length;
  if (digits >= 4 && digits / name.length > 0.3) return true;
  // Mixed case and digits with no separator, like "aB3xY9kq".
  if (/^[A-Za-z0-9]{6,}$/.test(name) && /\d/.test(name) && /[a-z]/.test(name) && /[A-Z]/.test(name)) {
    return true;
  }
  return false;
}

const esc = (s: string) => CSS.escape(s);

function part(el: Element): string[] {
  const tag = el.localName;
  const out: string[] = [];
  if (el.id !== '' && !looksRandom(el.id)) out.push(`#${esc(el.id)}`);
  const classes = [...el.classList].filter((c) => !looksRandom(c)).slice(0, MAX_CLASSES);
  if (classes.length > 0) out.push(`${tag}${classes.map((c) => `.${esc(c)}`).join('')}`);
  const src = el.getAttribute('src');
  if (src !== null && src !== '' && src.length < 200 && /^(img|iframe|video|embed|source)$/.test(tag)) {
    out.push(`${tag}[src="${src.replace(/["\\]/g, '\\$&')}"]`);
  }
  return out;
}

function nthPath(el: Element, doc: Document): string {
  const steps: string[] = [];
  for (let e: Element | null = el; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    const same = e.parentElement
      ? [...e.parentElement.children].filter((c) => c.localName === e.localName)
      : [e];
    steps.unshift(same.length > 1 ? `${e.localName}:nth-of-type(${same.indexOf(e) + 1})` : e.localName);
    if (steps.length >= MAX_DEPTH) break;
  }
  return `body > ${steps.join(' > ')}`;
}

/** Counts matches, or -1 for an invalid or unsafe selector. */
export function countMatches(doc: Document, selector: string): number {
  return match(doc, selector)?.length ?? -1;
}

function match(doc: Document, selector: string): Element[] | null {
  try {
    if (containsProcedural(selector)) {
      const p = parseProcedural(selector);
      return p.ok ? select(doc, p.filter, null) : null;
    }
    if (!isSafeSelector(selector)) return null;
    return [...doc.querySelectorAll(selector)];
  } catch {
    return null;
  }
}

/** Selector candidates for `el`, most specific to the element first, each with its match count. */
export function candidatesFor(doc: Document, el: Element): PickerCandidate[] {
  const seen = new Set<string>();
  const out: PickerCandidate[] = [];
  const add = (selector: string) => {
    if (seen.has(selector) || out.length >= MAX_CANDIDATES) return;
    seen.add(selector);
    const count = countMatches(doc, selector);
    if (count > 0) out.push({ selector, count });
  };
  let depth = 0;
  for (let e: Element | null = el; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    const own = part(e);
    for (const p of own) add(p);
    // Child of a named parent: often unique where the child alone is not.
    const parent = e.parentElement;
    if (parent && parent !== doc.body && own[0] !== undefined) {
      const named = part(parent)[0];
      if (named !== undefined) add(`${named} > ${own[0]}`);
    }
    if (++depth >= MAX_DEPTH) break;
  }
  add(nthPath(el, doc));
  return out;
}

/** Blocking-filter suggestions from the URLs the element and its children load. */
export function networkFor(el: Element): string[] {
  const urls = new Set<string>();
  const nodes = [el, ...el.querySelectorAll('[src]')].slice(0, 50);
  for (const n of nodes) {
    const src = (n as HTMLImageElement).src;
    if (typeof src === 'string' && src !== '') {
      const f = networkFilterFor(src);
      if (f !== null) urls.add(f);
    }
  }
  return [...urls].slice(0, 5);
}

/** The element that holds the page's main content, or null. */
export function mainContent(doc: Document): Element | null {
  const named = doc.querySelector('main, [role="main"], article');
  if (named) return named;
  let best: Element | null = null;
  let most = 0;
  for (const el of doc.querySelectorAll('div, section')) {
    let own = 0;
    for (const p of el.children) if (p.localName === 'p') own += p.textContent?.length ?? 0;
    if (own > most) [best, most] = [el, own];
  }
  return most >= 500 ? best : null;
}

export function testSelector(doc: Document, selector: string): TestedMessage {
  const found = match(doc, selector);
  if (found === null) return { type: 'tested', selector, count: -1, root: false, main: false };
  const main = mainContent(doc);
  return {
    type: 'tested',
    selector,
    count: found.length,
    root: found.some((e) => e === doc.documentElement || e === doc.body || e === doc.head),
    main: main !== null && found.some((e) => e === main || e.contains(main)),
  };
}

const PANEL_CSS = `
:host { all: initial; }
.box { position: fixed; pointer-events: none; box-sizing: border-box; z-index: 2147483646;
  border: 2px solid #c6ff00; background: rgba(198, 255, 0, 0.18); }
.box.match { border-color: #ff2e63; background: rgba(255, 46, 99, 0.2); }
iframe { position: fixed; right: 12px; bottom: 12px; width: 400px; height: 480px;
  max-height: calc(100vh - 24px); border: 0; border-radius: 10px; z-index: 2147483647;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5); color-scheme: normal; background: transparent; }
iframe.left { right: auto; left: 12px; }
`;

/** Starts a picker session. Returns a function that ends it. */
/** `uiOrigin`: the origin of the UI document; the token and port are sent only there. */
export function startPicker(doc: Document, token: string, uiUrl: string, uiOrigin: string): () => void {
  const win = doc.defaultView!;
  const host = doc.createElement('noad-picker');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = PANEL_CSS;
  const boxes = doc.createElement('div');
  const frame = doc.createElement('iframe');
  const ui = new URL(uiUrl);
  ui.hash = token;
  frame.src = ui.href;
  frame.title = 'NoAd element picker';
  shadow.append(style, boxes, frame);
  // Pages restyle `noad-picker` at their peril: the shadow root is closed and the frame is fixed.
  host.setAttribute(
    'style',
    'all: initial !important; position: fixed !important; z-index: 2147483647 !important;',
  );
  doc.documentElement.append(host);

  const channel = new MessageChannel();
  const port = channel.port1;
  const send = (m: PageToUi) => port.postMessage(m);
  let picking = true;
  let hovered: Element | null = null;
  let picked: Element | null = null;
  /** ArrowUp history, for ArrowDown. */
  const below: Element[] = [];
  let preview: HTMLStyleElement | null = null;
  let highlighted: Element[] = [];

  const draw = () => {
    boxes.replaceChildren();
    const els = picking
      ? hovered
        ? [hovered]
        : []
      : highlighted.length > 0
        ? highlighted
        : picked
          ? [picked]
          : [];
    for (const el of els.slice(0, 200)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const b = doc.createElement('div');
      b.className = picking ? 'box' : 'box match';
      b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
      boxes.append(b);
    }
  };

  const target = (e: Event): Element | null => {
    const t = e.composedPath()[0];
    if (!(t instanceof Element) || t === host || host.contains(t)) return null;
    return t === doc.documentElement || t === doc.body ? null : t;
  };

  const onMove = (e: MouseEvent) => {
    if (!picking) return;
    const t = target(e);
    if (t === null || t === hovered) return;
    hovered = t;
    below.length = 0;
    draw();
  };

  const choose = (el: Element) => {
    picking = false;
    picked = el;
    highlighted = [el];
    draw();
    send({
      type: 'picked',
      host: win.location.hostname,
      candidates: candidatesFor(doc, el),
      network: networkFor(el),
    });
  };

  const onClick = (e: MouseEvent) => {
    const t = target(e);
    if (t === null) return; // a click in the panel
    e.preventDefault();
    e.stopImmediatePropagation();
    if (picking && e.type === 'click') choose(hovered ?? t);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      stop();
    } else if (picking && hovered && e.key === 'ArrowUp' && hovered.parentElement) {
      e.preventDefault();
      if (hovered.parentElement !== doc.body && hovered.parentElement !== doc.documentElement) {
        below.push(hovered);
        hovered = hovered.parentElement;
        draw();
      }
    } else if (picking && e.key === 'ArrowDown' && below.length > 0) {
      e.preventDefault();
      hovered = below.pop()!;
      draw();
    } else if (picking && hovered && e.key === 'Enter') {
      e.preventDefault();
      choose(hovered);
    }
  };

  /** Elements hidden inline for a procedural preview (no stylesheet can express it). */
  let inline: HTMLElement[] = [];
  const hideInline = (selector: string): HTMLElement[] => {
    const els = (match(doc, selector) ?? []).filter((el): el is HTMLElement => el instanceof HTMLElement);
    for (const el of els) el.style.setProperty('display', 'none', 'important');
    return els;
  };
  const setPreview = (selector: string | null) => {
    preview?.remove();
    preview = null;
    for (const el of inline) el.style.removeProperty('display');
    inline = [];
    if (selector === null) return;
    if (containsProcedural(selector)) {
      inline = hideInline(selector);
    } else if (isSafeSelector(selector)) {
      preview = doc.createElement('style');
      preview.textContent = `${selector}{display:none!important}`;
      (doc.head ?? doc.documentElement).append(preview);
    }
  };

  port.onmessage = (e: MessageEvent<UiToPage>) => {
    const m = e.data;
    switch (m.type) {
      case 'test': {
        const r = testSelector(doc, m.selector);
        highlighted = match(doc, m.selector) ?? [];
        draw();
        send(r);
        break;
      }
      case 'preview':
        setPreview(m.selector);
        draw();
        break;
      case 'repick':
        setPreview(null);
        picking = true;
        picked = null;
        highlighted = [];
        draw();
        send({ type: 'picking' });
        break;
      case 'saved':
        // The background inserts the stylesheet; a procedural rule hides here until the next load.
        setPreview(null);
        if (containsProcedural(m.selector)) hideInline(m.selector);
        break;
      case 'close':
        stop();
        break;
    }
  };

  frame.addEventListener(
    'load',
    () => {
      frame.contentWindow?.postMessage({ noadPicker: token }, uiOrigin, [channel.port2]);
      send({ type: 'picking' });
    },
    { once: true },
  );

  const redraw = () => draw();
  const opts = { capture: true };
  win.addEventListener('mousemove', onMove, opts);
  win.addEventListener('click', onClick, opts);
  win.addEventListener('mousedown', onClick, opts);
  win.addEventListener('mouseup', onClick, opts);
  win.addEventListener('keydown', onKey, opts);
  win.addEventListener('scroll', redraw, { capture: true, passive: true });
  win.addEventListener('resize', redraw, { passive: true });

  let stopped = false;
  function stop(): void {
    if (stopped) return;
    stopped = true;
    setPreview(null);
    win.removeEventListener('mousemove', onMove, opts);
    win.removeEventListener('click', onClick, opts);
    win.removeEventListener('mousedown', onClick, opts);
    win.removeEventListener('mouseup', onClick, opts);
    win.removeEventListener('keydown', onKey, opts);
    win.removeEventListener('scroll', redraw, { capture: true });
    win.removeEventListener('resize', redraw);
    port.close();
    host.remove();
  }
  return stop;
}
