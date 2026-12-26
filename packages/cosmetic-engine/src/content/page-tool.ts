/**
 * The page side of NoAd's on-page tools (zapper, element picker): one host
 * element with a closed shadow root, shown in the browser's top layer (a
 * manual popover) so no page z-index can cover it, and an invisible "glass"
 * over the whole window that takes the pointer. The element under the
 * pointer is found by hit-testing (elementsFromPoint), so the page's own
 * click handlers never see the clicks, and full-window covers (age gates,
 * consent walls) at the highest z-index are picked like any other element.
 *
 * If something covers the tool later (another top-layer element, a page that
 * removes unknown nodes), the tool puts itself back on top.
 */

import { TOOL_EVENTS, toolHub } from './tool-hub.ts';
import { applyLook, LOOK_CSS, safeLook, type ToolLook } from './tool-look.ts';

/** Plain-DOM element builder (the tools run in the page's isolated world, without React). */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: { className?: string; text?: string; title?: string; attrs?: Record<string, string> } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (props.className) e.className = props.className;
  if (props.text !== undefined) e.textContent = props.text;
  if (props.title !== undefined) e.title = props.title;
  for (const [k, v] of Object.entries(props.attrs ?? {})) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

/** Short name of an element for labels: `div#overlay.modal`. */
export function describeElement(e: Element): string {
  let s = e.localName;
  if (e.id !== '') s += `#${e.id}`;
  const classes = [...e.classList].slice(0, 2);
  if (classes.length > 0) s += `.${classes.join('.')}`;
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

/** True when the element covers (nearly) the whole window: a full-page cover. */
export function coversWindow(win: Window, e: Element): boolean {
  const r = e.getBoundingClientRect();
  return r.width * r.height >= win.innerWidth * win.innerHeight * 0.9;
}

const HOST_STYLE = [
  'all: initial',
  'position: fixed',
  'inset: 0',
  'width: 100vw',
  'height: 100vh',
  'max-width: none',
  'max-height: none',
  'margin: 0',
  'padding: 0',
  'border: 0',
  'background: transparent',
  'overflow: visible',
  'pointer-events: none',
  'z-index: 2147483647',
  'display: block',
  'visibility: visible',
  'opacity: 1',
]
  .map((d) => `${d} !important`)
  .join('; ');

const BASE_CSS = `
:host { all: initial; }
.glass { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; background: transparent; }
.box { position: fixed; pointer-events: none; box-sizing: border-box; }
.box { border: 2px solid var(--fill); background: color-mix(in srgb, var(--fill) 20%, transparent);
  box-shadow: 0 0 10px color-mix(in srgb, var(--fill) calc(55% * var(--gl)), transparent); }
.box.sel { background: color-mix(in srgb, var(--fill) 38%, transparent); }
.box-label { position: absolute; left: -2px; bottom: calc(100% + 3px); padding: 1px 6px; white-space: nowrap;
  font: 600 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  background: var(--sf); color: var(--ink); border: 1px solid var(--ink); }
.box-label.in { bottom: auto; top: 0; }
`;

export interface PageTool {
  host: HTMLElement;
  shadow: ShadowRoot;
  /** The highlight layer. */
  boxes: HTMLElement;
  /** True when (x, y) is on the tool's own controls. */
  onUi(x: number, y: number): boolean;
  /**
   * Runs `f` when the user clicks `control` (or changes it, for 'input').
   * The page never sees events on the tool: NoAd's first listener stops them
   * and runs the control's action itself, so a page that stops every click
   * in the capture phase cannot break the tool's buttons.
   */
  act(control: Element, f: () => void, type?: 'click' | 'input'): void;
  /** Runs the action of the control at (x, y), or of the focused one (keyboard, 'input'). */
  run(type: 'click' | 'input', at: { x: number; y: number } | 'focus'): void;
  /** Focus is in the tool (a text field). */
  focused(): boolean;
  /** Whether the point is on the tool's text field. */
  onTextField(x: number, y: number): boolean;
  /** The page element at (x, y) under the tool, or null. */
  elementAt(x: number, y: number): Element | null;
  /** Draws boxes (one labelled) around elements. */
  highlight(els: readonly Element[], label: string | null, kind: string): void;
  /** Puts the tool back on top if something covers it at (x, y). */
  keepOnTop(x: number, y: number): void;
  destroy(): void;
}

/**
 * Creates the tool's host. `ui` are the tool's controls (bar, sheet): clicks
 * on them go to them; everywhere else the glass takes the pointer. They are
 * wrappers (`.nw`) that get the dashboard's look.
 */
export function createPageTool(
  doc: Document,
  tag: string,
  css: string,
  ui: HTMLElement[],
  look: ToolLook,
): PageTool {
  const host = doc.createElement(tag);
  host.setAttribute('style', HOST_STYLE);
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = el(doc, 'style', { text: LOOK_CSS + BASE_CSS + css });
  const glass = el(doc, 'div', { className: 'glass', attrs: { 'aria-hidden': 'true' } });
  const boxes = el(doc, 'div', { attrs: { 'aria-hidden': 'true' } });
  const safe = safeLook(look);
  for (const u of [boxes, ...ui]) applyLook(u, safe, doc.defaultView!);
  delete boxes.dataset['shape']; // only the colours: the shape's glow is for the panel
  shadow.append(style, glass, boxes, ...ui);

  const popover = typeof (host as { showPopover?: unknown }).showPopover === 'function';
  if (popover) host.setAttribute('popover', 'manual');
  const show = () => {
    if (!host.isConnected) doc.documentElement.append(host);
    if (!popover) return;
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch {
      // not in the document yet, or the browser refused: the z-index still applies
    }
  };
  show();

  // A page that removes unknown nodes: put the tool back.
  const watch = new MutationObserver(() => {
    if (!host.isConnected) show();
  });
  watch.observe(doc.documentElement, { childList: true });

  const onUi = (x: number, y: number) =>
    ui.some((u) => {
      if (u.hidden) return false;
      const r = u.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });

  const actions = { click: new Map<Element, () => void>(), input: new Map<Element, () => void>() };

  return {
    host,
    shadow,
    boxes,
    onUi,
    act(control, f, type = 'click') {
      actions[type].set(control, f);
    },
    run(type, at) {
      let n: Element | null = at === 'focus' ? shadow.activeElement : shadow.elementFromPoint(at.x, at.y);
      for (; n; n = n.parentElement) {
        const f = actions[type].get(n);
        if (f === undefined) continue;
        if (!(n as HTMLButtonElement).disabled) f();
        return;
      }
    },
    focused: () => doc.activeElement === host,
    onTextField: (x, y) => onUi(x, y) && shadow.elementFromPoint(x, y)?.localName === 'textarea',
    elementAt(x, y) {
      for (const e of doc.elementsFromPoint(x, y)) {
        if (e === host || e === doc.documentElement || e === doc.body) continue;
        return e;
      }
      return null;
    },
    highlight(els, label, kind) {
      boxes.replaceChildren();
      let first = true;
      for (const e of els.slice(0, 200)) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const b = el(doc, 'div', { className: `box ${kind}` });
        b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
        if (first && label !== null) {
          // Inside the box when there is no room above it (a full-page cover).
          b.append(el(doc, 'span', { className: `box-label${r.top < 22 ? ' in' : ''}`, text: label }));
        }
        first = false;
        boxes.append(b);
      }
    },
    keepOnTop(x, y) {
      const top = doc.elementsFromPoint(x, y)[0];
      if (top !== undefined && top !== host) show();
    },
    destroy() {
      watch.disconnect();
      if (popover) {
        try {
          host.hidePopover();
        } catch {
          // already hidden
        }
      }
      host.remove();
    },
  };
}

