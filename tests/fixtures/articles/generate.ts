/**
 * Generates the Reader Mode extraction corpus: 32 article pages in 16 layouts
 * (news with JSON-LD, WordPress-style blog, div soup, long-form with lazy
 * images, minimal, magazine, RTL, overlays, microdata, docs, recipe, report,
 * wiki, AMP-style, comment-heavy, legacy table layout, hidden promos) and 6
 * pages that are not articles. Writes `pages/*.html` and `expected.json`.
 *
 *   node tests/fixtures/articles/generate.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { BODIES, type Body, RECIPE, REPORT, TUTORIAL } from './bodies.ts';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const B = (id: string): Body => {
  const b = BODIES.find((x) => x.id === id);
  if (!b) throw new Error(id);
  return b;
};
const human = (d: string) =>
  new Date(`${d}T09:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Boilerplate texts that must never reach the reader view. */
const BP = {
  ad: 'Advertisement: Upgrade your kitchen with SmartChef Pro today',
  newsletter: 'Subscribe to our newsletter for the best stories every morning',
  mostRead: 'Most read this week across the whole site',
  share: 'Share this article on social networks',
  cookie: 'We use cookies to improve your experience and measure traffic',
  related: 'Related stories you might have missed today',
  comment: 'Great article, thanks for sharing this with everyone here!',
  signin: 'Sign in to join the conversation and leave a comment',
  footer: 'All rights reserved. Terms of use. Privacy policy. Contact the newsroom.',
  menu: 'Sections menu: World, Business, Culture, Science, Sport',
};

interface Fixture {
  file: string;
  layout: string;
  html: string;
  expected:
    | {
        article: true;
        title: string;
        byline: string | null;
        date: string | null;
        lang: string;
        dir: 'rtl' | null;
        paragraphs: string[];
        boilerplate: string[];
        minImages: number;
        minTables: number;
        mustContain?: string[];
      }
    | { article: false };
}

const doc = (b: { lang: string; dir?: string; title: string }, head: string, body: string) =>
  `<!doctype html>\n<html lang="${b.lang}"${b.dir ? ` dir="${b.dir}"` : ''}>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(b.title)}</title>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

const ps = (b: Body, cls = '') =>
  b.paragraphs.map((p) => `<p${cls ? ` class="${cls}"` : ''}>${esc(p)}</p>`).join('\n');
const mid = (b: Body) => Math.ceil(b.paragraphs.length / 2);
const psSplit = (b: Body, insert: string) =>
  b.paragraphs.map((p, i) => (i === mid(b) ? insert + '\n' : '') + `<p>${esc(p)}</p>`).join('\n');
const siteHeader = (
  site: string,
) => `<header class="site-header" role="banner"><a class="logo" href="/">${esc(site)}</a>
<nav class="main-nav" aria-label="Sections"><ul><li><a href="/world">World</a></li><li><a href="/business">Business</a></li><li><a href="/culture">Culture</a></li><li><a href="/science">Science</a></li><li><a href="/sport">Sport</a></li></ul><span class="sr">${BP.menu}</span></nav></header>`;
const adSlot = `<div class="ad-slot ad-container"><span class="ad-label">${BP.ad}</span><a href="https://ads.example/click?id=1"><img src="https://ads.example/banner.png" alt="ad"></a></div>`;
const footer = `<footer class="site-footer" role="contentinfo"><p>© 2026 ${'Example Media Group'}. ${BP.footer}</p><ul><li><a href="/about">About</a></li><li><a href="/jobs">Jobs</a></li><li><a href="/privacy">Privacy</a></li></ul></footer>`;
const mostRead = `<aside class="sidebar most-read"><h3>${BP.mostRead}</h3><ol>${[1, 2, 3, 4, 5].map((i) => `<li><a href="/story/${i}">Story number ${i} that everyone is clicking on</a></li>`).join('')}</ol></aside>`;
const shareBar = `<div class="share-bar social"><span>${BP.share}</span><a href="https://x.example/share">X</a><a href="https://fb.example/share">Facebook</a><a href="mailto:?subject=share">Email</a></div>`;
const related = `<section class="related-posts"><h2>${BP.related}</h2><ul>${[1, 2, 3, 4].map((i) => `<li class="card"><a href="/related/${i}"><img src="/img/thumb${i}.jpg" alt=""><span>Another headline worth reading number ${i}</span></a></li>`).join('')}</ul></section>`;
const comments = (n = 4) =>
  `<section id="comments" class="comments-area"><h2>${n} comments</h2><p class="must-log-in">${BP.signin}</p><ol class="comment-list">${Array.from({ length: n }, (_, i) => `<li class="comment"><div class="comment-author">reader${i + 1}</div><div class="comment-content"><p>${i === 0 ? BP.comment : `Comment number ${i + 1}: I have a different view on this topic.`}</p></div><a class="reply" href="#reply">Reply</a></li>`).join('')}</ol></section>`;
const figure = (n: number, caption: string, lazy = false) =>
  lazy
    ? `<figure class="wp-block-image"><img src="${PIXEL}" data-src="/img/photo${n}.jpg" alt="Photo ${n}" width="1200" height="800"><figcaption>${esc(caption)}</figcaption></figure>`
    : `<figure><img src="/img/photo${n}.jpg" alt="Photo ${n}" width="1200" height="800"><figcaption>${esc(caption)}</figcaption></figure>`;
const jsonLd = (b: { title: string; author: string; date: string; site: string }, type = 'NewsArticle') =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': type, headline: b.title, author: [{ '@type': 'Person', name: b.author }], datePublished: `${b.date}T08:00:00Z`, publisher: { '@type': 'Organization', name: b.site } })}</script>`;
const og = (b: { title: string; site: string; date: string; author: string }) =>
  `<meta property="og:title" content="${esc(b.title)}">\n<meta property="og:site_name" content="${esc(b.site)}">\n<meta property="article:published_time" content="${b.date}T08:00:00Z">\n<meta name="author" content="${esc(b.author)}">`;

