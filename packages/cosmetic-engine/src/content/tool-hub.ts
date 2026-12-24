/**
 * Event hub for NoAd's on-page tools (zapper, picker). The content script
 * installs it at document_start, before any page script runs, so its window
 * listeners come first in the capture phase: a page's own click blockers
 * (registered later) cannot stop the events from reaching a tool. With no
 * tool running, each listener only checks for a handler and returns.
 */
export const TOOL_EVENTS = [
  'mousemove',
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'auxclick',
  'contextmenu',
  'touchstart',
  'keydown',
  'input',
] as const;

type Handler = (e: Event) => void;
interface Hub {
  /** The running tool's handler (zapper or picker), or null. */
  set(handler: Handler | null): void;
  /** Another handler that runs first (the pop-up notice); returns its remover. */
  listen(handler: Handler): () => void;
}
const g = globalThis as { __noadToolHub?: Hub };

/** Installs the hub (top frame, once). */
export function installToolHub(win: Window): void {
  if (g.__noadToolHub) return;
  let handler: Handler | null = null;
  const others = new Set<Handler>();
  for (const t of TOOL_EVENTS) {
    win.addEventListener(
      t,
      (e) => {
        for (const o of others) o(e);
        handler?.(e);
      },
      { capture: true, passive: false },
    );
  }
  g.__noadToolHub = {
    set(h) {
      handler = h;
    },
    listen(h) {
      others.add(h);
      return () => others.delete(h);
    },
  };
}

/** The hub, if the content script installed it in this world. */
export function toolHub(): Hub | undefined {
  return g.__noadToolHub;
}
