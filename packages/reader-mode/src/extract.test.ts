import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { countWords, extractArticle, probablyReaderable } from './extract.ts';
import { isoDate, pageMetadata } from './metadata.ts';
import { prunedClone } from './prune.ts';
import { safeUrl, sanitizeInto } from './sanitize.ts';

const dom = (html: string, url = 'https://site.example/post') => new JSDOM(html, { url }).window.document;
const para = (i: number) =>
  `<p>Paragraph ${i} of the story explains in plain words what happened, who was there, and why it matters to the people who live nearby.</p>`;
const story = (n = 8) => Array.from({ length: n }, (_, i) => para(i)).join('');
const html = (frag: DocumentFragment) => {
  const d = frag.ownerDocument.createElement('div');
  d.append(frag);
  return d.innerHTML;
};
const scheme = ['java', 'script:'].join('');

describe('safeUrl', () => {
  it('resolves relative http(s) links and keeps in-page and mailto links', () => {
    expect(safeUrl('/a?b=1', 'https://x.example/p', 'link')).toBe('https://x.example/a?b=1');
    expect(safeUrl('#notes', 'https://x.example/p', 'link')).toBe('#notes');
    expect(safeUrl('mailto:a@x.example', 'https://x.example/p', 'link')).toBe('mailto:a@x.example');
  });

  it('refuses script, data and other schemes', () => {
    expect(safeUrl(`${scheme}alert(1)`, 'https://x.example/', 'link')).toBeNull();
    expect(safeUrl(` ${scheme.toUpperCase()}alert(1)`, 'https://x.example/', 'link')).toBeNull();
    expect(safeUrl('data:text/html,<b>x</b>', 'https://x.example/', 'link')).toBeNull();
    expect(safeUrl('ftp://x.example/f', 'https://x.example/', 'link')).toBeNull();
    expect(safeUrl('mailto:a@x.example', 'https://x.example/', 'image')).toBeNull();
    expect(safeUrl('data:image/svg+xml,<svg/>', 'https://x.example/', 'image')).toBeNull();
  });

  it('allows small raster data images only', () => {
    expect(safeUrl('data:image/png;base64,AAAA', 'https://x.example/', 'image')).toBe(
      'data:image/png;base64,AAAA',
    );
    expect(safeUrl(`data:image/png;base64,${'A'.repeat(300_000)}`, 'https://x.example/', 'image')).toBeNull();
  });
});

describe('sanitizeInto', () => {
  const clean = (body: string) => {
    const d = dom(`<div id="s">${body}</div>`);
    const out = sanitizeInto(d.getElementById('s')!, d, 'https://site.example/post');
    return { html: html(out.fragment), stats: out.stats };
  };

  it('drops scripts, handlers, styles, frames, forms and svg', () => {
    const { html: h } = clean(
      `<p onclick="x()" style="color:red" class="c" id="i">Hi<script>x()</script></p><img src="/a.png" onerror="x()"><iframe src="https://e.example"></iframe><form><input></form><svg><a href="#"><text>t</text></a></svg><style>p{}</style>`,
    );
    expect(h).toBe(
      '<div><p>Hi</p><img src="https://site.example/a.png" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></div>',
    );
  });

  it('removes unsafe link targets and marks external links', () => {
    const { html: h, stats } = clean(`<a href="${scheme}x()">a</a><a href="/b">b</a><a href="#c">c</a>`);
    expect(h).toBe(
      '<div><a>a</a><a href="https://site.example/b" rel="noopener noreferrer" target="_blank">b</a><a href="#c">c</a></div>',
    );
    expect(stats.links).toBe(3);
  });

  it('keeps the content of unknown wrappers and resolves lazy images', () => {
    const { html: h, stats } = clean(
      `<font><center>Text</center></font><picture><img src="data:image/gif;base64,R0lG" data-src="/real.jpg" width="640" height="abc"></picture>`,
    );
    expect(h).toBe(
      '<div>Text<img src="https://site.example/real.jpg" width="640" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></div>',
    );
    expect(stats.images).toBe(1);
  });

  it('keeps table structure and safe srcset entries only', () => {
    const { html: h, stats } = clean(
      `<table><tr><th colspan="2" onclick="x">A</th></tr></table><img srcset="/a.jpg 1x, ${scheme}x 2x, /b.jpg 640w">`,
    );
    expect(h).toContain('<th colspan="2">A</th>');
    expect(h).toContain('srcset="https://site.example/a.jpg 1x, https://site.example/b.jpg 640w"');
    expect(stats.tables).toBe(1);
  });

  it('stops at the node budget', () => {
    const d = dom(`<div id="s">${'<span>x</span>'.repeat(60_000)}</div>`);
    const { fragment } = sanitizeInto(d.getElementById('s')!, d, 'https://site.example/');
    expect(fragment.firstElementChild!.childElementCount).toBeLessThan(50_000);
  });
});

