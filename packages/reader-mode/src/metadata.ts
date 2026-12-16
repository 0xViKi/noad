/** Article metadata from JSON-LD, OpenGraph, `<meta>` and `<time>`: fills what Readability leaves out. */

export interface PageMetadata {
  title: string | null;
  byline: string | null;
  siteName: string | null;
  published: string | null;
  lang: string | null;
  canonical: string | null;
}

const ARTICLE_TYPES =
  /^(?:Article|NewsArticle|BlogPosting|Report|ScholarlyArticle|TechArticle|Recipe|HowTo|SocialMediaPosting|LiveBlogPosting|OpinionNewsArticle|AnalysisNewsArticle|ReviewNewsArticle)$/;

function text(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() || null;
  return null;
}

function names(v: unknown): string | null {
  const list = Array.isArray(v) ? v : [v];
  const out = list
    .map((a) =>
      typeof a === 'string'
        ? a
        : a && typeof a === 'object' && 'name' in a
          ? text((a as { name: unknown }).name)
          : null,
    )
    .filter((n): n is string => !!n);
  return out.length > 0 ? out.join(', ') : null;
}

/** The first JSON-LD object of an article type (also inside `@graph`). */
function jsonLdArticle(doc: Document): Record<string, unknown> | null {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(s.textContent ?? '');
    } catch {
      continue;
    }
    const queue: unknown[] = [data];
    for (let i = 0; i < queue.length && i < 200; i++) {
      const item = queue[i];
      if (Array.isArray(item)) queue.push(...(item as unknown[]));
      else if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        const types = Array.isArray(o['@type']) ? o['@type'] : [o['@type']];
        if (types.some((t) => typeof t === 'string' && ARTICLE_TYPES.test(t))) return o;
        if (o['@graph']) queue.push(o['@graph']);
      }
    }
  }
  return null;
}

function meta(doc: Document, ...keys: string[]): string | null {
  for (const k of keys) {
    const el = doc.querySelector(`meta[property="${k}"],meta[name="${k}"],meta[itemprop="${k}"]`);
    const v = el?.getAttribute('content')?.trim();
    if (v) return v;
  }
  return null;
}

/** A date string as `YYYY-MM-DD…` ISO, or null when it does not parse. */
export function isoDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = Date.parse(s.trim());
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString();
}

export function pageMetadata(doc: Document): PageMetadata {
  const ld = jsonLdArticle(doc);
  const time =
    doc.querySelector(
      'article time[datetime], [itemprop="datePublished"][datetime], time[pubdate][datetime], main time[datetime]',
    ) ?? null;
  const publisher = ld?.['publisher'];
  return {
    title: text(ld?.['headline']) ?? meta(doc, 'og:title', 'twitter:title'),
    byline:
      names(ld?.['author']) ??
      meta(doc, 'author', 'article:author', 'parsely-author', 'sailthru.author') ??
      text(
        doc.querySelector('[rel="author"], [itemprop="author"] [itemprop="name"], [itemprop="author"]')
          ?.textContent,
      ),
    siteName:
      (publisher && typeof publisher === 'object' ? names(publisher) : null) ??
      meta(doc, 'og:site_name', 'application-name'),
    published: isoDate(
      text(ld?.['datePublished']) ??
        meta(doc, 'article:published_time', 'datePublished', 'date', 'dc.date', 'DC.date.issued') ??
        time?.getAttribute('datetime'),
    ),
    lang: doc.documentElement.getAttribute('lang')?.trim() || null,
    canonical: doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
  };
}
