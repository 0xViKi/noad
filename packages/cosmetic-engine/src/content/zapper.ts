/**
 * Zapper page script (isolated world, top frame). Hover shows what a click
 * hides; a click hides it at once and reports a selector to the background,
 * which keeps it as a temporary filter for this site until the tab closes.
 *
 * The bar and the highlight are in the browser's top layer, and a glass over
 * the window takes the pointer (page-tool.ts): full-window covers at the
 * highest z-index are picked like anything else, and the page never sees the
 * clicks. ↑ / ↓ choose a bigger or smaller element. "Remove" takes the
 * element out of the page and keeps taking it out if the page adds it again;
 * "Hide" leaves it in the page, hidden by NoAd's stylesheet (a user
 * stylesheet: the page's own styles cannot show it again). After each zap,
 * the page is unlocked (scrolling back, blur off). Esc stops; Ctrl+Z (or
 * Undo) brings the last element back.
 */
import { candidatesFor } from './picker.ts';
import {
  captureEvents,
  coversWindow,
  createPageTool,
  DepthWalker,
  describeElement,
  el,
  type ToolShape,
} from './page-tool.ts';
import { unlockScroll } from './unlock.ts';

export interface ZapperHooks {
  zap(selector: string): Promise<boolean>;
  undo(selector: string): Promise<void>;
}

const CSS = `
.box.zap { border: 2px solid #ff4d5e; background: rgba(255,77,94,.18); }
.box.zap .box-label { background: #ff4d5e; color: #fff; }
.bar { --tool: #ff4d5e; position: fixed; right: 12px; bottom: 12px; display: flex; gap: 6px; align-items: center; padding: 7px 9px;
  font: 12.5px/1.3 system-ui, sans-serif; color: #e6e9ef; background: #12151c; border: 1px solid #3b4357;
  border-left: 3px solid #ff4d5e; box-shadow: 0 8px 28px rgba(0,0,0,.5); pointer-events: auto; max-width: calc(100vw - 24px);
  flex-wrap: wrap; }
.bar.left { right: auto; left: 12px; }
.bar b { color: #ff8a95; letter-spacing: .04em; }
.status { color: #9aa3b5; }
button { font: inherit; color: #e6e9ef; background: #2a3040; border: 1px solid #3b4357; padding: 3px 9px; cursor: pointer; }
button:hover:not(:disabled) { border-color: #ff8a95; }
button:disabled { opacity: .45; cursor: default; }
.seg { display: inline-flex; border: 1px solid #3b4357; }
.seg button { border: 0; background: transparent; color: #9aa3b5; font-weight: 600; font-size: 11px;
  letter-spacing: .06em; text-transform: uppercase; padding: 3px 8px; }
.seg button[aria-pressed='true'] { background: #ff4d5e; color: #fff; }
`;

/** The selector to keep for `el`: the most specific candidate that matches it alone, else the most specific. */
export function zapSelector(doc: Document, e: Element): string | null {
  const c = candidatesFor(doc, e);
  return (c.find((x) => x.count === 1) ?? c[0])?.selector ?? null;
}

/** How a zap takes the element away. */
export type ZapMode = 'hide' | 'remove';

interface Zapped {
  el: HTMLElement;
  selector: string;
  mode: ZapMode;
  /** Hide: the inline display before. */
  value: string;
  priority: string;
  /** Remove: where it was. */
  parent: Node | null;
  next: Node | null;
}

/**
 * Takes out elements matching the removed selectors whenever the page adds
 * them again, for as long as the page lives (after the zapper ends too).
 */
