/**
 * Per-site annoyance hiding, page side (top frame, only for the kinds the
 * user turned on for the site):
 *  - sticky: full-width bars fixed or sticky at the top or bottom stop
 *    following the scroll (they stay in the page);
 *  - floatingVideo: small fixed video players (a video or a known video
 *    player frame) are hidden;
 *  - newsletter: fixed dialogs with an e-mail field and sign-up words are
 *    hidden, and scrolling is unlocked.
 * Checked after load and when the page changes (at most once a second,
 * 40 times per page), with a scan limit, so a busy page cannot make it
 * expensive.
 */
import type { AnnoyanceKind } from '@noad/shared-types';
import type { CostMeter } from './overlays.ts';
import { unlockScroll } from './unlock.ts';

const DONE = 'data-noad-annoyance';
const MAX_SCANNED = 3000;
const MAX_RUNS = 40;
const VIDEO_FRAME =
  /youtube\.com|youtube-nocookie\.com|vimeo\.com|jwplayer|jwpcdn|dailymotion|brightcove|connatix|primis|aniview|vidazoo|ex\.co|anyclip|teads/i;
const SIGNUP = /newsletter|subscribe|sign ?up|join (?:our|us)|% off|discount|inbox|e-?mail list/i;

export interface AnnoyanceHit {
  el: HTMLElement;
  kind: AnnoyanceKind;
}

/** Elements the turned-on kinds cover; does not change the page. */
export function findAnnoyances(doc: Document, kinds: readonly AnnoyanceKind[]): AnnoyanceHit[] {
  const win = doc.defaultView;
  const body = doc.body as HTMLElement | null;
  if (!win || !body) return [];
  const vw = win.innerWidth;
  const vh = win.innerHeight;
  const hits: AnnoyanceHit[] = [];
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT);
  let scanned = 0;
  for (let n = walker.nextNode(); n !== null && scanned < MAX_SCANNED; n = walker.nextNode()) {
    scanned++;
    const el = n as HTMLElement;
    if (el.hasAttribute(DONE) || el.tagName.startsWith('NOAD-')) continue;
    const cs = win.getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const area = r.width * r.height;
    if (kinds.includes('newsletter') && cs.position === 'fixed' && area >= vw * vh * 0.05) {
      const email = el.querySelector(
        'input[type="email"], input[name*="email" i], input[autocomplete="email"]',
      );
      if (email && SIGNUP.test((el.innerText ?? '').slice(0, 2000))) {
        hits.push({ el, kind: 'newsletter' });
        continue;
      }
    }
    if (kinds.includes('floatingVideo') && area <= vw * vh * 0.5) {
      const video =
        el.querySelector('video') ??
        [...el.querySelectorAll('iframe')].find((f) => VIDEO_FRAME.test(f.src)) ??
        (el.tagName === 'VIDEO' ? el : null);
      if (video) {
        hits.push({ el, kind: 'floatingVideo' });
        continue;
      }
    }
    if (
      kinds.includes('sticky') &&
      r.width >= vw * 0.6 &&
      r.height <= vh * 0.35 &&
      (r.top <= 4 || r.bottom >= vh - 4)
    ) {
      hits.push({ el, kind: 'sticky' });
    }
  }
  return hits;
}

/** Applies one hit: sticky bars stop following, the rest are hidden. */
export function applyAnnoyance(doc: Document, hit: AnnoyanceHit): void {
  hit.el.setAttribute(DONE, hit.kind);
  if (hit.kind === 'sticky') {
    hit.el.style.setProperty('position', 'static', 'important');
  } else {
    hit.el.style.setProperty('display', 'none', 'important');
    if (hit.kind === 'newsletter') unlockScroll(doc);
  }
}

/** Watches the page for the turned-on kinds. Returns a stop function. */
export function watchAnnoyances(
  doc: Document,
  kinds: readonly AnnoyanceKind[],
  meter: CostMeter | null,
): () => void {
  const heuristic = kinds.filter((k) => k !== 'chat');
  if (heuristic.length === 0 || !doc.body) return () => undefined;
  let runs = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer = null;
    if (++runs > MAX_RUNS) return stop();
    const t = performance.now();
    for (const hit of findAnnoyances(doc, heuristic)) applyAnnoyance(doc, hit);
    if (meter) meter.ms += performance.now() - t;
  };
  const schedule = (delay: number) => {
    if (timer === null) timer = setTimeout(run, delay);
  };
  const observer = new MutationObserver(() => schedule(1000));
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  schedule(0);
  // Sign-up pop-ups often open after a delay, with no DOM change the observer would see first.
  const later = [setTimeout(() => schedule(0), 4000), setTimeout(() => schedule(0), 10_000)];
  function stop() {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    later.forEach(clearTimeout);
  }
  return stop;
}
