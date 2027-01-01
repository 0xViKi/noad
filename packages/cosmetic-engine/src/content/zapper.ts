/**
 * Snooze (`zapper` in the code), the page script (isolated world, top frame). Hover shows what a click
 * hides; a click hides it at once and reports a selector to the background,
 * which keeps it as a temporary filter until the page loads again.
 *
 * The bar and the highlight are in the browser's top layer, and a glass over
 * the window takes the pointer (page-tool.ts): full-window covers at the
 * highest z-index are picked like anything else, and the page never sees the
 * clicks. ↑ / ↓ choose a bigger or smaller element. "Remove" takes the
 * element out of the page and keeps taking it out if the page adds it again;
 * "Hide" leaves it in the page, hidden by NoAd's stylesheet (a user
 * stylesheet: the page's own styles cannot show it again). After each zap,
 * the page is unlocked (scrolling back, blur off). A right-click or Esc
 * stops; Ctrl+Z (or Undo) brings the last element back.
 */
import { byPlace, exactSelector } from './picker.ts';
import {
  captureEvents,
  coversWindow,
  createPageTool,
  DepthWalker,
  describeElement,
  el,
  closeButton,
  icon,
} from './page-tool.ts';
import type { ToolLook } from './tool-look.ts';
import { unlockScroll } from './unlock.ts';

export interface ZapperHooks {
  zap(selector: string): Promise<boolean>;
  undo(selector: string): Promise<void>;
}

const CSS = `
.nw { position: fixed; right: 14px; bottom: 14px; }
.nw.left { right: auto; left: 14px; }
.bar { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; padding: 9px 11px; }
.tt { min-width: 96px; }
`;

/** How a zap takes the element away. */
export type ZapMode = 'hide' | 'remove';

interface Zapped {
  el: HTMLElement;
  selector: string;
  mode: ZapMode;
  /** Hide: the inline display before. */
  value: string;
  priority: string;
  /** Remove: what keeps its place. */
  holder: HTMLElement | Comment | null;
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

export function startZapper(doc: Document, hooks: ZapperHooks, look: ToolLook): () => void {
  const win = doc.defaultView!;
  const guard = guards.get(doc) ?? new RemoveGuard(doc);
  guards.set(doc, guard);

  const button = (text: string, k: string, title: string, pressed?: boolean) =>
    el(doc, 'button', {
      text,
      title,
      attrs: {
        type: 'button',
        'data-k': k,
        ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }),
      },
    });
  const hideBtn = button('Hide', 'hide', 'Hide the element (it stays in the page)', true);
  const removeBtn = button(
    'Remove',
    'remove',
    'Take the element out of the page; NoAd keeps it out if the page adds it again',
    false,
  );
  const unlockBtn = button(
    'Unlock page',
    'unlock',
    'Give scrolling back and remove the blur and empty backdrops',
  );
  const undoBtn = button('Undo', 'undo', 'Bring the last element back (Ctrl+Z)');
  const { button: closeBtn, keys: showKeys } = closeButton(doc, 'Snooze');
  const status = el(doc, 'span', { className: 'mu', attrs: { role: 'status', 'data-k': 'status' } });
  const bar = el(doc, 'div', { className: 'nw' }, [
    el(doc, 'div', { className: 'pn bar', attrs: { role: 'toolbar', 'aria-label': 'NoAd Snooze' } }, [
      icon(doc, ['M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z']),
      el(doc, 'div', { className: 'tt', title: '↑ bigger, ↓ smaller, Enter hides, Ctrl+Z brings back' }, [
        el(doc, 'b', { text: 'Snooze' }),
        status,
      ]),
      el(doc, 'span', { className: 'sg', attrs: { role: 'group', 'aria-label': 'How to hide' } }, [
        hideBtn,
        removeBtn,
      ]),
      unlockBtn,
      undoBtn,
      closeBtn,
    ]),
  ]);
  const tool = createPageTool(doc, 'noad-zapper', CSS, [bar], look);

  let mode: ZapMode = 'hide';
  const zapped: Zapped[] = [];
  const walker = new DepthWalker(doc);
  let pointer = { x: 0, y: 0 };
  let note = '';
  const render = () => {
    status.textContent =
      note ||
      (zapped.length === 0
        ? 'Click an element. It comes back on reload'
        : `${zapped.length} hidden until reload`);
    undoBtn.disabled = zapped.length === 0;
    hideBtn.setAttribute('aria-pressed', String(mode === 'hide'));
    removeBtn.setAttribute('aria-pressed', String(mode === 'remove'));
  };
  render();

  const draw = () => {
    const cur = walker.current;
    if (!cur || !cur.isConnected) {
      tool.highlight([], null, 'hover');
      return;
    }
    const label = `${describeElement(cur)}${coversWindow(win, cur) ? ' · full-page cover' : ''}`;
    tool.highlight([cur], label, 'hover');
    // Keep the bar off the element when it sits bottom right.
    const r = cur.getBoundingClientRect();
    const w = bar.offsetWidth;
    bar.classList.toggle(
      'left',
      r.right > win.innerWidth - w - 20 && r.bottom > win.innerHeight - 70 && r.left > w + 20,
    );
  };

  const restore = (z: Zapped) => {
    if (z.mode === 'remove') {
      guard.delete(z.selector);
      if (z.holder?.isConnected) z.holder.replaceWith(z.el);
    } else if (z.value === '') z.el.style.removeProperty('display');
    else z.el.style.setProperty('display', z.value, z.priority);
  };

  const zap = (target: Element) => {
    const selector = exactSelector(doc, target);
    if (selector === null || !(target instanceof HTMLElement)) {
      note = 'NoAd could not hide it';
      render();
      return;
    }
    // A second custom element would run the page's code for it, so a comment keeps
    // its place; one found by its place only is hidden instead.
    const cover = coversWindow(win, target);
    const custom = target.localName.includes('-');
    const entry: Zapped = {
      el: target,
      selector,
      mode: custom && byPlace(selector) ? 'hide' : mode,
      value: target.style.getPropertyValue('display'),
      priority: target.style.getPropertyPriority('display'),
      holder: null,
    };
    zapped.push(entry);
    // Gone at once; once NoAd keeps the selector (a stylesheet for this site in
    // this tab), a hidden element's inline style goes, so "Show" in the popup works.
    if (entry.mode === 'remove') {
      // An empty, hidden one of the same kind keeps the place: selectors by place count
      // elements, and the next one must not move up and be taken too.
      if (custom) entry.holder = doc.createComment('');
      else {
        const stand = doc.createElement(target.localName);
        stand.style.setProperty('display', 'none', 'important');
        entry.holder = stand;
      }
      target.replaceWith(entry.holder);
      if (!byPlace(selector)) guard.add(selector);
    } else target.style.setProperty('display', 'none', 'important');
    walker.at(null);
    note = '';
    draw();
    render();
    // A cover's script often locks the page again; an ordinary element has nothing to do with it.
    unlockScroll(doc, cover);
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
        note = 'NoAd could not hide it';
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
    close: () => stop(),
    keys: showKeys,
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
    note = r.unlocked || r.unblurred > 0 || r.backdrops > 0 ? 'Page unlocked' : 'No lock found';
    render();
  });
  tool.act(closeBtn, () => stop());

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
export type { ToolLook } from './tool-look.ts';