/**
 * Window listeners in the capture phase, so the page never sees the pointer
 * events of a tool session. Through the content script's hub (installed at
 * document_start) when there is one: its listeners run before any the page
 * added. Events a script made (not the user) are dropped.
 */
export function captureEvents(
  win: Window,
  tool: PageTool,
  handlers: {
    move(x: number, y: number): void;
    click(x: number, y: number): void;
    key(e: KeyboardEvent): void;
    /** A right-click: the way out that needs no keyboard. */
    close(): void;
    /** Whether the page has the keyboard (Esc works). */
    keys(has: boolean): void;
  },
): () => void {
  const on = (e: Event) => {
    if (e.type === 'keydown') {
      // Keys typed in the tool's text field are the tool's, not the page's.
      if (tool.focused()) e.stopImmediatePropagation();
      if (e.isTrusted) handlers.key(e as KeyboardEvent);
      return;
    }
    if (e.type === 'input') {
      if (!tool.focused()) return;
      e.stopImmediatePropagation();
      if (e.isTrusted) tool.run('input', 'focus');
      return;
    }
    const m = e as MouseEvent;
    const t = (e as TouchEvent).touches?.[0];
    const x = t ? t.clientX : m.clientX;
    const y = t ? t.clientY : m.clientY;
    if (e.type === 'contextmenu') {
      e.stopImmediatePropagation();
      if (tool.onTextField(x, y)) return; // the browser's menu: copy and paste
      e.preventDefault();
      if (e.isTrusted) handlers.close();
      return;
    }
    // A click from the keyboard (Enter or Space on a focused button) has no position.
    const byKey = e.type === 'click' && m.detail === 0 && tool.focused();
    if (byKey || tool.onUi(x, y)) {
      // The tool's own controls: hidden from the page; the browser's default
      // action (focus, a checkbox, a slider) still happens.
      e.stopImmediatePropagation();
      if (e.isTrusted && e.type === 'click') tool.run('click', byKey ? 'focus' : { x, y });
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.isTrusted) return;
    if (e.type === 'mousemove') handlers.move(x, y);
    else if (e.type === 'click') handlers.click(x, y);
  };
  const releaseFocus = keepKeys(win, (has) => handlers.keys(has));
  const hub = toolHub();
  if (hub) hub.set(on);
  else for (const t of TOOL_EVENTS) win.addEventListener(t, on, { capture: true, passive: false });
  return () => {
    releaseFocus();
    if (hub) hub.set(null);
    else for (const t of TOOL_EVENTS) win.removeEventListener(t, on, { capture: true });
  };
}

