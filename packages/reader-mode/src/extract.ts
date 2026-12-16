/** Article extraction: pre-pruned clone → Readability (or a per-site selector) → metadata layer → sanitized fragment. */
import { isProbablyReaderable, Readability } from '@mozilla/readability';
import { isoDate, pageMetadata } from './metadata.ts';
import { type HiddenCheck, prunedClone } from './prune.ts';
import { sanitizeInto, type SanitizeStats } from './sanitize.ts';

export interface ReaderArticle {
  title: string;
  byline: string | null;
  siteName: string | null;
  /** ISO 8601, or null. */
  published: string | null;
  lang: string | null;
  dir: 'ltr' | 'rtl' | null;
  excerpt: string | null;
  url: string;
  words: number;
  /** At 230 words per minute (CJK text: 500 characters per minute). */
  minutes: number;
  /** Sanitized content, owned by the target document. */
  content: DocumentFragment;
  stats: SanitizeStats;
  /** How the content was found. */
  source: 'readability' | 'selector';
}

export type ExtractFailure =
  | { reason: 'not-article'; message: string }
  | { reason: 'too-short'; message: string }
  | { reason: 'mostly-links'; message: string }
  | { reason: 'bad-selector'; message: string };

export type ExtractResult = { ok: true; article: ReaderArticle } | ({ ok: false } & ExtractFailure);

export interface ExtractOptions {
  /** The page URL (links and images are resolved against it). Defaults to the document URL. */
  url?: string;
  /** Hidden-element check on the live page (browsers: `cssHidden(window)`). */
  isHidden?: HiddenCheck;
  /** Per-site override: a CSS selector for the article element. */
  selector?: string | null;
  /** Where the sanitized content is created (defaults to `doc`). */
  target?: Document;
  /** Less text than this is not an article (characters). */
  minChars?: number;
}

export const MIN_ARTICLE_CHARS = 500;
const CJK = /[぀-ヿ㐀-鿿가-힯]/g;

/** Word count, with CJK characters counted as half a word each. */
export function countWords(text: string): number {
  const cjk = (text.match(CJK) ?? []).length;
  const latin = text
    .replace(CJK, ' ')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return latin + Math.round(cjk / 2);
}

function readingMinutes(text: string): number {
  const cjk = (text.match(CJK) ?? []).length;
  const latin = text
    .replace(CJK, ' ')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return Math.max(1, Math.round(latin / 230 + cjk / 500));
}

/** Text in real paragraphs (60+ characters; CJK weighted ×3). Lists of short snippets have little. */
function proseChars(root: ParentNode): number {
  let n = 0;
  for (const el of root.querySelectorAll('p, blockquote, pre, dd')) {
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const w = t.length + (t.match(CJK) ?? []).length * 2;
    if (w >= 60) n += w;
  }
  return n;
}

/**
 * Lead image: a figure or large image placed just before the article text,
 * which Readability drops because it has no text. Found on the pruned clone
 * before parsing (Readability changes the clone).
 */
function leadImage(clone: Document): Element | null {
  const first = [...clone.querySelectorAll('p')].find((p) => (p.textContent ?? '').trim().length >= 80);
  let node: Element | null = first ?? null;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (/^h[1-3]$/.test(sib.localName)) break;
      const fig =
        sib.localName === 'figure' || sib.localName === 'img' ? sib : sib.querySelector('figure, img');
      if (!fig) continue;
      const img = fig.localName === 'img' ? fig : fig.querySelector('img');
      if (!img) continue;
      const width = Number(img.getAttribute('width') ?? 0);
      if (fig.localName === 'figure' || width >= 400) return fig.cloneNode(true) as Element;
    }
  }
  return null;
}

const imageKey = (img: Element) => img.getAttribute('data-src') ?? img.getAttribute('src') ?? '';
function hasImage(root: Element, lead: Element): boolean {
  const img = lead.localName === 'img' ? lead : lead.querySelector('img');
  const key = img ? imageKey(img) : '';
  return [...root.querySelectorAll('img')].some((i) => imageKey(i) === key);
}

