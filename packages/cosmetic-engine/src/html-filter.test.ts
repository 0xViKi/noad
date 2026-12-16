import { DOMParser } from 'linkedom';
import { parseCosmeticFilter } from '@noad/rule-parser';
import type { CosmeticRule } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { adGuardHtmlToSelector, compileBundle, parseHtmlFilter } from './bundle.ts';
import { CosmeticIndex } from './cosmetic-index.ts';
import { filterHtml } from './html-filter.ts';

const parse = (h: string) => new DOMParser().parseFromString(h, 'text/html') as unknown as Document;

function rules(...lines: string[]): CosmeticRule[] {
  return lines.map((l, i) => {
    const r = parseCosmeticFilter(l, { listId: 't', line: i + 1, layer: 'subscription' });
    if (!r?.rule) throw new Error(`not a cosmetic rule: ${l}`);
    return r.rule;
  });
}

const PAGE = `<!DOCTYPE html><html><head><title>t</title>
<script>window.adblockDetector = 1</script><script>window.app = 1</script></head>
<body><div class="ad">ad</div><p>text</p></body></html>`;

describe('HTML filters', () => {
  it('compiles uBO and AdGuard forms, and refuses what needs a rendered page', () => {
    expect(parseHtmlFilter('script:has-text(adblock)').ok).toBe(true);
    expect(parseHtmlFilter('div:matches-css(display: block)')).toMatchObject({ ok: false });
    expect(parseHtmlFilter('div:style(color: red)')).toMatchObject({
      ok: false,
      reason: 'action in HTML filter',
    });
    expect(adGuardHtmlToSelector('script[tag-content="adblock"][src="x.js"]')).toBe(
      'script[src*="x.js"]:has-text(adblock)',
    );
    expect(adGuardHtmlToSelector('div[wildcard="*ad*"]')).toEqual({ reason: 'AdGuard HTML wildcard' });

    const b = compileBundle(
      't',
      rules(
        'a.com##^script:has-text(adblockDetector)',
        'a.com$$div[class="ad"]',
        'a.com##^div:matches-path(/x)',
        'b.a.com#@#^script:has-text(adblockDetector)',
      ),
      [],
    );
    expect(b.entries.filter((e) => e.k === 'html').map((e) => e.key)).toEqual([
      'script:has-text(adblockDetector)',
      'div[class*="ad"]',
      'script:has-text(adblockDetector)',
    ]);
    expect(b.dropped).toEqual({ ':matches-path() in HTML filter': 1 });

    const ix = new CosmeticIndex([b]);
    expect(ix.html('https://a.com/', 'a.com').map((f) => f.key)).toEqual([
      'script:has-text(adblockDetector)',
      'div[class*="ad"]',
    ]);
    // The exception on the subdomain, and other sites.
    expect(ix.html('https://b.a.com/', 'b.a.com').map((f) => f.key)).toEqual(['div[class*="ad"]']);
    expect(ix.html('https://c.com/', 'c.com')).toEqual([]);
  });

  it('removes matching elements and keeps the rest of the document', () => {
    const ix = new CosmeticIndex([
      compileBundle('t', rules('a.com##^script:has-text(adblockDetector)', 'a.com##^.ad'), []),
    ]);
    const r = filterHtml(PAGE, ix.html('https://a.com/', 'a.com'), parse);
    expect(r).not.toBeNull();
    expect(r!.removed).toBe(2);
    expect(r!.rules).toEqual(['script:has-text(adblockDetector)', '.ad']);
    expect(r!.html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(r!.html).not.toContain('adblockDetector');
    expect(r!.html).not.toContain('class="ad"');
    expect(r!.html).toContain('window.app = 1');
    expect(r!.html).toContain('<p>text</p>');
  });

  it('keeps the original when nothing matches, and never removes the document itself', () => {
    const f = (sel: string) => {
      const p = parseHtmlFilter(sel);
      if (!p.ok) throw new Error(p.reason);
      return { key: sel, css: p.filter.css, tasks: p.filter.tasks };
    };
    expect(filterHtml(PAGE, [f('script:has-text(nothing)')], parse)).toBeNull();
    expect(filterHtml(PAGE, [f('html'), f('body'), f('head')], parse)).toBeNull();
    expect(filterHtml(PAGE, [], parse)).toBeNull();
  });
});
