/**
 * The last trusted click in this frame, for the pop-up guard: when a page
 * opens a new tab, the background asks the frame that opened it where the
 * user last clicked. Nothing is sent unless the background asks, and then
 * only the link address (or form address) and how long ago it was.
 */
export interface LastClick {
  href: string | null;
  at: number;
}

export function watchClicks(win: Window): () => { href: string | null; age: number } | null {
  let last: LastClick | null = null;
  const record = (e: Event) => {
    if (!e.isTrusted) return;
    let href: string | null = null;
    if (e.type === 'submit') {
      const f = e.target;
      if (f instanceof HTMLFormElement) href = f.action;
    } else {
      for (const n of e.composedPath()) {
        if ((n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement) && n.href !== '') {
          href = n.href;
          break;
        }
      }
    }
    last = { href, at: performance.now() };
  };
  for (const t of ['click', 'auxclick', 'submit']) {
    win.addEventListener(t, record, { capture: true, passive: true });
  }
  return () => (last === null ? null : { href: last.href, age: performance.now() - last.at });
}
