/**
 * Endless motion (the comet, the power button) plays for a moment and then
 * rests: a picture that never stops costs processor time for as long as the
 * page is open. `data-rest` on the root element pauses it (theme.css,
 * power.css). It wakes when the page opens or shows again, when another
 * section opens, when a count goes up, when NoAd turns on or off, and when the
 * pointer or the focus is on an element with `data-wakes`.
 */
export const REST_AFTER_MS = 6000;

let timer: ReturnType<typeof setTimeout> | undefined;

/** Plays the endless motion, for {@link REST_AFTER_MS} from now. */
export function wakeMotion(): void {
  const root = document.documentElement;
  if (root.dataset['rest'] !== undefined) delete root.dataset['rest'];
  clearTimeout(timer);
  timer = setTimeout(() => {
    root.dataset['rest'] = '';
  }, REST_AFTER_MS);
}

/** Starts the rest timer and the listeners; once per page. */
export function watchMotion(): void {
  const over = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('[data-wakes]')) wakeMotion();
  };
  document.addEventListener('pointermove', over, { passive: true });
  document.addEventListener('focusin', over);
  window.addEventListener('hashchange', wakeMotion);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wakeMotion();
  });
  wakeMotion();
}
