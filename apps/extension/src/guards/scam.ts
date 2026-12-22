/**
 * Scam-page guard (page world, document start). Stops the tricks that keep
 * you on a scam page; normal sites do not use them:
 *
 * - Back-button traps: a page that adds a history entry right after you press
 *   Back, or adds many entries without a click, cannot add more.
 * - Dialog loops: after 3 `alert`/`confirm`/`prompt` dialogs within 10 s with
 *   no click or key press in between, more are not shown (`confirm` reads as
 *   Cancel, `prompt` as no answer).
 * - Forced full screen: a page cannot go back into full screen within 3 s of
 *   you leaving it, and cannot lock the keyboard (`navigator.keyboard.lock`,
 *   which stops Esc from leaving full screen).
 * - Window loops: more than 3 new windows within 10 s are not opened.
 */
import { replaceMethod } from './native.ts';

(() => {
  const now = () => performance.now();
  const active = (): boolean =>
    (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false;
  const note = (what: string) => console.info(`NoAd scam-page guard: ${what}`);

  /** Times of recent events, at most `max` kept within `windowMs`. */
  const limiter = (max: number, windowMs: number) => {
    let times: number[] = [];
    return {
      allow(): boolean {
        const t = now();
        times = times.filter((x) => t - x < windowMs);
        if (times.length >= max) return false;
        times.push(t);
        return true;
      },
      reset() {
        times = [];
      },
    };
  };

  // Back-button traps.
  let lastPop = -Infinity;
  addEventListener('popstate', () => (lastPop = now()), true);
  const pushes = limiter(5, 2000);
  replaceMethod(
    window.History?.prototype,
    'pushState',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        if (!active()) {
          if (now() - lastPop < 500) return note('history entry after Back ignored');
          if (!pushes.allow()) return note('history entries without a click ignored');
        }
        return original.apply(this, args);
      },
  );

  // Dialog loops: a click or key press starts the count again.
  const dialogs = limiter(3, 10_000);
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => dialogs.reset(), true);
  const answers: Record<string, unknown> = { alert: undefined, confirm: false, prompt: null };
  for (const name of ['alert', 'confirm', 'prompt']) {
    replaceMethod(
      window as unknown as object,
      name,
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          if (!dialogs.allow()) {
            note(`${name} dialog not shown (loop)`);
            return answers[name];
          }
          return original.apply(this, args);
        },
    );
  }

  // Forced full screen.
  let leftFullscreen = -Infinity;
  addEventListener(
    'fullscreenchange',
    () => {
      if (!document.fullscreenElement) leftFullscreen = now();
    },
    true,
  );
  replaceMethod(
    window.Element?.prototype,
    'requestFullscreen',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        if (now() - leftFullscreen < 3000) {
          note('full screen right after leaving it refused');
          return Promise.reject(new DOMException('Refused by NoAd scam-page guard', 'NotAllowedError'));
        }
        return original.apply(this, args);
      },
  );
  const keyboard = (navigator as { keyboard?: object }).keyboard;
  replaceMethod(
    keyboard && Object.getPrototypeOf(keyboard),
    'lock',
    () =>
      function () {
        note('keyboard lock refused');
        return Promise.reject(new DOMException('Refused by NoAd scam-page guard', 'NotAllowedError'));
      },
  );

  // Window loops.
  const opens = limiter(3, 10_000);
  replaceMethod(
    window as unknown as object,
    'open',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        if (!opens.allow()) {
          note('window not opened (loop)');
          return null;
        }
        return original.apply(this, args);
      },
  );
})();
