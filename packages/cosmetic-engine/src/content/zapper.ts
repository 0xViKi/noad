/**
 * Zapper page script (isolated world, top frame). Hover shows what a click
 * hides; a click hides it at once and reports a selector to the background,
 * which keeps it as a temporary filter for this site until the tab closes.
 * After each zap the page's scrolling is unlocked (overlays often lock it).
 * Esc stops; Ctrl+Z (or Undo) brings the last element back.
 */
import { candidatesFor } from './picker.ts';
import { unlockScroll } from './unlock.ts';

export interface ZapperHooks {
  zap(selector: string): Promise<boolean>;
  undo(selector: string): Promise<void>;
}

const CSS = `
:host { all: initial; }
.box { position: fixed; pointer-events: none; border: 2px solid #ff4d5e; background: rgba(255,77,94,.18); box-sizing: border-box; }
.bar { position: fixed; right: 12px; bottom: 12px; display: flex; gap: 8px; align-items: center; padding: 8px 10px;
  font: 13px/1.3 system-ui, sans-serif; color: #e6e9ef; background: #12151c; border: 1px solid #3b4357; border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0,0,0,.45); pointer-events: auto; }
.bar b { color: #ff8a95; }
button { font: inherit; color: #e6e9ef; background: #2a3040; border: 1px solid #3b4357; border-radius: 6px; padding: 3px 9px; cursor: pointer; }
button:disabled { opacity: .45; cursor: default; }
`;

/** The selector to keep for `el`: the most specific candidate that matches it alone, else the most specific. */
export function zapSelector(doc: Document, el: Element): string | null {
  const c = candidatesFor(doc, el);
  return (c.find((x) => x.count === 1) ?? c[0])?.selector ?? null;
}

export function startZapper(doc: Document, hooks: ZapperHooks): () => void {
  const win = doc.defaultView!;
  const host = doc.createElement('noad-zapper');
  host.setAttribute(
    'style',
    'all: initial !important; position: fixed !important; z-index: 2147483647 !important;',
  );
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = CSS;
  const box = doc.createElement('div');
  box.className = 'box';
  box.hidden = true;
  const bar = doc.createElement('div');
  bar.className = 'bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'NoAd zapper');
  const label = doc.createElement('span');
  const undoBtn = doc.createElement('button');
  undoBtn.textContent = 'Undo';
  const unlockBtn = doc.createElement('button');
  unlockBtn.textContent = 'Unlock scroll';
  const done = doc.createElement('button');
  done.textContent = 'Done';
  bar.append(label, undoBtn, unlockBtn, done);
  shadow.append(style, box, bar);
  doc.documentElement.append(host);

  const zapped: { el: HTMLElement; selector: string; value: string; priority: string }[] = [];
  let hovered: Element | null = null;
  const render = () => {
    label.replaceChildren();
    const b = doc.createElement('b');
    b.textContent = 'Zapper';
    label.append(b, ` · click to hide · ${zapped.length} hidden · Esc to stop`);
    undoBtn.disabled = zapped.length === 0;
  };
  render();

  const inUi = (t: EventTarget | null) => t === host;
  const targetOf = (e: Event): Element | null => {
    const t = e.composedPath()[0];
    if (!(t instanceof Element) || inUi(e.target) || host.contains(t)) return null;
    return t === doc.documentElement || t === doc.body ? null : t;
  };
  const draw = () => {
    if (!hovered) {
      box.hidden = true;
      return;
    }
    const r = hovered.getBoundingClientRect();
    box.hidden = false;
    box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  };

  const zap = (el: Element) => {
    const selector = zapSelector(doc, el);
    if (selector === null || !(el instanceof HTMLElement)) return;
    zapped.push({
      el,
      selector,
      value: el.style.getPropertyValue('display'),
      priority: el.style.getPropertyPriority('display'),
    });
    // Hidden at once; once NoAd keeps the selector (a stylesheet for this
    // site in this tab), the inline style goes, so "Show" in the popup works.
    const entry = zapped.at(-1)!;
    el.style.setProperty('display', 'none', 'important');
    hovered = null;
    draw();
    render();
    unlockScroll(doc);
    void hooks.zap(selector).then((kept) => {
      if (!zapped.includes(entry)) return; // undone meanwhile
      if (kept) restore(entry);
      else {
        restore(entry);
        zapped.splice(zapped.indexOf(entry), 1);
        render();
        label.append(' · NoAd could not keep that one');
      }
    });
  };
  const restore = (z: (typeof zapped)[number]) => {
    if (z.value === '') z.el.style.removeProperty('display');
    else z.el.style.setProperty('display', z.value, z.priority);
  };
  const undo = () => {
    const last = zapped.pop();
    if (!last) return;
    restore(last);
    render();
    void hooks.undo(last.selector);
  };

  // Capture phase, so the page never sees the clicks that zap.
  const swallow = (e: Event) => {
    if (inUi(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onMove = (e: MouseEvent) => {
    const t = targetOf(e);
    if (t !== hovered) {
      hovered = t;
      draw();
    }
  };
  const onClick = (e: MouseEvent) => {
    if (inUi(e.target)) return;
    swallow(e);
    const t = targetOf(e);
    if (t) zap(t);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      stop();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  };
  const onScroll = () => draw();
  const events: [string, EventListener][] = [
    ['mousemove', onMove as EventListener],
    ['click', onClick as EventListener],
    ['mousedown', swallow],
    ['mouseup', swallow],
    ['pointerdown', swallow],
    ['pointerup', swallow],
    ['auxclick', swallow],
    ['contextmenu', swallow],
    ['keydown', onKey as EventListener],
  ];
  for (const [t, f] of events) win.addEventListener(t, f, true);
  win.addEventListener('scroll', onScroll, true);
  undoBtn.addEventListener('click', undo);
  unlockBtn.addEventListener('click', () => unlockScroll(doc));
  done.addEventListener('click', () => stop());

  function stop() {
    for (const [t, f] of events) win.removeEventListener(t, f, true);
    win.removeEventListener('scroll', onScroll, true);
    host.remove();
  }
  return stop;
}
