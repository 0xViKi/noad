/**
 * Reader view overlay (ADR-0006). The article is shown in a closed shadow
 * root on an element appended to `<html>`, raised to the top layer as a
 * manual popover. The page itself changes in two ways only, both undone on
 * close: the host element is added and `<body>` is made inert. Nothing is
 * reloaded and no page node is moved.
 */
import {
  READER_FOCUS,
  READER_FONT_SIZE,
  READER_FONTS,
  READER_IMAGES,
  READER_LINE_HEIGHT,
  READER_SPEECH_RATE,
  READER_THEMES,
  READER_WIDTHS,
  type ReaderFontFile,
  readerFontFiles,
  type ReaderPrefs,
} from '@noad/shared-types';
import type { ReaderArticle } from './extract.ts';
import { READER_CSS, NOTICE_CSS } from './styles.ts';

export interface OverlayOptions {
  prefs: ReaderPrefs;
  /** The preferences are this site's own (the "This site only" box is ticked). */
  siteOnly: boolean;
  /** The page's hostname, shown next to "This site only". */
  host: string;
  /** Called after the overlay is gone (Esc, the close button or `close()`). */
  onClose?: () => void;
  /** Called on every preference change from the toolbar or keys. */
  onPrefs?: (prefs: ReaderPrefs, siteOnly: boolean) => void;
  /** Called when the bundled fonts the view needs change (see fonts.ts). */
  onFonts?: (names: ReaderFontFile[]) => void;
  /** Tests only: an open shadow root. */
  shadowMode?: 'open' | 'closed';
}

export interface ReaderOverlay {
  readonly host: HTMLElement;
  /** Only for `shadowMode: 'open'` (tests). */
  readonly shadow: ShadowRoot | null;
  prefs(): ReaderPrefs;
  setPrefs(prefs: ReaderPrefs): void;
  close(): void;
}

const HOST_TAG = 'noad-reader';
const LABELS: Record<string, string> = {
  auto: 'Auto',
  light: 'Light',
  dark: 'Dark',
  paper: 'Paper',
  sepia: 'Sepia',
  oled: 'OLED black',
  contrast: 'High contrast',
  cyberpunk: 'Cyberpunk',
  off: 'Off',
  dim: 'Dim others',
  ruler: 'Dim + ruler',
  serif: 'Serif',
  sans: 'Sans',
  mono: 'Mono',
  system: 'System',
  narrow: 'Narrow',
  medium: 'Medium',
  wide: 'Wide',
  full: 'Full',
  small: 'Small',
  none: 'Text only',
};

/** Host element styles: page CSS cannot beat inline `!important`. */
function pin(el: HTMLElement, extra: Record<string, string>): void {
  el.style.setProperty('all', 'initial', 'important');
  const base: Record<string, string> = {
    display: 'block',
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    'max-width': 'none',
    'max-height': 'none',
    margin: '0',
    padding: '0',
    border: '0',
    background: 'transparent',
    overflow: 'visible',
    'z-index': '2147483647',
    ...extra,
  };
  for (const [k, v] of Object.entries(base)) el.style.setProperty(k, v, 'important');
}

/** Shadow-root styles: a constructed sheet (not subject to page CSP), else a `<style>` element. */
function addStyles(doc: Document, shadow: ShadowRoot, css: string): void {
  try {
    const win = doc.defaultView;
    if (win && 'adoptedStyleSheets' in shadow) {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(css);
      shadow.adoptedStyleSheets = [sheet];
      return;
    }
  } catch {
    // Firefox content scripts (Xray wrappers) and old engines: fall through.
  }
  const style = doc.createElement('style');
  style.textContent = css;
  shadow.append(style);
}

