/**
 * "Unlock page" (zapper, popup button): gives a page its scrolling back
 * after an overlay was removed, takes away the blur such overlays put on the
 * page, and hides the empty dark backdrop they leave. Unlike the automatic ScrollGuard, this runs because the
 * user asked, so it does not wait for proof that the overlay is gone.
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

export function unlockScroll(doc: Document = document): UnlockResult {
  const win = doc.defaultView;
  const html = doc.documentElement as HTMLElement | null;
  const body = doc.body as HTMLElement | null;
  if (!win || !html || !body) return { unlocked: false, backdrops: 0, unblurred: 0 };
  let unlocked = false;
  const locked = (v: string) => v === 'hidden' || v === 'clip';
  for (const el of [html, body]) {
    const cs = win.getComputedStyle(el);
    if (locked(cs.overflowY) || locked(cs.overflow)) {
      el.style.setProperty('overflow', 'auto', 'important');
      el.style.setProperty('overflow-y', 'auto', 'important');
      unlocked = true;
    }
    if (cs.pointerEvents === 'none') {
      el.style.setProperty('pointer-events', 'auto', 'important');
      unlocked = true;
    }
  }
  // The "fixed body" lock: body is pinned with top: -<scroll>px. Pin it back and restore the scroll.
  const bcs = win.getComputedStyle(body);
  if (bcs.position === 'fixed') {
    const top = parseFloat(bcs.top) || 0;
    body.style.setProperty('position', 'static', 'important');
    body.style.setProperty('top', 'auto', 'important');
    if (top < 0) win.scrollTo(0, -top);
    unlocked = true;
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
