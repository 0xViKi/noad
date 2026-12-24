/**
 * Reader view page script. The background injects it into the top frame
 * (isolated world) on demand and then calls `__noadReader.run()` with the
 * preferences for the site. Extraction reads the live page; the page is only
 * changed by the overlay, and closing it undoes that.
 */
import {
  cssHidden,
  extractArticle,
  openOverlay,
  probablyReaderable,
  ReaderFonts,
  type ReaderOverlay,
  showNotice,
} from '@noad/reader-mode';
import type { ReaderFontFile, ReaderPageConfig, ReaderPrefs, ReaderTabState } from '@noad/shared-types';

interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
}
const g = globalThis as {
  browser?: { runtime?: RuntimeLike };
  chrome?: { runtime?: RuntimeLike };
  __noadReader?: {
    run(cfg: ReaderPageConfig): ReaderTabState;
    state(): ReaderTabState;
    /** Font scripts already in this world (the background injects the others with reader.js). */
    fonts(): ReaderFontFile[];
  };
};
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

/** Preference changes are saved after the user stops clicking for this long. */
const SAVE_DELAY_MS = 400;

let overlay: ReaderOverlay | null = null;
let fonts: ReaderFonts | null = null;

/** Asks the background to inject the font scripts this world does not have yet. */
async function requestFonts(names: ReaderFontFile[]): Promise<void> {
  await runtime?.sendMessage({ noad: 1, method: 'reader.fonts', params: { names } });
}
let dismissNotice: (() => void) | null = null;
let last: ReaderTabState = {
  active: false,
  title: null,
  words: 0,
  ms: 0,
  source: null,
  error: null,
  prefs: null,
};
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function save(prefs: ReaderPrefs, siteOnly: boolean): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void runtime
      ?.sendMessage({ noad: 1, method: 'reader.savePrefs', params: { prefs, siteOnly } })
      .catch(() => undefined);
  }, SAVE_DELAY_MS);
}

function close(): ReaderTabState {
  overlay?.close();
  return last;
}

function open(cfg: ReaderPageConfig): ReaderTabState {
  dismissNotice?.();
  dismissNotice = null;
  const t0 = performance.now();
  const isHidden = cssHidden(window);
  if (cfg.action === 'auto' && !probablyReaderable(document, isHidden)) {
    last = { ...last, active: false, error: null };
    return last;
  }
  const result = extractArticle(document, { url: location.href, isHidden, selector: cfg.selector });
  if (!result.ok) {
    if (cfg.action !== 'auto') dismissNotice = showNotice(document, result.message);
    last = {
      active: false,
      title: null,
      words: 0,
      ms: performance.now() - t0,
      source: null,
      error: result.message,
      prefs: null,
    };
    return last;
  }
  const { article } = result;
  const faces = new ReaderFonts(document, requestFonts);
  fonts = faces;
  overlay = openOverlay(document, article, {
    prefs: cfg.prefs,
    siteOnly: cfg.siteOnly,
    host: cfg.host,
    accent: cfg.accent,
    onPrefs: (prefs, siteOnly) => {
      last = { ...last, prefs };
      save(prefs, siteOnly);
    },
    onFonts: (names) => void faces.ensure(names),
    onClose: () => {
      faces.dispose();
      if (fonts === faces) fonts = null;
      overlay = null;
      last = { ...last, active: false };
    },
  });
  last = {
    active: true,
    title: article.title,
    words: article.words,
    ms: performance.now() - t0,
    source: article.source,
    error: null,
    prefs: cfg.prefs,
  };
  return last;
}

// Injected again after an extension update: the old copy's overlay stays with the old copy.
if (!g.__noadReader && document instanceof HTMLDocument) {
  g.__noadReader = {
    run(cfg) {
      if (cfg.action === 'close') return close();
      if (overlay) return cfg.action === 'toggle' ? close() : last;
      return open(cfg);
    },
    state: () => ({ ...last, active: overlay !== null }),
    fonts: () => ReaderFonts.present(),
  };
}