/** Top layer when the browser supports popovers; a fixed element at the highest z-index otherwise. */
function raise(host: HTMLElement): void {
  try {
    host.setAttribute('popover', 'manual');
    host.showPopover();
  } catch {
    host.removeAttribute('popover');
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: { class?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (props.class) e.className = props.class;
  if (props.text !== undefined) e.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function formatDate(iso: string | null, lang: string | null): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(lang ?? undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  contents: 'M4 6h16M4 12h11M4 18h14',
  speak: 'M4 9.5v5h3.5L12 18V6L7.5 9.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  stop: 'M6.5 6.5h11v11h-11z',
} as const;

function icon(doc: Document, name: keyof typeof ICONS): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Blocks that focus mode dims and keeps bright. */
const FOCUS_BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, dt, dd, table';
/** Blocks read aloud (the innermost ones, so nothing is read twice). */
const SPEAK_BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, dt, dd, figcaption';
/** Contents lists headings when there are at least this many. */
export const MIN_TOC_HEADINGS = 3;
/** The reading line, as a share of the article area's height from its top. */
const READING_LINE = 0.35;

interface SpeechLike {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
  pause(): void;
  resume(): void;
  getVoices(): SpeechSynthesisVoice[];
  addEventListener?(type: 'voiceschanged', fn: () => void): void;
  removeEventListener?(type: 'voiceschanged', fn: () => void): void;
}
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Opens the overlay. The caller keeps the handle; only one should be open per page. */
export function openOverlay(doc: Document, article: ReaderArticle, opts: OverlayOptions): ReaderOverlay {
  let prefs = { ...opts.prefs };
  let siteOnly = opts.siteOnly;
  const body = doc.body as HTMLElement | null;
  const hadInert = body?.hasAttribute('inert') ?? false;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const win = doc.defaultView;
  const scroll = win ? { x: win.scrollX, y: win.scrollY } : null;
  const reduceMotion = win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const host = doc.createElement(HOST_TAG);
  pin(host, {});
  const shadow = host.attachShadow({ mode: opts.shadowMode ?? 'closed' });
  addStyles(doc, shadow, READER_CSS);

  // Article first: the toolbar depends on what it holds (headings for Contents).
  const meta: string[] = [];
  if (article.byline) meta.push(article.byline);
  const date = formatDate(article.published, article.lang);
  if (date) meta.push(date);
  meta.push(`${article.minutes} min read`);
  const titleEl = el(doc, 'h1', { class: 'title', text: article.title });
  const header = el(doc, 'header', {}, titleEl, el(doc, 'p', { class: 'meta', text: meta.join(' · ') }));
  const content = el(doc, 'div', { class: 'content' });
  content.append(article.content);
  const hasCode = content.querySelector('pre, code') !== null;
  const source = el(doc, 'a', {
    text: 'Original page',
    attrs: { href: article.url, rel: 'noopener noreferrer' },
  });
  source.addEventListener('click', (e) => {
    e.preventDefault();
    close();
  });
  const footer = el(
    doc,
    'footer',
    {},
    source,
    doc.createTextNode(` · ${article.words.toLocaleString()} words`),
  );
  const articleEl = el(
    doc,
    'article',
    { attrs: { lang: article.lang ?? '', dir: article.dir ?? 'auto' } },
    header,
    content,
    footer,
  );
  const mainEl = el(doc, 'main', {}, articleEl);
  const scroller = el(doc, 'div', { class: 'scroller', attrs: { tabindex: '-1' } }, mainEl);
  const ruler = el(doc, 'div', { class: 'ruler', attrs: { 'aria-hidden': 'true', hidden: '' } });
  const stage = el(doc, 'div', { class: 'stage' }, scroller, ruler);

  // Toolbar: close, contents, site and time left, read aloud, settings.
  const progress = el(doc, 'div', { class: 'progress', attrs: { 'aria-hidden': 'true' } });
  const closeBtn = el(doc, 'button', {
    class: 'icon close',
    text: '×',
    attrs: { type: 'button', title: 'Close Reader view (Esc)', 'aria-label': 'Close Reader view' },
  });
  const settingsBtn = el(doc, 'button', {
    class: 'icon aa',
    text: 'Aa',
    attrs: {
      type: 'button',
      title: 'Reading settings',
      'aria-label': 'Reading settings',
      'aria-expanded': 'false',
      'aria-controls': 'noad-settings',
    },
  });
  const leftLabel = el(doc, 'span', { class: 'left' });
  const siteLabel = el(
    doc,
    'span',
    { class: 'site' },
    doc.createTextNode(`${article.siteName ?? new URL(article.url).hostname} · `),
    leftLabel,
  );

  const headings = [...content.querySelectorAll<HTMLElement>('h1, h2, h3, h4')].filter(
    (h) => (h.textContent ?? '').trim() !== '',
  );
  const toc = el(doc, 'nav', {
    class: 'toc',
    attrs: { id: 'noad-toc', 'aria-label': 'Contents', hidden: '' },
  });
  const tocButtons: HTMLButtonElement[] = [];
  let tocBtn: HTMLButtonElement | null = null;
  if (headings.length >= MIN_TOC_HEADINGS) {
    const top = Math.min(...headings.map((h) => Number(h.tagName[1])));
    const list = el(doc, 'ol');
    for (const h of headings) {
      const level = Math.min(4, 2 + Number(h.tagName[1]) - top);
      const b = el(doc, 'button', {
        text: (h.textContent ?? '').trim().slice(0, 140),
        attrs: { type: 'button' },
      });
      b.addEventListener('click', () => {
        scrollToEl(h, 0.08);
        setToc(false);
        scroller.focus({ preventScroll: true });
      });
      tocButtons.push(b);
      list.append(el(doc, 'li', { attrs: { 'data-level': String(level) } }, b));
    }
    toc.append(list);
    tocBtn = el(doc, 'button', {
      class: 'icon contents',
      attrs: {
        type: 'button',
        title: 'Contents',
        'aria-label': 'Contents',
        'aria-expanded': 'false',
        'aria-controls': 'noad-toc',
      },
    });
    tocBtn.append(icon(doc, 'contents'));
  }

  const speakBtn = el(doc, 'button', {
    class: 'icon speak',
    attrs: { type: 'button', title: 'Read aloud', 'aria-label': 'Read aloud', 'aria-pressed': 'false' },
  });
  speakBtn.append(icon(doc, 'speak'));

  const toolbar = el(doc, 'div', {
    class: 'toolbar',
    attrs: { role: 'toolbar', 'aria-label': 'Reader view' },
  });
  toolbar.append(closeBtn, ...(tocBtn ? [tocBtn] : []), siteLabel, speakBtn, settingsBtn);

  // Read aloud bar.
  const playBtn = el(doc, 'button', {
    class: 'icon play',
    attrs: { type: 'button', title: 'Pause', 'aria-label': 'Pause' },
  });
  const stopBtn = el(doc, 'button', {
    class: 'icon stop',
    attrs: { type: 'button', title: 'Stop reading', 'aria-label': 'Stop reading' },
  });
  stopBtn.append(icon(doc, 'stop'));
  const rateValue = el(doc, 'output', { class: 'rate' });
  const rateDown = el(doc, 'button', {
    class: 'step',
    text: '−',
    attrs: { type: 'button', 'aria-label': 'Reading speed: slower' },
  });
  const rateUp = el(doc, 'button', {
    class: 'step',
    text: '+',
    attrs: { type: 'button', 'aria-label': 'Reading speed: faster' },
  });
  const voiceSelect = el(doc, 'select', { class: 'voice', attrs: { 'aria-label': 'Voice' } });
  const speechNote = el(doc, 'span', { class: 'note' });
  const speechBar = el(
    doc,
    'div',
    { class: 'speech', attrs: { role: 'group', 'aria-label': 'Read aloud', hidden: '' } },
    playBtn,
    stopBtn,
    rateDown,
    rateValue,
    rateUp,
    voiceSelect,
    speechNote,
  );

  // Settings panel.
  const panel = el(doc, 'div', {
    class: 'panel',
    attrs: { id: 'noad-settings', role: 'group', 'aria-label': 'Reading settings', hidden: '' },
  });
  const choiceGroups = new Map<keyof ReaderPrefs, HTMLButtonElement[]>();
  const choiceRow = <K extends 'theme' | 'fontFamily' | 'width' | 'images' | 'focus'>(
    key: K,
    label: string,
    values: readonly NonNullable<ReaderPrefs[K]>[],
  ) => {
    const buttons = values.map((v) => {
      const b = el(doc, 'button', {
        class: `choice ${key}-${v}`,
        text: LABELS[v] ?? v,
        attrs: { type: 'button', 'data-value': v },
      });
      b.addEventListener('click', () => change({ [key]: v }));
      return b;
    });
    choiceGroups.set(key, buttons);
    panel.append(
      el(
        doc,
        'div',
        { class: 'row', attrs: { role: 'group', 'aria-label': label } },
        el(doc, 'span', { class: 'label', text: label }),
        el(doc, 'div', { class: 'choices' }, ...buttons),
      ),
    );
  };
  const stepper = (label: string, down: () => void, up: () => void) => {
    const value = el(doc, 'output', { class: 'value' });
    const minus = el(doc, 'button', {
      class: 'step',
      text: '−',
      attrs: { type: 'button', 'aria-label': `${label}: smaller` },
    });
    const plus = el(doc, 'button', {
      class: 'step',
      text: '+',
      attrs: { type: 'button', 'aria-label': `${label}: larger` },
    });
    minus.addEventListener('click', down);
    plus.addEventListener('click', up);
    panel.append(
      el(
        doc,
        'div',
        { class: 'row' },
        el(doc, 'span', { class: 'label', text: label }),
        el(doc, 'div', { class: 'stepper' }, minus, value, plus),
      ),
    );
    return value;
  };
  choiceRow('theme', 'Theme', READER_THEMES);
  const sizeValue = stepper(
    'Text size',
    () => bump(-1),
    () => bump(1),
  );
  choiceRow('fontFamily', 'Font', READER_FONTS);
  const lineValue = stepper(
    'Line spacing',
    () =>
      change({
        lineHeight: round1(clamp(prefs.lineHeight - 0.1, READER_LINE_HEIGHT.min, READER_LINE_HEIGHT.max)),
      }),
    () =>
      change({
        lineHeight: round1(clamp(prefs.lineHeight + 0.1, READER_LINE_HEIGHT.min, READER_LINE_HEIGHT.max)),
      }),
  );
  choiceRow('width', 'Width', READER_WIDTHS);
  choiceRow('images', 'Images', READER_IMAGES);
  choiceRow('focus', 'Focus', READER_FOCUS);
  const siteBox = el(doc, 'input', { attrs: { type: 'checkbox', class: 'site-only' } });
  siteBox.checked = siteOnly;
  siteBox.addEventListener('change', () => {
    siteOnly = siteBox.checked;
    opts.onPrefs?.(prefs, siteOnly);
  });
  panel.append(
    el(
      doc,
      'label',
      { class: 'row check' },
      siteBox,
      doc.createTextNode(` Save these settings for ${opts.host} only`),
    ),
  );

  const frame = el(
    doc,
    'div',
    {
      class: 'reader',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': `Reader view: ${article.title}` },
    },
    progress,
    toolbar,
    speechBar,
    toc,
    panel,
    stage,
  );
  shadow.append(frame);

  // Preferences.
  const pressedValue = (key: keyof ReaderPrefs): unknown =>
    prefs[key] ?? (key === 'focus' ? 'off' : undefined);
  let fontKey = '';
  const apply = () => {
    frame.dataset['theme'] = prefs.theme;
    frame.dataset['font'] = prefs.fontFamily;
    frame.dataset['width'] = prefs.width;
    frame.dataset['images'] = prefs.images;
    frame.dataset['focus'] = prefs.focus ?? 'off';
    ruler.toggleAttribute('hidden', prefs.focus !== 'ruler');
    frame.style.setProperty('--size', `${prefs.fontSize}px`);
    frame.style.setProperty('--leading', String(prefs.lineHeight));
    sizeValue.textContent = `${prefs.fontSize}px`;
    lineValue.textContent = prefs.lineHeight.toFixed(1);
    rateValue.textContent = `${speechRate().toFixed(2).replace(/0$/, '')}×`;
    for (const [key, buttons] of choiceGroups) {
      for (const b of buttons)
        b.setAttribute('aria-pressed', String(b.dataset['value'] === pressedValue(key)));
    }
    const fonts = [
      ...readerFontFiles(prefs),
      ...(hasCode && prefs.fontFamily !== 'mono' ? (['mono'] as const) : []),
    ];
    const key = fonts.join(',');
    if (key !== fontKey) {
      fontKey = key;
      opts.onFonts?.(fonts);
    }
  };
  const change = (patch: Partial<ReaderPrefs>) => {
    prefs = { ...prefs, ...patch };
    apply();
    opts.onPrefs?.(prefs, siteOnly);
    if (patch.focus !== undefined) update();
  };
  const bump = (d: number) =>
    change({ fontSize: clamp(prefs.fontSize + d, READER_FONT_SIZE.min, READER_FONT_SIZE.max) });

  // Scrolling: progress, time left, the current heading and the focused block.
  const stageBox = () => stage.getBoundingClientRect();
  const scrollToEl = (target: Element, at: number) => {
    const box = stageBox();
    const top = scroller.scrollTop + target.getBoundingClientRect().top - box.top - box.height * at;
    if (typeof scroller.scrollTo === 'function')
      scroller.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? 'auto' : 'smooth' });
    else scroller.scrollTop = Math.max(0, top);
  };
  let current: Element | null = null;
  const setCurrent = (next: Element | null) => {
    if (next === current) return;
    current?.removeAttribute('data-current');
    current = next;
    current?.setAttribute('data-current', '');
  };
  const update = () => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    const share = max > 0 ? clamp(scroller.scrollTop / max, 0, 1) : 1;
    progress.style.transform = `scaleX(${share})`;
    if (max <= 0 || scroller.scrollTop <= 0) leftLabel.textContent = `${article.minutes} min read`;
    else if (share >= 0.995) leftLabel.textContent = 'finished';
    else leftLabel.textContent = `${Math.max(1, Math.ceil(article.minutes * (1 - share)))} min left`;
    const box = stageBox();
    if (tocButtons.length > 0) {
      let at = -1;
      headings.forEach((h, i) => {
        if (h.getBoundingClientRect().top - box.top <= box.height * 0.2) at = i;
      });
      tocButtons.forEach((b, i) => b.setAttribute('aria-current', String(i === at)));
    }
    if ((prefs.focus ?? 'off') === 'off') return setCurrent(null);
    const root = shadow as ShadowRoot & { elementFromPoint?: (x: number, y: number) => Element | null };
    if (typeof root.elementFromPoint !== 'function') return;
    const m = mainEl.getBoundingClientRect();
    const y = box.top + box.height * READING_LINE;
    for (const x of [m.left + m.width / 2, m.left + 40, m.right - 40]) {
      const hit = root.elementFromPoint(x, y)?.closest(FOCUS_BLOCKS);
      if (hit && content.contains(hit)) return setCurrent(hit);
    }
  };
  let frameRequested = false;
  const onScroll = () => {
    if (frameRequested) return;
    frameRequested = true;
    const run = () => {
      frameRequested = false;
      update();
    };
    if (win?.requestAnimationFrame) win.requestAnimationFrame(run);
    else run();
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });

  // Panels.
  const setPanel = (open: boolean) => {
    panel.toggleAttribute('hidden', !open);
    settingsBtn.setAttribute('aria-expanded', String(open));
    if (open) setToc(false);
  };
  const setToc = (open: boolean) => {
    if (!tocBtn) return;
    toc.toggleAttribute('hidden', !open);
    tocBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      setPanel(false);
      (tocButtons.find((b) => b.getAttribute('aria-current') === 'true') ?? tocButtons[0])?.focus();
    }
  };
  settingsBtn.addEventListener('click', () => setPanel(panel.hasAttribute('hidden')));
  tocBtn?.addEventListener('click', () => setToc(toc.hasAttribute('hidden')));
  closeBtn.addEventListener('click', () => close());

  // Read aloud: the browser's speech voices on this computer only.
  const synth = (win as (Window & { speechSynthesis?: SpeechLike }) | null)?.speechSynthesis;
  const Utterance = (win as (Window & { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }) | null)
    ?.SpeechSynthesisUtterance;
  let voices: SpeechSynthesisVoice[] = [];
  let speaking: 'idle' | 'playing' | 'paused' = 'idle';
  let generation = 0;
  let blocks: HTMLElement[] = [];
  let index = 0;
  const speechRate = () => prefs.speechRate ?? 1;
  const voice = () => {
    const lang = (article.lang ?? doc.documentElement.lang ?? '').toLowerCase().split('-')[0] ?? '';
    return (
      voices.find((v) => v.name === prefs.speechVoice) ??
      voices.find((v) => lang !== '' && v.lang.toLowerCase().startsWith(lang) && v.default) ??
      voices.find((v) => lang !== '' && v.lang.toLowerCase().startsWith(lang)) ??
      voices.find((v) => v.default) ??
      voices[0]
    );
  };
  const loadVoices = () => {
    voices = synth && Utterance ? synth.getVoices().filter((v) => v.localService) : [];
    voiceSelect.replaceChildren(
      ...voices.map((v) => el(doc, 'option', { text: `${v.name} (${v.lang})`, attrs: { value: v.name } })),
    );
    const chosen = voice();
    if (chosen) voiceSelect.value = chosen.name;
    voiceSelect.hidden = voices.length < 2;
    const usable = voices.length > 0;
    speakBtn.disabled = !usable;
    speakBtn.title = usable
      ? 'Read aloud'
      : 'Read aloud needs a speech voice installed on this computer (online voices are not used)';
  };
  const mark = (b: HTMLElement | null) => {
    for (const old of content.querySelectorAll('[data-speaking]')) old.removeAttribute('data-speaking');
    titleEl.removeAttribute('data-speaking');
    b?.setAttribute('data-speaking', '');
  };
  const speakBlocks = (): HTMLElement[] => {
    const all = [...content.querySelectorAll<HTMLElement>(SPEAK_BLOCKS)].filter(
      (b) =>
        b.querySelector(SPEAK_BLOCKS) === null &&
        (b.textContent ?? '').trim() !== '' &&
        !(prefs.images === 'none' && b.closest('figure')),
    );
    return [titleEl, ...all];
  };
  const setPlayIcon = () => {
    const paused = speaking !== 'playing';
    playBtn.replaceChildren(icon(doc, paused ? 'play' : 'pause'));
    playBtn.title = paused ? 'Resume' : 'Pause';
    playBtn.setAttribute('aria-label', playBtn.title);
  };
  const speakAt = (i: number) => {
    const gen = ++generation;
    synth?.cancel();
    const v = voice();
    if (!synth || !Utterance || !v || i >= blocks.length) return stopSpeech();
    index = i;
    const block = blocks[i]!;
    mark(block);
    const r = block.getBoundingClientRect();
    const box = stageBox();
    if (r.top < box.top || r.bottom > box.bottom) scrollToEl(block, 0.25);
    const u = new Utterance((block.textContent ?? '').replace(/\s+/g, ' ').trim());
    u.voice = v;
    u.lang = v.lang;
    u.rate = speechRate();
    u.onend = () => {
      if (gen === generation && speaking !== 'idle') speakAt(i + 1);
    };
    u.onerror = (e: SpeechSynthesisErrorEvent) => {
      if (gen === generation && e.error !== 'interrupted' && e.error !== 'canceled') stopSpeech();
    };
    speaking = 'playing';
    setPlayIcon();
    synth.speak(u);
  };
  const startSpeech = () => {
    if (!synth || voices.length === 0) return;
    blocks = speakBlocks();
    const box = stageBox();
    const from = blocks.findIndex((b) => b.getBoundingClientRect().bottom > box.top + 8);
    speechBar.removeAttribute('hidden');
    speakBtn.setAttribute('aria-pressed', 'true');
    speechNote.textContent = '';
    speakAt(Math.max(0, from));
  };
  function stopSpeech(): void {
    generation++;
    if (speaking !== 'idle') synth?.cancel();
    speaking = 'idle';
    mark(null);
    speechBar.setAttribute('hidden', '');
    speakBtn.setAttribute('aria-pressed', 'false');
  }
  speakBtn.addEventListener('click', () => (speaking === 'idle' ? startSpeech() : stopSpeech()));
  stopBtn.addEventListener('click', () => {
    stopSpeech();
    speakBtn.focus();
  });
  playBtn.addEventListener('click', () => {
    if (speaking === 'playing') {
      synth?.pause();
      speaking = 'paused';
    } else if (speaking === 'paused') {
      synth?.resume();
      speaking = 'playing';
    }
    setPlayIcon();
  });
  const setRate = (d: number) => {
    const rate = clamp(
      Math.round((speechRate() + d) * 4) / 4,
      READER_SPEECH_RATE.min,
      READER_SPEECH_RATE.max,
    );
    change({ speechRate: rate });
    if (speaking !== 'idle') speakAt(index);
  };
  rateDown.addEventListener('click', () => setRate(-0.25));
  rateUp.addEventListener('click', () => setRate(0.25));
  voiceSelect.addEventListener('change', () => {
    change({ speechVoice: voiceSelect.value });
    if (speaking !== 'idle') speakAt(index);
  });
  loadVoices();
  synth?.addEventListener?.('voiceschanged', loadVoices);

  apply();

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (!panel.hasAttribute('hidden')) {
        setPanel(false);
        settingsBtn.focus();
      } else if (!toc.hasAttribute('hidden')) {
        setToc(false);
        tocBtn?.focus();
      } else close();
    } else if (e.key === '+' || e.key === '=') bump(1);
    else if (e.key === '-' || e.key === '_') bump(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  frame.addEventListener('keydown', onKey);
  // Keys stay in Reader view: page shortcuts do not see them.
  host.addEventListener('keydown', (e) => e.stopPropagation());

  doc.documentElement.append(host);
  raise(host);
  body?.setAttribute('inert', '');
  scroller.focus({ preventScroll: true });
  update();

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    stopSpeech();
    synth?.removeEventListener?.('voiceschanged', loadVoices);
    try {
      if (host.hasAttribute('popover')) host.hidePopover();
    } catch {
      // Not shown (unsupported), or already hidden.
    }
    host.remove();
    if (body && !hadInert) body.removeAttribute('inert');
    previousFocus?.focus?.({ preventScroll: true });
    if (win && scroll && (win.scrollX !== scroll.x || win.scrollY !== scroll.y))
      win.scrollTo(scroll.x, scroll.y);
    opts.onClose?.();
  };

  return {
    host,
    shadow: opts.shadowMode === 'open' ? shadow : null,
    prefs: () => ({ ...prefs }),
    setPrefs(p) {
      prefs = { ...p };
      apply();
      update();
    },
    close,
  };
}

/** A short message in the page (why Reader view did not open). Removes itself. */
export function showNotice(
  doc: Document,
  message: string,
  ms = 6000,
  shadowMode: 'open' | 'closed' = 'closed',
): () => void {
  const host = doc.createElement(HOST_TAG);
  pin(host, { inset: 'auto 16px 16px auto', width: 'auto', height: 'auto' });
  const shadow = host.attachShadow({ mode: shadowMode });
  addStyles(doc, shadow, NOTICE_CSS);
  const close = el(doc, 'button', { text: '×', attrs: { type: 'button', 'aria-label': 'Dismiss' } });
  const box = el(
    doc,
    'div',
    { class: 'notice', attrs: { role: 'status' } },
    el(doc, 'strong', { text: 'Reader view' }),
    el(doc, 'span', { text: message }),
    close,
  );
  shadow.append(box);
  doc.documentElement.append(host);
  raise(host);
  const remove = () => {
    clearTimeout(timer);
    host.remove();
  };
  const timer = setTimeout(remove, ms);
  close.addEventListener('click', remove);
  return remove;
}