/**
 * Keeps the keyboard on the page while a tool runs. Keys go to the frame that
 * has the focus: with the focus in an embedded frame (a player, an ad), Esc
 * would never reach the tool. So the focus comes back to the page at the
 * start and each time a frame takes it. `onKeys` hears whether the page has the
 * keyboard: when the popup closes, some browsers (Vivaldi) leave it in their
 * own controls until the user clicks the page, and a script cannot take it.
 */
function keepKeys(win: Window, onKeys: (has: boolean) => void): () => void {
  const doc = win.document;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const take = () => {
    const a = doc.activeElement;
    if (a === null || !/^(iframe|frame|object|embed)$/.test(a.localName)) return;
    (a as HTMLElement).blur();
    win.focus();
  };
  // The short wait: the frame has the focus only after this event, and a frame that fights for it cannot spin.
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      take();
      tell();
    }, 60);
  };
  const tell = () => onKeys(doc.hasFocus());
  take();
  tell();
  win.addEventListener('focus', tell);
  win.addEventListener('blur', later);
  win.addEventListener('mousemove', later, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    win.removeEventListener('focus', tell);
    win.removeEventListener('blur', later);
    win.removeEventListener('mousemove', later, { capture: true });
  };
}

const SVG = 'http://www.w3.org/2000/svg';
/** A small line icon for a tool's bar. */
export function icon(doc: Document, paths: string[], className = 'ic', box = 24): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', `0 0 ${box} ${box}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = doc.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/**
 * The visible way out, the same in every tool. It names what works now: a
 * right-click always, Esc once the page has the keyboard (`keys`).
 */
export function closeButton(
  doc: Document,
  what: string,
): { button: HTMLButtonElement; keys: (has: boolean) => void } {
  const esc = el(doc, 'kbd', { text: 'Esc' });
  const button = el(
    doc,
    'button',
    {
      className: 'esc',
      title: `Right-click anywhere to close ${what}`,
      attrs: { type: 'button', 'data-k': 'close' },
    },
    [esc, el(doc, 'kbd', { text: 'Right-click' }), 'Close'],
  );
  return {
    button,
    keys: (has) => {
      esc.hidden = !has;
    },
  };
}

/** The bigger / smaller element under the pointer (↑ / ↓ keys). */
export class DepthWalker {
  #base: Element | null = null;
  #up: Element[] = [];
  readonly #doc: Document;
  constructor(doc: Document) {
    this.#doc = doc;
  }
  /** The element under the pointer changed: start again from it. */
  at(e: Element | null): Element | null {
    if (e !== this.#base) {
      this.#base = e;
      this.#up = [];
    }
    return this.current;
  }
  get current(): Element | null {
    return this.#up.at(-1) ?? this.#base;
  }
  bigger(): Element | null {
    const c = this.current;
    const p = c?.parentElement;
    if (p && p !== this.#doc.body && p !== this.#doc.documentElement) this.#up.push(p);
    return this.current;
  }
  smaller(): Element | null {
    this.#up.pop();
    return this.current;
  }
}
