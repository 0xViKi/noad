/**
 * "Unlock page" (zapper, popup button): gives a page its scrolling back
 * after an overlay was removed, takes away the blur such overlays put on the
 * page, and hides the empty dark backdrop they leave. Unlike the automatic ScrollGuard, this runs because the
 * user asked, so it does not wait for proof that the overlay is gone, and it
 * holds the page open until the page loads again.
 *
 * Self-contained (no imports, no outer constants): the background also runs
 * it with `scripting.executeScript({ func })`, which serialises the function.
 */
export interface UnlockResult {
  /** Scrolling was locked and is now open. */
  unlocked: boolean;
  /** Full-window backdrops hidden. */
  backdrops: number;
  /** Page parts that were blurred and now are not. */
  unblurred: number;
}

/**
 * `keep`: hold the page open until it loads again (Unlock page): scripts that
 * lock it again lose, and scripts that refuse the mouse wheel do not see it.
 * False: unlock once (after a Snooze click on an ordinary element).
 */
export function unlockScroll(doc: Document = document, keep = true): UnlockResult {
  const win = doc.defaultView;
  const html = doc.documentElement as HTMLElement | null;
  const body = doc.body as HTMLElement | null;
  if (!win || !html || !body) return { unlocked: false, backdrops: 0, unblurred: 0 };
  const locked = (v: string) => v === 'hidden' || v === 'clip';
  const set = (el: HTMLElement, name: string, value: string) =>
    el.style.setProperty(name, value, 'important');
  /** The page's own scrolling box (web apps), when the lock is on it and not on the page. */
  let box: HTMLElement | null = null;

  const open = (): boolean => {
    let done = false;
    for (const el of [html, body]) {
      const cs = win.getComputedStyle(el);
      if (locked(cs.overflowY) || locked(cs.overflow)) {
        set(el, 'overflow', 'auto');
        set(el, 'overflow-y', 'auto');
        done = true;
      }
      if (cs.pointerEvents === 'none') {
        set(el, 'pointer-events', 'auto');
        done = true;
      }
    }
    // The "fixed body" lock: body is pinned with top: -<scroll>px. Pin it back and restore the scroll.
    const bcs = win.getComputedStyle(body);
    if (bcs.position === 'fixed') {
      const top = parseFloat(bcs.top) || 0;
      set(body, 'position', 'static');
      set(body, 'top', 'auto');
      if (top < 0) win.scrollTo(0, -top);
      done = true;
    }
    if (box !== null && locked(win.getComputedStyle(box).overflowY)) {
      set(box, 'overflow-y', 'auto');
      done = true;
    }
    return done;
  };

  // Only when nothing large on the page scrolls: the box with the most hidden content.
  const findBox = (): HTMLElement | null => {
    const more = (el: Element) => el.scrollHeight - el.clientHeight;
    if (Math.max(more(html), more(body)) > 16) return null;
    let best: HTMLElement | null = null;
    for (const el of doc.elementsFromPoint(win.innerWidth / 2, win.innerHeight / 2)) {
      if (!(el instanceof HTMLElement) || el === html || el === body || more(el) <= 100) continue;
      if (el.clientWidth * el.clientHeight < win.innerWidth * win.innerHeight * 0.5) continue;
      if (!locked(win.getComputedStyle(el).overflowY)) return null; // it scrolls already
      if (best === null || more(el) > more(best)) best = el;
    }
    return best;
  };
  box = findBox();
  const unlocked = open();

  const held = globalThis as { __noadHeldOpen?: boolean };
  if (keep && held.__noadHeldOpen !== true) {
    held.__noadHeldOpen = true;
    // Again after each change, but never more often than every 16 ms: a page
    // script that answers each change must not make an endless loop.
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const again = () => {
      if (timer !== null) return;
      const wait = 16 - (performance.now() - last);
      const go = () => {
        timer = null;
        last = performance.now();
        open();
      };
      if (wait <= 0) go();
      else timer = setTimeout(go, wait);
    };
    const watch = new MutationObserver(again);
    for (const el of [html, body, box])
      if (el) watch.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    // Locks that change no attribute (a stylesheet added later).
    let checks = 0;
    const timed = setInterval(() => {
      again();
      if (++checks >= 30) clearInterval(timed);
    }, 1000);
    // The browser scrolls; the page's listeners do not get to refuse it. Maps,
    // drawings and editors use the wheel themselves, and Ctrl + wheel zooms.
    const pass = (e: Event) => {
      const t = e.target;
      if ((e as WheelEvent).ctrlKey) return;
      if (t instanceof Element && t.closest('canvas, textarea, [contenteditable], [role="application"]'))
        return;
      e.stopImmediatePropagation();
    };
    for (const t of ['wheel', 'mousewheel', 'touchmove'])
      win.addEventListener(t, pass, { capture: true, passive: true });
  }
  // Blur: covers often blur the page under them (filter: blur on the root, the body or
  // a large block). Only large parts: a small blurred image is a design choice.
  let unblurred = 0;
  const big = win.innerWidth * win.innerHeight * 0.3;
  const parts: Element[] = [html, body, ...[...body.children].slice(0, 60)];
  for (const top of [...body.children].slice(0, 60)) parts.push(...[...top.children].slice(0, 20));
  for (const el of parts) {
    if (el.tagName === 'NOAD-ZAPPER' || el.tagName === 'NOAD-PICKER') continue;
    const f = win.getComputedStyle(el).filter;
    if (!f.includes('blur(')) continue;
    const r = el.getBoundingClientRect();
    if (el !== html && el !== body && r.width * r.height < big) continue;
    (el as HTMLElement).style.setProperty('filter', 'none', 'important');
    unblurred++;
  }
  // Backdrops: fixed elements over (nearly) the whole window with almost no text and no controls.
  let backdrops = 0;
  const w = win.innerWidth;
  const h = win.innerHeight;
  const seen = new Set<Element>();
  for (const [x, y] of [
    [w / 2, h / 2],
    [8, 8],
    [w - 8, h - 8],
  ] as const) {
    for (const el of doc.elementsFromPoint(x, y).slice(0, 20)) {
      if (el === html || el === body || seen.has(el)) continue;
      seen.add(el);
      const cs = win.getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (el.tagName === 'NOAD-ZAPPER' || el.tagName === 'NOAD-PICKER') continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < w * h * 0.9) continue;
      const text = ((el as HTMLElement).innerText ?? '').trim();
      if (text.length > 40 || el.querySelector('input, button, a[href], select, textarea, video, iframe'))
        continue;
      (el as HTMLElement).style.setProperty('display', 'none', 'important');
      backdrops++;
    }
  }
  return { unlocked, backdrops, unblurred };
}
