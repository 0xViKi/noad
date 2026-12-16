/**
 * Reader view overlay (ADR-0006). The article is shown in a closed shadow
 * root on an element appended to `<html>`, raised to the top layer as a
 * manual popover. The page itself changes in two ways only, both undone on
 * close: the host element is added and `<body>` is made inert. Nothing is
 * reloaded and no page node is moved.
 */
import {
  READER_FONT_SIZE,
  READER_FONTS,
  READER_IMAGES,
  READER_LINE_HEIGHT,
  READER_THEMES,
  READER_WIDTHS,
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
  sepia: 'Sepia',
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

  const host = doc.createElement(HOST_TAG);
  pin(host, {});
  const shadow = host.attachShadow({ mode: opts.shadowMode ?? 'closed' });
  addStyles(doc, shadow, READER_CSS);

  // Layout: progress bar, toolbar, settings panel, scrolling article.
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
  const siteLabel = el(doc, 'span', {
    class: 'site',
    text: article.siteName ?? new URL(article.url).hostname,
  });
  const toolbar = el(
    doc,
    'div',
    { class: 'toolbar', attrs: { role: 'toolbar', 'aria-label': 'Reader view' } },
    closeBtn,
    siteLabel,
    settingsBtn,
  );

  const panel = el(doc, 'div', {
    class: 'panel',
    attrs: { id: 'noad-settings', role: 'group', 'aria-label': 'Reading settings', hidden: '' },
  });
  const choiceGroups = new Map<keyof ReaderPrefs, HTMLButtonElement[]>();
  const choiceRow = <K extends 'theme' | 'fontFamily' | 'width' | 'images'>(
    key: K,
    label: string,
    values: readonly ReaderPrefs[K][],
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

  // Article.
  const meta: string[] = [];
  if (article.byline) meta.push(article.byline);
  const date = formatDate(article.published, article.lang);
  if (date) meta.push(date);
  meta.push(`${article.minutes} min read`);
  const header = el(
    doc,
    'header',
    {},
    el(doc, 'h1', { class: 'title', text: article.title }),
    el(doc, 'p', { class: 'meta', text: meta.join(' · ') }),
  );
  const content = el(doc, 'div', { class: 'content' });
  content.append(article.content);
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
  const scroller = el(
    doc,
    'div',
    { class: 'scroller', attrs: { tabindex: '-1' } },
    el(doc, 'main', {}, articleEl),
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
    panel,
    scroller,
  );
  shadow.append(frame);

  const apply = () => {
    frame.dataset['theme'] = prefs.theme;
    frame.dataset['font'] = prefs.fontFamily;
    frame.dataset['width'] = prefs.width;
    frame.dataset['images'] = prefs.images;
    frame.style.setProperty('--size', `${prefs.fontSize}px`);
    frame.style.setProperty('--leading', String(prefs.lineHeight));
    sizeValue.textContent = `${prefs.fontSize}px`;
    lineValue.textContent = prefs.lineHeight.toFixed(1);
    for (const [key, buttons] of choiceGroups) {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset['value'] === prefs[key]));
    }
  };
  const change = (patch: Partial<ReaderPrefs>) => {
    prefs = { ...prefs, ...patch };
    apply();
    opts.onPrefs?.(prefs, siteOnly);
  };
  const bump = (d: number) =>
    change({ fontSize: clamp(prefs.fontSize + d, READER_FONT_SIZE.min, READER_FONT_SIZE.max) });
  apply();

  const onScroll = () => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    progress.style.transform = `scaleX(${max > 0 ? clamp(scroller.scrollTop / max, 0, 1) : 1})`;
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  settingsBtn.addEventListener('click', () => {
    const open = panel.hasAttribute('hidden');
    panel.toggleAttribute('hidden', !open);
    settingsBtn.setAttribute('aria-expanded', String(open));
  });
  closeBtn.addEventListener('click', () => close());
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (!panel.hasAttribute('hidden')) {
        panel.setAttribute('hidden', '');
        settingsBtn.setAttribute('aria-expanded', 'false');
        settingsBtn.focus();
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
  onScroll();

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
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