function linkDensity(root: ParentNode, total: number): number {
  let linked = 0;
  for (const a of root.querySelectorAll('a')) linked += (a.textContent ?? '').trim().length;
  return total === 0 ? 1 : linked / total;
}

/** Cheap gate for auto-activation (no extraction). */
export function probablyReaderable(doc: Document, isHidden?: HiddenCheck): boolean {
  return isProbablyReaderable(doc, isHidden ? { visibilityChecker: (n) => !isHidden(n as Element) } : {});
}

export function extractArticle(doc: Document, opts: ExtractOptions = {}): ExtractResult {
  const url = opts.url ?? doc.URL;
  const target = opts.target ?? doc;
  const minChars = opts.minChars ?? MIN_ARTICLE_CHARS;
  const meta = pageMetadata(doc);
  const clone = prunedClone(doc, opts.isHidden);

  let root: Element | null = null;
  let title: string | null = null;
  let byline: string | null = null;
  let siteName: string | null = null;
  let excerpt: string | null = null;
  let published: string | null = null;
  let dir: string | null = null;
  let source: ReaderArticle['source'] = 'readability';

  if (opts.selector) {
    try {
      root = clone.querySelector(opts.selector);
    } catch {
      return {
        ok: false,
        reason: 'bad-selector',
        message: `The site's article selector "${opts.selector}" is not valid CSS.`,
      };
    }
    if (root) source = 'selector';
  }
  if (!root) {
    const lead = leadImage(clone);
    const parsed = new Readability<Element>(clone, {
      serializer: (n) => n as Element,
      charThreshold: minChars,
    }).parse();
    if (!parsed?.content) {
      return { ok: false, reason: 'not-article', message: 'NoAd found no article on this page.' };
    }
    root = parsed.content;
    if (lead && !root.contains(lead) && !hasImage(root, lead)) root.prepend(lead);
    title = parsed.title ?? null;
    byline = parsed.byline ?? null;
    siteName = parsed.siteName ?? null;
    excerpt = parsed.excerpt ?? null;
    published = isoDate(parsed.publishedTime);
    dir = parsed.dir ?? null;
  }

  const text = (root.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < minChars && (text.match(CJK) ?? []).length * 3 < minChars) {
    return { ok: false, reason: 'too-short', message: 'This page has too little text for Reader view.' };
  }
  if (linkDensity(root, text.length) > 0.5) {
    return { ok: false, reason: 'mostly-links', message: 'This page is mostly links, not an article.' };
  }
  if (source === 'readability' && proseChars(root) < minChars / 2) {
    return {
      ok: false,
      reason: 'not-article',
      message: 'This page is a list of short items, not an article.',
    };
  }

  const { fragment, stats } = sanitizeInto(root, target, url);
  // A heading that repeats the title is shown once, in the header.
  let finalTitle = (meta.title || title || doc.title || new URL(url).hostname).replace(/\s+/g, ' ').trim();
  // "Headline | Site": when the page has one h1 that the title contains, the h1 is the headline.
  const h1s = doc.querySelectorAll('h1');
  const h1 = h1s.length === 1 ? (h1s[0]!.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
  if (h1.length >= 3 && h1 !== finalTitle && finalTitle.includes(h1)) finalTitle = h1;
  const firstHeading = fragment.querySelector('h1, h2');
  if (firstHeading && firstHeading.textContent?.trim() === finalTitle) firstHeading.remove();

  return {
    ok: true,
    article: {
      title: finalTitle,
      // Structured data names the author only; page bylines often carry the date too.
      byline: (meta.byline || byline)?.replace(/^\s*by\s+/i, '').trim() || null,
      siteName: siteName || meta.siteName,
      published: published ?? meta.published,
      lang: meta.lang,
      dir:
        dir === 'rtl' || dir === 'ltr'
          ? dir
          : doc.documentElement.getAttribute('dir') === 'rtl'
            ? 'rtl'
            : null,
      excerpt,
      url,
      words: countWords(text),
      minutes: readingMinutes(text),
      content: fragment,
      stats,
      source,
    },
  };
}
