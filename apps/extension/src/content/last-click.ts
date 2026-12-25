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
    // The context menu ("Open image in new tab") opens what the user chose there.
    if (e.type === 'contextmenu' || (e instanceof MouseEvent && e.button === 2)) {
      last = null;
      return;
    }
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
  // Ads also open on the press, before the click is complete.
  const listen = () => {
    for (const t of ['pointerdown', 'mousedown', 'click', 'auxclick', 'submit', 'contextmenu']) {
      win.addEventListener(t, record, { capture: true, passive: true });
    }
  };
  listen();
  // `document.open()` removes every listener (blank frames that a script
  // writes); adding the same listener twice does nothing.
  new MutationObserver(listen).observe(win.document, { childList: true });
  return () => (last === null ? null : { href: last.href, age: performance.now() - last.at });
}

interface MessagesLike {
  onMessage?: {
    addListener(f: (message: unknown, sender: unknown, respond: (r: unknown) => void) => void): void;
  };
}

/** Watches the clicks of this frame and answers the background's `last-click`. */
export function answerClicks(win: Window, runtime: MessagesLike): void {
  const lastClick = watchClicks(win);
  runtime.onMessage?.addListener((message, _sender, respond) => {
    if ((message as { noad?: unknown } | null)?.noad === 'last-click') respond(lastClick());
  });
}