class RemoveGuard {
  readonly #selectors = new Set<string>();
  #observer: MutationObserver | null = null;
  #queued = false;
  readonly #doc: Document;
  constructor(doc: Document) {
    this.#doc = doc;
  }
  add(selector: string): void {
    this.#selectors.add(selector);
    if (this.#observer) return;
    this.#observer = new MutationObserver(() => {
      if (this.#queued) return;
      this.#queued = true;
      queueMicrotask(() => {
        this.#queued = false;
        this.sweep();
      });
    });
    this.#observer.observe(this.#doc.documentElement, { childList: true, subtree: true });
  }
  delete(selector: string): void {
    this.#selectors.delete(selector);
    if (this.#selectors.size === 0) {
      this.#observer?.disconnect();
      this.#observer = null;
    }
  }
  sweep(): void {
    for (const s of this.#selectors) {
      for (const e of this.#doc.querySelectorAll(s)) {
        if (e !== this.#doc.documentElement && e !== this.#doc.body) e.remove();
      }
    }
  }
}

const guards = new WeakMap<Document, RemoveGuard>();

export function startZapper(doc: Document, hooks: ZapperHooks, shape: ToolShape = 'neon'): () => void {
  const win = doc.defaultView!;
  const guard = guards.get(doc) ?? new RemoveGuard(doc);
  guards.set(doc, guard);

  const bar = el(doc, 'div', { className: 'bar', attrs: { role: 'toolbar', 'aria-label': 'NoAd zapper' } });
  const title = el(doc, 'b', { text: 'Zapper' });
  const hideBtn = el(doc, 'button', {
    text: 'Hide',
    title: 'Hide the element (it stays in the page)',
    attrs: { 'aria-pressed': 'true' },
  });
  const removeBtn = el(doc, 'button', {
    text: 'Remove',
    title: 'Take the element out of the page; NoAd keeps it out if the page adds it again',
    attrs: { 'aria-pressed': 'false' },
  });
  const seg = el(doc, 'span', { className: 'seg', attrs: { role: 'group', 'aria-label': 'How to zap' } }, [
    hideBtn,
    removeBtn,
  ]);
  const unlockBtn = el(doc, 'button', {
    text: 'Unlock page',
    title: 'Give scrolling back and remove the blur and empty backdrops',
  });
  const undoBtn = el(doc, 'button', { text: 'Undo', title: 'Bring the last element back (Ctrl+Z)' });
  const done = el(doc, 'button', { text: 'Done', title: 'Stop the zapper (Esc)' });
  const status = el(doc, 'span', { className: 'status', attrs: { role: 'status' } });
  bar.append(title, seg, unlockBtn, undoBtn, done, status);
  const tool = createPageTool(doc, 'noad-zapper', CSS, [bar], shape);

  let mode: ZapMode = 'hide';
  const zapped: Zapped[] = [];
  const walker = new DepthWalker(doc);
  let pointer = { x: 0, y: 0 };
  let note = '';
  const render = () => {
    status.textContent = `${zapped.length} zapped · ↑↓ bigger/smaller · Esc${note ? ` · ${note}` : ''}`;
    undoBtn.disabled = zapped.length === 0;
    hideBtn.setAttribute('aria-pressed', String(mode === 'hide'));
    removeBtn.setAttribute('aria-pressed', String(mode === 'remove'));
  };
  render();

  const draw = () => {
    const cur = walker.current;
    if (!cur || !cur.isConnected) {
      tool.highlight([], null, 'zap');
      return;
    }
    const label = `${describeElement(cur)}${coversWindow(win, cur) ? ' · full-page cover' : ''}`;
    tool.highlight([cur], label, 'zap');
    // Keep the bar off the element when it sits bottom right.
    const r = cur.getBoundingClientRect();
    bar.classList.toggle(
      'left',
      r.right > win.innerWidth - 360 && r.bottom > win.innerHeight - 60 && r.left > 380,
    );
  };

  const restore = (z: Zapped) => {
    if (z.mode === 'remove') {
      guard.delete(z.selector);
      if (z.parent?.isConnected) z.parent.insertBefore(z.el, z.next?.parentNode === z.parent ? z.next : null);
    } else if (z.value === '') z.el.style.removeProperty('display');
    else z.el.style.setProperty('display', z.value, z.priority);
  };

  const zap = (target: Element) => {
    const selector = zapSelector(doc, target);
    if (selector === null || !(target instanceof HTMLElement)) return;
    const entry: Zapped = {
      el: target,
      selector,
      mode,
      value: target.style.getPropertyValue('display'),
      priority: target.style.getPropertyPriority('display'),
      parent: target.parentNode,
      next: target.nextSibling,
    };
    zapped.push(entry);
    // Gone at once; once NoAd keeps the selector (a stylesheet for this site in
    // this tab), a hidden element's inline style goes, so "Show" in the popup works.
    if (mode === 'remove') {
      target.remove();
      guard.add(selector);
    } else target.style.setProperty('display', 'none', 'important');
    walker.at(null);
    note = '';
    draw();
    render();
    unlockScroll(doc);
    void hooks.zap(selector).then((kept) => {
      if (!zapped.includes(entry)) return; // undone meanwhile
      if (entry.mode === 'hide') {
        // The stylesheet hides it now (or nothing does: bring it back and say so).
        if (entry.value === '') target.style.removeProperty('display');
        else target.style.setProperty('display', entry.value, entry.priority);
      }
      if (!kept) {
        restore(entry);
        zapped.splice(zapped.indexOf(entry), 1);
        note = 'NoAd could not keep that one';
        render();
      }
    });
  };

  const undo = () => {
    const last = zapped.pop();
    if (!last) return;
    restore(last);
    note = '';
    render();
    draw();
    void hooks.undo(last.selector);
  };

  const stopEvents = captureEvents(win, tool, {
    move(x, y) {
      pointer = { x, y };
      tool.keepOnTop(x, y);
      const before = walker.current;
      if (walker.at(tool.elementAt(x, y)) !== before) draw();
    },
    click(x, y) {
      tool.keepOnTop(x, y);
      const t = walker.current ?? walker.at(tool.elementAt(x, y));
      if (t) zap(t);
    },
    key(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        stop();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!walker.current) walker.at(tool.elementAt(pointer.x, pointer.y));
        walker.bigger();
        draw();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        walker.smaller();
        draw();
      } else if (e.key === 'Enter' && walker.current) {
        e.preventDefault();
        zap(walker.current);
      }
    },
  });
  const onScroll = () => draw();
  win.addEventListener('scroll', onScroll, { capture: true, passive: true });

  tool.act(hideBtn, () => {
    mode = 'hide';
    render();
  });
  tool.act(removeBtn, () => {
    mode = 'remove';
    render();
  });
  tool.act(undoBtn, undo);
  tool.act(unlockBtn, () => {
    const r = unlockScroll(doc);
    note =
      r.unlocked || r.unblurred > 0 || r.backdrops > 0
        ? 'page unlocked'
        : 'the page did not lock scrolling or blur its content';
    render();
  });
  tool.act(done, () => stop());

  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    stopEvents();
    win.removeEventListener('scroll', onScroll, { capture: true });
    tool.destroy();
  }
  return stop;
}
export type { ToolShape } from './page-tool.ts';