type Layout = (b: Body) => {
  html: string;
  boilerplate: string[];
  minImages: number;
  minTables?: number;
  noDate?: boolean;
  noByline?: boolean;
};

const LAYOUTS: Record<string, Layout> = {
  news(b) {
    return {
      html: doc(
        b,
        jsonLd(b),
        `${siteHeader(b.site)}
<main id="main"><div class="layout"><article class="story">
<header class="story-header"><h1>${esc(b.title)}</h1><p class="byline">By <a rel="author" href="/authors/x">${esc(b.author)}</a> · <time datetime="${b.date}T08:00:00Z">${human(b.date)}</time></p></header>
${shareBar}
${figure(1, 'The scene in the early morning.')}
<div class="story-body">${psSplit(b, adSlot)}</div>
${related}
</article>${mostRead}</div></main>${footer}`,
      ),
      boilerplate: [BP.ad, BP.share, BP.related, BP.mostRead, BP.footer, BP.menu],
      minImages: 1,
    };
  },
  blog(b) {
    return {
      html: doc(
        b,
        og(b),
        `<div id="page" class="site">${siteHeader(b.site)}
<div id="content" class="site-content"><div id="primary" class="content-area"><main id="main" class="site-main">
<article id="post-42" class="post-42 post type-post status-publish hentry"><header class="entry-header"><h1 class="entry-title">${esc(b.title)}</h1>
<div class="entry-meta"><span class="posted-on">Posted on <time class="entry-date published" datetime="${b.date}T08:00:00+00:00">${human(b.date)}</time></span> <span class="byline">by <span class="author vcard"><a class="url fn n" rel="author" href="/author/a">${esc(b.author)}</a></span></span></div></header>
<div class="entry-content">${ps(b)}</div>
<footer class="entry-footer"><span class="cat-links">Posted in <a href="/c/stories">Stories</a></span></footer></article>
${comments()}
</main></div>
<aside id="secondary" class="widget-area"><section class="widget"><h2 class="widget-title">${BP.newsletter}</h2><form><input type="email"><button>Subscribe</button></form></section></aside>
</div>${footer}</div>`,
      ),
      boilerplate: [BP.comment, BP.signin, BP.newsletter, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  divs(b) {
    return {
      html: doc(
        b,
        og(b),
        `<div class="a1x"><div class="t9 nav-top"><a href="/">${esc(b.site)}</a><div class="u7">${BP.menu}</div></div>
<div class="c3k"><div class="c3k-inner"><div class="hd2"><h1 class="pw-post-title">${esc(b.title)}</h1><div class="m4"><a href="/@author" class="ds">${esc(b.author)}</a><span class="z8">6 min read · ${human(b.date)}</span></div></div>
<div class="clap-bar"><button>Clap</button><span>${BP.share}</span></div>
<div class="body-x">${b.paragraphs.map((p) => `<div class="pp"><p class="pw-post-body-paragraph">${esc(p)}</p></div>`).join('')}</div>
<div class="sx"><div class="more-from"><h3>${BP.related}</h3>${[1, 2, 3].map((i) => `<div class="card"><a href="/p/${i}">Recommended post ${i}</a></div>`).join('')}</div></div>
</div></div></div>`,
      ),
      boilerplate: [BP.related, BP.menu],
      minImages: 0,
      noDate: false,
    };
  },
  longform(b) {
    const inserts = b.paragraphs.map((p, i) =>
      i === 1
        ? `${figure(2, 'Passengers boarding at dusk.', true)}\n<p>${esc(p)}</p>`
        : i === 3
          ? `<blockquote class="pullquote"><p>${esc(b.paragraphs[2]!.split('.')[0]!)}.</p></blockquote>\n<p>${esc(p)}</p>`
          : i === 4
            ? `${figure(3, 'A view from the window.', true)}\n<p>${esc(p)}</p>`
            : `<p>${esc(p)}</p>`,
    );
    return {
      html: doc(
        b,
        jsonLd(b, 'Article') + og(b),
        `${siteHeader(b.site)}<main><article><header><p class="kicker">Long read</p><h1>${esc(b.title)}</h1><p class="byline">Words by ${esc(b.author)}</p><time datetime="${b.date}">${human(b.date)}</time></header>
${figure(1, 'The opening photograph of the essay.', true)}
<section class="article-body">${inserts.join('\n')}</section>
${shareBar}</article></main>${footer}`,
      ),
      boilerplate: [BP.share, BP.footer, BP.menu],
      minImages: 3,
    };
  },
  minimal(b) {
    return {
      html: doc(
        b,
        `<meta name="author" content="${esc(b.author)}">\n<meta name="date" content="${b.date}">`,
        `<h1>${esc(b.title)}</h1>\n${ps(b)}\n<p><small>${esc(b.site)}</small></p>`,
      ),
      boilerplate: [],
      minImages: 0,
    };
  },
  magazine(b) {
    return {
      html: doc(
        b,
        jsonLd(b, 'Article'),
        `${siteHeader(b.site)}<div class="topbar promo"><a href="/subscribe">${BP.newsletter}</a></div>
<div class="grid"><div class="col-main"><div class="article-wrapper"><h1 class="headline">${esc(b.title)}</h1><div class="meta"><span class="author-name">${esc(b.author)}</span><span class="date">${human(b.date)}</span></div>
${figure(1, 'Illustration for this article.')}
<div class="article-text">${psSplit(b, `<div class="inline-related"><h4>${BP.related}</h4><a href="/r/1">Read: a story about something else</a></div>`)}</div>
<div class="tags"><a href="/t/1">#science</a><a href="/t/2">#city</a></div></div>
<div class="read-next">${[1, 2, 3, 4, 5, 6].map((i) => `<div class="teaser"><a href="/n/${i}"><img src="/img/t${i}.jpg" alt=""><h3>Next story headline ${i}</h3><p>Short teaser text for the next story.</p></a></div>`).join('')}</div></div>
<div class="col-side">${mostRead}${adSlot}</div></div>${footer}`,
      ),
      boilerplate: [BP.newsletter, BP.mostRead, BP.ad, BP.footer, BP.menu],
      minImages: 1,
    };
  },
  rtl(b) {
    return {
      html: doc(
        b,
        jsonLd(b),
        `<header role="banner"><a href="/">${esc(b.site)}</a><nav><a href="/">الرئيسية</a> <a href="/news">أخبار</a> <a href="/culture">ثقافة</a></nav></header>
<main><article><h1>${esc(b.title)}</h1><p class="author">${esc(b.author)}</p><time datetime="${b.date}">${b.date}</time>${figure(1, 'صورة من السوق')}${ps(b)}</article>
<aside class="side"><h3>الأكثر قراءة</h3><ul><li><a href="/1">خبر آخر</a></li><li><a href="/2">خبر ثالث</a></li></ul></aside></main>`,
      ),
      boilerplate: ['الأكثر قراءة'],
      minImages: 1,
    };
  },
  overlays(b) {
    return {
      html: doc(
        b,
        jsonLd(b),
        `<div id="onetrust-banner-sdk" class="cookie-banner" role="dialog" aria-label="Cookies"><p>${BP.cookie}</p><button>Accept all</button><button>Settings</button></div>
<div class="modal newsletter-modal" role="dialog"><div class="modal-content"><h2>${BP.newsletter}</h2><form><input type="email"><button>Sign up</button></form></div></div>
<div class="sticky-ad" style="position:fixed;bottom:0">${adSlot}</div>
${siteHeader(b.site)}<main><article><h1>${esc(b.title)}</h1><div class="byline">by ${esc(b.author)}, <time datetime="${b.date}">${human(b.date)}</time></div>${ps(b)}</article></main>${footer}`,
      ),
      boilerplate: [BP.cookie, BP.newsletter, BP.ad, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  microdata(b) {
    return {
      html: doc(
        b,
        `<meta property="og:title" content="${esc(b.title)}">\n<meta property="og:site_name" content="${esc(b.site)}">`,
        `${siteHeader(b.site)}<main><div itemscope itemtype="https://schema.org/Article"><h1 itemprop="headline">${esc(b.title)}</h1>
<div class="meta"><span itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">${esc(b.author)}</span></span> — <meta itemprop="datePublished" content="${b.date}"><span>${human(b.date)}</span></div>
<div itemprop="articleBody">${ps(b)}</div></div>${mostRead}</main>${footer}`,
      ),
      boilerplate: [BP.mostRead, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  amp(b) {
    return {
      html: doc(
        b,
        `${jsonLd(b, 'BlogPosting')}<link rel="canonical" href="https://example.com/${b.id}">`,
        `<header class="amp-header"><a href="/">${esc(b.site)}</a></header>
<article class="amp-article"><h1 class="amp-title">${esc(b.title)}</h1><div class="amp-byline"><address>${esc(b.author)}</address><time datetime="${b.date}">${human(b.date)}</time></div>
<figure class="amp-fig"><amp-img src="/img/photo1.jpg" width="1200" height="800" layout="responsive"><noscript><img src="/img/photo1.jpg" alt="Photo"></noscript></amp-img><figcaption>Starter on the counter.</figcaption></figure>
${ps(b)}<amp-ad width="300" height="250" type="adsense"><div fallback>${BP.ad}</div></amp-ad></article>`,
      ),
      boilerplate: [BP.ad],
      minImages: 0,
    };
  },
  comments(b) {
    return {
      html: doc(
        b,
        og(b),
        `${siteHeader(b.site)}<main><article class="post"><h1>${esc(b.title)}</h1><p class="post-meta">${human(b.date)} — ${esc(b.author)}</p><div class="post-content">${ps(b)}</div></article>
${comments(14)}</main>${footer}`,
      ),
      boilerplate: [BP.comment, BP.signin, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  related(b) {
    return {
      html: doc(
        b,
        jsonLd(b),
        `${siteHeader(b.site)}<main><article><h1>${esc(b.title)}</h1><p class="firma">${esc(b.author)} · <time datetime="${b.date}">${b.date}</time></p>${ps(b)}
<div class="continue"><a href="/next">Continue reading: the next part of this series</a></div></article>
${related}<section class="more-links"><h2>${BP.related}</h2>${Array.from({ length: 20 }, (_, i) => `<a href="/l/${i}">Link to another page number ${i}</a>`).join(' ')}</section></main>${footer}`,
      ),
      boilerplate: [BP.related, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  tables(b) {
    return {
      html: doc(
        b,
        `<meta name="author" content="${esc(b.author)}">`,
        `<table width="100%" cellpadding="0" cellspacing="0"><tr><td colspan="2" class="hdr"><font size="5">${esc(b.site)}</font> | <a href="/">Home</a> | <a href="/archive">Archive</a></td></tr>
<tr><td width="180" valign="top" class="leftnav">${Array.from({ length: 12 }, (_, i) => `<a href="/s/${i}">Section ${i}</a><br>`).join('')}</td>
<td valign="top"><h1>${esc(b.title)}</h1><p><i>by ${esc(b.author)}, ${human(b.date)}</i></p>${ps(b)}</td></tr>
<tr><td colspan="2"><small>${BP.footer}</small></td></tr></table>`,
      ),
      boilerplate: [BP.footer],
      minImages: 0,
    };
  },
  hidden(b) {
    return {
      html: doc(
        b,
        jsonLd(b),
        `${siteHeader(b.site)}<main><article><h1>${esc(b.title)}</h1><p class="byline">${esc(b.author)}</p><time datetime="${b.date}">${b.date}</time>
<div class="promo" hidden><p>${BP.newsletter}</p></div>
${psSplit(b, `<div class="paywall-teaser" aria-hidden="true"><p>${BP.signin}</p></div>`)}</article></main>${footer}`,
      ),
      boilerplate: [BP.newsletter, BP.signin, BP.footer, BP.menu],
      minImages: 0,
    };
  },
  wiki(b) {
    return {
      html: doc(
        b,
        '',
        `<div id="mw-head"><nav>${BP.menu}</nav><form role="search"><input name="search"></form></div>
<div id="content" class="mw-body"><h1 id="firstHeading">${esc(b.title)}</h1><div id="bodyContent"><div class="mw-parser-output">
<table class="infobox"><caption>${esc(b.title)}</caption><tr><th>Author</th><td>${esc(b.author)}</td></tr><tr><th>Published</th><td>${b.date}</td></tr><tr><th>Publisher</th><td>${esc(b.site)}</td></tr></table>
${b.paragraphs.map((p, i) => (i === 2 ? `<h2>History</h2>` : i === 4 ? `<h2>Impact</h2>` : '') + `<p>${esc(p)}<sup class="reference"><a href="#cite-${i}">[${i + 1}]</a></sup></p>`).join('\n')}
<h2>References</h2><ol class="references">${b.paragraphs.map((_, i) => `<li id="cite-${i}">Source document ${i + 1}, archived copy.</li>`).join('')}</ol>
<div class="navbox" role="navigation">${Array.from({ length: 30 }, (_, i) => `<a href="/wiki/${i}">Topic ${i}</a>`).join(' · ')}</div>
</div></div></div>`,
      ),
      boilerplate: [BP.menu, 'Topic 17'],
      minImages: 0,
      minTables: 1,
      noByline: true,
      noDate: true,
    };
  },
};

const fixtures: Fixture[] = [];
const article = (layout: string, bodyId: string) => {
  const b = B(bodyId);
  const l = LAYOUTS[layout]!(b);
  fixtures.push({
    file: `${String(fixtures.length + 1).padStart(2, '0')}-${layout}-${b.id}.html`,
    layout,
    html: l.html,
    expected: {
      article: true,
      title: b.title,
      byline: l.noByline ? null : b.author,
      date: l.noDate ? null : b.date,
      lang: b.lang,
      dir: b.dir ?? null,
      paragraphs: b.paragraphs,
      boilerplate: l.boilerplate,
      minImages: l.minImages,
      minTables: l.minTables ?? 0,
    },
  });
};

for (const [layout, id] of [
  ['news', 'bees'],
  ['news', 'containers'],
  ['news', 'de-forest'],
  ['blog', 'sourdough'],
  ['blog', 'bicycles'],
  ['blog', 'fr-bakery'],
  ['divs', 'opensource'],
  ['divs', 'octopus'],
  ['divs', 'es-coast'],
  ['longform', 'trains'],
  ['longform', 'birds'],
  ['longform', 'ja-tea'],
  ['minimal', 'solar'],
  ['minimal', 'libraries'],
  ['minimal', 'ru-lake'],
  ['magazine', 'libraries'],
  ['magazine', 'octopus'],
  ['rtl', 'ar-market'],
  ['overlays', 'bees'],
  ['overlays', 'trains'],
  ['microdata', 'solar'],
  ['microdata', 'birds'],
  ['amp', 'sourdough'],
  ['comments', 'bicycles'],
  ['related', 'es-coast'],
  ['tables', 'opensource'],
  ['hidden', 'fr-bakery'],
  ['hidden', 'ru-lake'],
  ['wiki', 'containers'],
] as const)
  article(layout, id);

// Docs page with code and a parameter table.
{
  const t = TUTORIAL;
  const html = doc(
    t,
    `${og({ ...t })}`,
    `<header class="docs-header" role="banner"><a href="/">${t.site}</a><input type="search" placeholder="Search docs"></header>
<div class="docs-layout"><nav class="docs-sidebar">${Array.from({ length: 25 }, (_, i) => `<a href="/docs/${i}">Guide chapter ${i}</a>`).join('')}</nav>
<main class="docs-content"><h1>${esc(t.title)}</h1><p class="docs-meta">Last updated ${human(t.date)} by ${t.author}</p>
${t.intro.map((p) => `<p>${esc(p)}</p>`).join('\n')}<pre><code class="language-python">${esc(t.code)}</code></pre>
${t.middle.map((p) => `<p>${esc(p)}</p>`).join('\n')}<h2>Reader options</h2><table><thead><tr>${t.table[0]!.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.table
      .slice(1)
      .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>
${t.outro.map((p) => `<p>${esc(p)}</p>`).join('\n')}<div class="edit-page"><a href="/edit">Edit this page on the repository</a></div></main>
<aside class="toc" role="complementary"><h4>On this page</h4><a href="#a">Streaming</a><a href="#b">Options</a></aside></div>`,
  );
  fixtures.push({
    file: `${String(fixtures.length + 1).padStart(2, '0')}-docs-csv.html`,
    layout: 'docs',
    html,
    expected: {
      article: true,
      title: t.title,
      byline: t.author,
      date: t.date,
      lang: 'en',
      dir: null,
      paragraphs: [...t.intro, ...t.middle, ...t.outro],
      boilerplate: ['Guide chapter 12', 'On this page', 'Edit this page on the repository'],
      minImages: 0,
      minTables: 1,
      mustContain: ['csv.DictReader(f)', 'The character that separates fields'],
    },
  });
}
// Recipe with JSON-LD Recipe.
{
  const r = RECIPE;
  const ld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', name: r.title, headline: r.title, author: { '@type': 'Person', name: r.author }, datePublished: r.date, recipeIngredient: r.ingredients })}</script>`;
  const html = doc(
    r,
    ld,
    `${siteHeader(r.site)}<div class="cookie-notice" role="dialog"><p>${BP.cookie}</p><button>OK</button></div>
<main><article class="recipe-post"><h1>${esc(r.title)}</h1><div class="post-meta">By ${esc(r.author)} | <time datetime="${r.date}">${human(r.date)}</time></div><a class="jump-to-recipe" href="#recipe">Jump to Recipe</a>
${figure(1, 'The finished soup with bread.')}${r.intro.map((p) => `<p>${esc(p)}</p>`).join('\n')}${adSlot}
<div id="recipe" class="recipe-card"><h2>Ingredients</h2><ul class="ingredients">${r.ingredients.map((i) => `<li>${esc(i)}</li>`).join('')}</ul><h2>Method</h2><ol class="instructions">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div></article>
${comments(6)}</main>${footer}`,
  );
  fixtures.push({
    file: `${String(fixtures.length + 1).padStart(2, '0')}-recipe-soup.html`,
    layout: 'recipe',
    html,
    expected: {
      article: true,
      title: r.title,
      byline: r.author,
      date: r.date,
      lang: 'en',
      dir: null,
      paragraphs: [...r.intro, ...r.steps],
      boilerplate: [BP.cookie, BP.ad, BP.comment, BP.footer, BP.menu],
      minImages: 1,
      minTables: 0,
      mustContain: ['2 red peppers, deseeded and quartered'],
    },
  });
}
// Report with a data table.
{
  const r = REPORT;
  const html = doc(
    r,
    `${jsonLd({ ...r }, 'Report')}`,
    `${siteHeader(r.site)}<main><article><h1>${esc(r.title)}</h1><p>Published ${human(r.date)} by the ${esc(r.author)}</p>
${r.intro.map((p) => `<p>${esc(p)}</p>`).join('\n')}<table class="data"><caption>Annual mean values by station</caption><thead><tr>${r.table[0]!.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.table
      .slice(1)
      .map(
        (row) =>
          `<tr>${row.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`,
      )
      .join('')}</tbody></table>
${r.outro.map((p) => `<p>${esc(p)}</p>`).join('\n')}</article></main>${footer}`,
  );
  fixtures.push({
    file: `${String(fixtures.length + 1).padStart(2, '0')}-report-water.html`,
    layout: 'report',
    html,
    expected: {
      article: true,
      title: r.title,
      byline: r.author,
      date: r.date,
      lang: 'en',
      dir: null,
      paragraphs: [...r.intro, ...r.outro],
      boilerplate: [BP.footer, BP.menu],
      minImages: 0,
      minTables: 1,
      mustContain: ['Annual mean values by station', 'C — Treatment works'],
    },
  });
}

// Pages that are not articles.
const negative = (name: string, title: string, body: string) =>
  fixtures.push({
    file: `${String(fixtures.length + 1).padStart(2, '0')}-not-article-${name}.html`,
    layout: 'negative',
    html: doc({ lang: 'en', title }, '', body),
    expected: { article: false },
  });
negative(
  'home',
  'Example News — Home',
  `${siteHeader('Example News')}<main>${Array.from({ length: 24 }, (_, i) => `<div class="card"><a href="/story/${i}"><img src="/img/t${i}.jpg" alt=""><h3>Headline of story ${i} on the front page</h3></a><p>Two-line teaser for story ${i}.</p></div>`).join('')}</main>${footer}`,
);
negative(
  'search',
  'Search results',
  `<form role="search"><input name="q" value="bees"></form><ol class="results">${Array.from({ length: 15 }, (_, i) => `<li><a href="https://site${i}.example/page"><h3>Result ${i} about bees and beekeeping</h3></a><span>https://site${i}.example/page</span><p>A short snippet from result ${i}.</p></li>`).join('')}</ol>`,
);
negative(
  'login',
  'Sign in',
  `<main class="login"><h1>Sign in</h1><form><label>Email <input type="email"></label><label>Password <input type="password"></label><button>Sign in</button></form><p><a href="/forgot">Forgot your password?</a></p></main>`,
);
negative(
  'shop',
  'Bicycle parts — Shop',
  `${siteHeader('Spoke Shop')}<main><h1>Bicycle parts</h1><div class="grid">${Array.from({ length: 20 }, (_, i) => `<div class="product"><a href="/p/${i}"><img src="/img/p${i}.jpg" alt=""><h4>Part number ${i}</h4></a><span class="price">€${10 + i}.99</span><button>Add to cart</button></div>`).join('')}</div></main>${footer}`,
);
negative(
  'video',
  'Watch: a short clip',
  `${siteHeader('Clips')}<main><h1>A short clip</h1><video src="/v.mp4" controls></video><p>12,402 views</p><div class="up-next">${Array.from({ length: 8 }, (_, i) => `<a href="/v/${i}">Up next ${i}</a>`).join('')}</div></main>`,
);
negative(
  '404',
  'Page not found',
  `${siteHeader('Example News')}<main><h1>Page not found</h1><p>Sorry, we could not find that page.</p><p><a href="/">Go to the home page</a></p></main>${footer}`,
);

const dir = new URL('./pages/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const f of fixtures) writeFileSync(new URL(f.file, dir), f.html);
writeFileSync(
  new URL('./expected.json', import.meta.url),
  JSON.stringify(
    Object.fromEntries(fixtures.map((f) => [f.file, { layout: f.layout, ...f.expected }])),
    null,
    2,
  ) + '\n',
);
console.log(
  `${fixtures.filter((f) => f.expected.article).length} articles, ${fixtures.filter((f) => !f.expected.article).length} other pages`,
);
