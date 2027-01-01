/**
 * Content script (every frame, document_start, isolated world). Kept small:
 * no RPC library, no schemas. It only asks the background about its own frame.
 */
import { type CostMeter, type Send, marksPaywall, startCosmetics } from '@noad/cosmetic-engine/content';
import { detectsAntiAdblock } from './anti-adblock.ts';
import { hasConsentBanner, pageLanguage } from './page-signals.ts';
import { collectSecurityFacts } from './security.ts';
import { recordersIn } from '@noad/shared-types/recorders';
import { watchPasswordFields } from './password-warning.ts';
import { installToolHub } from '@noad/cosmetic-engine/tool-hub';
import { passwordNoticeData, showPasswordNotice } from '@noad/cosmetic-engine/password-notice';
import { pageNoticeData, showPageNotice } from '@noad/cosmetic-engine/page-notice';
import { noticeStyle, safeLook, showPopupNotice } from '@noad/cosmetic-engine/popup-notice';
import { answerClicks } from './last-click.ts';

const begin = performance.now();

interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
  onMessage?: {
    addListener(f: (message: unknown, sender: unknown, respond: (r: unknown) => void) => void): void;
  };
}
const g = globalThis as { browser?: { runtime?: RuntimeLike }; chrome?: { runtime?: RuntimeLike } };
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

const send: Send = async <T>(method: string, params?: unknown): Promise<T | null> => {
  try {
    const res = (await runtime?.sendMessage({ noad: 1, method, params })) as
      { ok: true; result: T } | { ok: false } | undefined;
    return res !== undefined && res.ok ? res.result : null;
  } catch {
    return null; // background restarting, or the extension was updated or removed
  }
};

/** Reported once, 2 s after the page loaded: this script's own cost (content-script budget). */
const REPORT_DELAY_MS = 2000;

const web = location.protocol === 'https:' || location.protocol === 'http:';

// Blank, srcdoc and data frames (ads, some video players): element hiding with
// the rules of the page around them, and the last click for the pop-up guard.
if (runtime !== undefined && !web && document instanceof HTMLDocument) {
  void startCosmetics(document, send);
  answerClicks(window, runtime);
}

if (runtime !== undefined && web && document instanceof HTMLDocument) {
  const meter: CostMeter = { ms: 0, passes: 0 };
  const top = window === window.top;
  // Zapper and picker: their event hub comes before any page listener.
  if (top) installToolHub(window);
  void startCosmetics(document, send, meter);
  // Pop-ups: the background asks where the user last clicked (pop-up guard),
  // tells the top frame to stop a navigation to an ad (tab-under) and when it
  // closed a pop-up (the notice).
  answerClicks(window, runtime);
  const showPassword = (message: unknown) => {
    const data = passwordNoticeData(message);
    if (!data) return;
    showPasswordNotice(document, data, async (token, action) => {
      const r = await send<{ done: boolean }>('password.notice', { token, action });
      return r?.done === true;
    });
  };
  runtime.onMessage?.addListener((message, _sender, respond) => {
    const m = message as {
      noad?: unknown;
      token?: unknown;
      count?: unknown;
      url?: unknown;
      why?: unknown;
      style?: unknown;
      look?: unknown;
    } | null;
    if (m?.noad === 'stop-navigation' && top) {
      window.stop();
    } else if (m?.noad === 'page-notice' && top) {
      // Private windows: this is the page before a blocked one. The answer says that the notice shows.
      const data = pageNoticeData(m);
      if (!data || document.documentElement === null) return;
      showPageNotice(document, data, async (token, action) => {
        const r = await send<{ done: boolean }>('messages.notice', { token, action });
        return r?.done === true;
      });
      respond(true);
    } else if (m?.noad === 'password-notice' && top) {
      showPassword(m);
    } else if (
      m?.noad === 'popup-notice' &&
      top &&
      typeof m.token === 'string' &&
      typeof m.count === 'number' &&
      typeof m.url === 'string' &&
      typeof m.why === 'string'
    ) {
      const data = {
        token: m.token,
        count: m.count,
        url: m.url,
        why: m.why,
        style: noticeStyle(m.style),
        look: safeLook(m.look),
      };
      showPopupNotice(document, data, async (token, action) => {
        const r = await send<{ done: boolean }>('popups.notice', { token, action });
        return r?.done === true;
      });
    }
  });
  // Password-field warning (S6): checks only when a password field gets focus.
  watchPasswordFields(document, send, showPassword);
  meter.ms += performance.now() - begin;

  const report = () =>
    setTimeout(() => {
      void (async () => {
        const t = performance.now();
        const paywall = top && marksPaywall(document);
        // Top frame: a message that asks to turn off the ad blocker ("may be broken" hint).
        const antiAdblock = top && detectsAntiAdblock(document);
        // Top frame: facts for opt-in list recommendations (counted only when that setting is on).
        const consent = top && hasConsentBanner(document);
        const lang = top ? pageLanguage(document) : undefined;
        meter.ms += performance.now() - t;
        // Top frame: facts for the site security report (popup, Dashboard → Security).
        let security = null;
        if (top) {
          const c = collectSecurityFacts(document, window);
          meter.ms += c.ms;
          security = await c.facts.catch(() => null);
        }
        void send('page.report', {
          costMs: meter.ms,
          passes: meter.passes,
          ...(paywall ? { paywall } : {}),
          ...(antiAdblock ? { antiAdblock } : {}),
          ...(top ? { consent } : {}),
          ...(lang === undefined ? {} : { lang }),
          ...(security ? { security } : {}),
        });
      })();
    }, REPORT_DELAY_MS);
  // Top frame: session-recording services the page loads (P8). Checked twice:
  // recorders often load a few seconds after the page.
  const sentRecorders = new Set<string>();
  const checkRecorders = () => {
    const urls = [
      ...performance.getEntriesByType('resource').map((e) => e.name),
      ...Array.from(document.scripts, (s) => s.src).filter((s) => s !== ''),
    ];
    const fresh = recordersIn(location.hostname, urls).filter((id) => !sentRecorders.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) sentRecorders.add(id);
    void send('page.recorders', { ids: fresh });
  };
  const watchRecorders = () => {
    if (!top) return;
    setTimeout(checkRecorders, REPORT_DELAY_MS);
    setTimeout(checkRecorders, 15_000);
  };
  const onLoad = () => {
    report();
    watchRecorders();
  };
  if (document.readyState === 'complete') onLoad();
  else window.addEventListener('load', onLoad, { once: true });
}
