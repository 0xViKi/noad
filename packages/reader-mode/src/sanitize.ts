/**
 * Rebuilds extracted article content in the target document from an allowlist.
 * Page content is untrusted: no scripts, no event handlers, no styles, no
 * frames or forms, and only http(s), mailto and in-page links. Elements are
 * created with `createElement`; no HTML string is ever parsed.
 */

const KEEP = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'code',
  'em',
  'strong',
  'b',
  'i',
  'u',
  's',
  'sub',
  'sup',
  'small',
  'mark',
  'abbr',
  'cite',
  'q',
  'time',
  'del',
  'ins',
  'kbd',
  'samp',
  'var',
  'br',
  'hr',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'colgroup',
  'col',
  'details',
  'summary',
  'section',
  'article',
  'div',
  'span',
]);
/** Dropped with everything inside. */
const DROP = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'option',
  'svg',
  'math',
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'link',
  'meta',
  'base',
  'head',
  'title',
  'dialog',
  'nav',
  'aside',
  'portal',
  'slot',
]);
const ATTRS: Readonly<Record<string, readonly string[]>> = {
  a: ['href', 'title'],
  img: ['src', 'srcset', 'alt', 'title', 'width', 'height'],
  th: ['colspan', 'rowspan', 'scope'],
  td: ['colspan', 'rowspan'],
  col: ['span'],
  colgroup: ['span'],
  ol: ['start', 'reversed', 'type'],
  li: ['value'],
  abbr: ['title'],
  time: ['datetime'],
  q: ['cite'],
  blockquote: ['cite'],
  del: ['datetime'],
  ins: ['datetime'],
};
const GLOBAL_ATTRS = ['lang', 'dir'];
const MAX_NODES = 50_000;
const MAX_DATA_URL = 256 * 1024;
const LAZY_SRC = ['data-src', 'data-lazy-src', 'data-original', 'data-url'];

/** An absolute, safe URL for an attribute, or null. */
export function safeUrl(raw: string, base: string, kind: 'link' | 'image'): string | null {
  const v = raw.trim();
  if (v === '') return null;
  if (kind === 'link' && v.startsWith('#')) return v;
  if (kind === 'image' && /^data:image\/(?:png|gif|jpeg|webp|avif);/i.test(v))
    return v.length <= MAX_DATA_URL ? v : null;
  let u: URL;
  try {
    u = new URL(v, base);
  } catch {
    return null;
  }
  if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  if (kind === 'link' && u.protocol === 'mailto:') return u.href;
  return null;
}

function safeSrcset(raw: string, base: string): string | null {
  const parts = raw
    .split(',')
    .map((c) => c.trim().split(/\s+/))
    .map(([url, size]) => {
      const u = url ? safeUrl(url, base, 'image') : null;
      return u && !u.startsWith('data:')
        ? size && /^\d+(?:\.\d+)?[wx]$/.test(size)
          ? `${u} ${size}`
          : u
        : null;
    })
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

export interface SanitizeStats {
  images: number;
  links: number;
  tables: number;
}

/** Copies `source`'s safe content into a new fragment of `target`. */
export function sanitizeInto(
  source: Node,
  target: Document,
  base: string,
): { fragment: DocumentFragment; stats: SanitizeStats } {
  const fragment = target.createDocumentFragment();
  const stats: SanitizeStats = { images: 0, links: 0, tables: 0 };
  let budget = MAX_NODES;

  const copyChildren = (from: Node, to: Node) => {
    for (let n = from.firstChild; n && budget > 0; n = n.nextSibling) copy(n, to);
  };
  const copy = (n: Node, to: Node) => {
    budget--;
    if (n.nodeType === 3) {
      to.appendChild(target.createTextNode(n.nodeValue ?? ''));
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const name = el.localName.toLowerCase();
    if (DROP.has(name)) return;
    if (!KEEP.has(name)) {
      copyChildren(el, to); // unknown or presentational wrapper (picture, font, center…): keep its content
      return;
    }
    if (name === 'img') {
      const rawSrc = el.getAttribute('src') ?? '';
      const lazy = LAZY_SRC.map((a) => el.getAttribute(a)).find((v) => v);
      // A placeholder (tiny data: image or empty) with a lazy-loading attribute: use the real image.
      const src = safeUrl(
        lazy && (rawSrc === '' || rawSrc.startsWith('data:')) ? lazy : rawSrc,
        base,
        'image',
      );
      const srcset = el.getAttribute('srcset') ?? el.getAttribute('data-srcset');
      const safeSet = srcset ? safeSrcset(srcset, base) : null;
      if (!src && !safeSet) return;
      const img = target.createElement('img');
      if (src) img.setAttribute('src', src);
      if (safeSet) img.setAttribute('srcset', safeSet);
      for (const a of ['alt', 'title', 'width', 'height']) {
        const v = el.getAttribute(a);
        if (v !== null && (a === 'alt' || a === 'title' || /^\d{1,5}$/.test(v)))
          img.setAttribute(a, v.slice(0, 500));
      }
      img.setAttribute('loading', 'lazy');
      img.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
      stats.images++;
      to.appendChild(img);
      return;
    }
    const out = target.createElement(name);
    for (const a of [...(ATTRS[name] ?? []), ...GLOBAL_ATTRS]) {
      const v = el.getAttribute(a);
      if (v === null) continue;
      if (a === 'href') {
        const href = safeUrl(v, base, 'link');
        if (href) out.setAttribute('href', href);
      } else if (a === 'cite') {
        const c = safeUrl(v, base, 'link');
        if (c) out.setAttribute('cite', c);
      } else if (a === 'dir') {
        if (/^(?:ltr|rtl|auto)$/i.test(v)) out.setAttribute('dir', v.toLowerCase());
      } else {
        out.setAttribute(a, v.slice(0, 200));
      }
    }
    if (name === 'a') {
      stats.links++;
      if (out.hasAttribute('href') && !out.getAttribute('href')!.startsWith('#')) {
        out.setAttribute('rel', 'noopener noreferrer');
        out.setAttribute('target', '_blank');
      }
    }
    if (name === 'table') stats.tables++;
    copyChildren(el, out);
    to.appendChild(out);
  };

  if (source.nodeType === 11 || source.nodeType === 9) copyChildren(source, fragment);
  else copy(source, fragment);
  return { fragment, stats };
}