describe('prunedClone', () => {
  it('removes chrome, ads and hidden elements from the clone only', () => {
    const d = dom(
      `<body><nav>menu</nav><div class="ad-slot">ad</div><main><p class="hide">secret</p><p>keep</p><amp-img src="/a.jpg" alt="A"></amp-img></main></body>`,
    );
    const before = d.documentElement.outerHTML;
    const clone = prunedClone(d, (el) => el.classList.contains('hide'));
    expect(clone.body.textContent).toBe('keep');
    expect(clone.querySelector('img')?.getAttribute('src')).toBe('/a.jpg');
    expect(d.documentElement.outerHTML).toBe(before);
  });

  it('keeps a large text block even inside an aside', () => {
    const d = dom(`<body><aside>${'word '.repeat(600)}</aside></body>`);
    expect(prunedClone(d).querySelector('aside')).not.toBeNull();
  });
});

describe('pageMetadata', () => {
  it('reads JSON-LD inside @graph, then meta tags', () => {
    const d = dom(`<html lang="de"><head>
      <script type="application/ld+json">{ not json</script>
      <script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["NewsArticle"],"headline":"H","author":[{"name":"A"},{"name":"B"}],"datePublished":"2026-02-03T10:00:00+01:00","publisher":{"name":"P"}}]}</script>
      <meta property="og:site_name" content="OG"></head><body></body></html>`);
    expect(pageMetadata(d)).toEqual({
      title: 'H',
      byline: 'A, B',
      siteName: 'P',
      published: '2026-02-03T09:00:00.000Z',
      lang: 'de',
      canonical: null,
    });
  });

  it('falls back to meta, rel=author and <time>', () => {
    const d = dom(
      `<head><meta property="og:title" content="T"><link rel="canonical" href="https://c.example/x"></head><body><a rel="author">Ann</a><article><time datetime="2025-12-01">1 Dec</time></article></body>`,
    );
    const m = pageMetadata(d);
    expect(m).toMatchObject({
      title: 'T',
      byline: 'Ann',
      published: '2025-12-01T00:00:00.000Z',
      canonical: 'https://c.example/x',
    });
  });

  it('isoDate refuses garbage', () => {
    expect(isoDate('yesterday-ish')).toBeNull();
    expect(isoDate(null)).toBeNull();
  });
});

describe('extractArticle', () => {
  it('extracts an article with metadata and removes the repeated title heading', () => {
    const d = dom(
      `<html lang="en"><head><title>Big news | Site</title><meta name="author" content="Jo Writer"></head><body><nav>Home About</nav><article><h1>Big news</h1>${story()}</article><footer>© Site</footer></body></html>`,
    );
    const r = extractArticle(d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.article.title).toBe('Big news');
    expect(r.article.byline).toBe('Jo Writer');
    expect(r.article.lang).toBe('en');
    expect(r.article.source).toBe('readability');
    expect(r.article.words).toBeGreaterThan(150);
    expect(r.article.minutes).toBe(1);
    const out = html(r.article.content);
    expect(out).not.toContain('<h1>');
    expect(out).not.toContain('Home About');
  });

  it('uses a per-site selector and reports a bad one', () => {
    const d = dom(`<body><div class="x">${story()}</div><div class="y">${story(3)}</div></body>`);
    const ok = extractArticle(d, { selector: '.x' });
    expect(ok.ok && ok.article.source).toBe('selector');
    expect(extractArticle(d, { selector: '][' })).toMatchObject({ ok: false, reason: 'bad-selector' });
  });

  it('falls back to Readability when the selector finds nothing', () => {
    const d = dom(`<body><article>${story()}</article></body>`);
    const r = extractArticle(d, { selector: '.missing' });
    expect(r.ok && r.article.source).toBe('readability');
  });

  it('fails on short pages and on link lists', () => {
    expect(extractArticle(dom(`<body><p>Too short.</p></body>`))).toMatchObject({ ok: false });
    const links = Array.from(
      { length: 40 },
      (_, i) => `<li><a href="/p/${i}">A long link title for page number ${i} here</a> x</li>`,
    ).join('');
    expect(extractArticle(dom(`<body><ul>${links}</ul></body>`))).toMatchObject({ ok: false });
  });

  it('builds content in the target document', () => {
    const d = dom(`<body><article>${story()}</article></body>`);
    const target = dom('<body></body>');
    const r = extractArticle(d, { target });
    expect(r.ok && r.article.content.ownerDocument).toBe(target);
  });

  it('does not change the live page', () => {
    const d = dom(`<body><nav>n</nav><article>${story()}</article><script>1</script></body>`);
    const before = d.documentElement.outerHTML;
    extractArticle(d);
    expect(d.documentElement.outerHTML).toBe(before);
  });

  it('probablyReaderable gates auto-activation', () => {
    expect(probablyReaderable(dom(`<body><article>${story()}</article></body>`))).toBe(true);
    expect(probablyReaderable(dom(`<body><p>Hi</p></body>`))).toBe(false);
  });
});

describe('countWords', () => {
  it('counts Latin words and CJK characters as half words', () => {
    expect(countWords('one two, three — 4')).toBe(4);
    expect(countWords('お茶の文化')).toBe(3);
  });
});
