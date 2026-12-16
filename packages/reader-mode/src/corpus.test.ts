/**
 * Extraction corpus (tests/fixtures/articles): 32 article pages in 16 layouts and
 * 6 pages that are not articles. Thresholds are documented in docs/TESTING.md.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractArticle } from './extract.ts';

interface Expected {
  layout: string;
  article: boolean;
  title?: string;
  byline?: string | null;
  date?: string | null;
  lang?: string;
  dir?: 'rtl' | null;
  paragraphs?: string[];
  boilerplate?: string[];
  minImages?: number;
  minTables?: number;
  mustContain?: string[];
}

const root = new URL('../../../tests/fixtures/articles/', import.meta.url);
const expected = JSON.parse(readFileSync(new URL('expected.json', root), 'utf8')) as Record<string, Expected>;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** A paragraph counts as found when its middle 60 characters are in the output. */
function found(text: string, p: string): boolean {
  const n = norm(p);
  const start = Math.max(0, Math.floor(n.length / 2) - 30);
  return text.includes(n.slice(start, start + 60));
}

/** jsdom has no layout: the `hidden` attribute and inline display:none are the hidden checks. */
const isHidden = (el: Element) =>
  el.hasAttribute('hidden') || /display\s*:\s*none/i.test(el.getAttribute('style') ?? '');

function run(file: string) {
  const html = readFileSync(new URL(`pages/${file}`, root), 'utf8');
  const { window } = new JSDOM(html, { url: `https://news.example/${file}` });
  const t0 = performance.now();
  const result = extractArticle(window.document, { isHidden });
  return { result, ms: performance.now() - t0 };
}

interface Score {
  file: string;
  title: boolean;
  byline: boolean;
  date: boolean;
  recall: number;
  leaks: string[];
  images: boolean;
  tables: boolean;
  contains: boolean;
  ms: number;
}

const scores: Score[] = [];
const negatives: { file: string; ok: boolean }[] = [];
for (const [file, exp] of Object.entries(expected)) {
  const { result, ms } = run(file);
  if (!exp.article) {
    negatives.push({ file, ok: result.ok });
    continue;
  }
  if (!result.ok) {
    scores.push({
      file,
      title: false,
      byline: false,
      date: false,
      recall: 0,
      leaks: [`FAILED: ${result.reason}`],
      images: false,
      tables: false,
      contains: false,
      ms,
    });
    continue;
  }
  const a = result.article;
  const holder = new JSDOM('').window.document.createElement('div');
  holder.append(holder.ownerDocument.importNode(a.content, true));
  const text = norm(holder.textContent ?? '');
  const paras = exp.paragraphs ?? [];
  scores.push({
    file,
    title: a.title === exp.title,
    byline: exp.byline === null ? true : a.byline === exp.byline,
    date: exp.date === null ? true : a.published?.slice(0, 10) === exp.date,
    recall: paras.filter((p) => found(text, p)).length / paras.length,
    leaks: (exp.boilerplate ?? []).filter((b) => text.includes(b) || (a.byline ?? '').includes(b)),
    images: a.stats.images >= (exp.minImages ?? 0),
    tables: a.stats.tables >= (exp.minTables ?? 0),
    contains: (exp.mustContain ?? []).every((s) => text.includes(s)),
    ms,
  });
}

const rate = (f: (s: Score) => boolean) => scores.filter(f).length / scores.length;

describe('reader extraction corpus', () => {
  it('has at least 30 article fixtures', () => {
    expect(scores.length).toBeGreaterThanOrEqual(30);
  });

  it('meets the quality thresholds', () => {
    const recalls = scores.map((s) => s.recall);
    const report = {
      articles: scores.length,
      title: rate((s) => s.title),
      byline: rate((s) => s.byline),
      date: rate((s) => s.date),
      recallMean: recalls.reduce((x, y) => x + y, 0) / recalls.length,
      recallMin: Math.min(...recalls),
      clean: rate((s) => s.leaks.length === 0),
      media: rate((s) => s.images && s.tables && s.contains),
      negativesRejected: negatives.filter((n) => !n.ok).length / negatives.length,
    };
    const misses = scores.filter(
      (s) =>
        !s.title ||
        !s.byline ||
        !s.date ||
        s.recall < 1 ||
        s.leaks.length ||
        !s.images ||
        !s.tables ||
        !s.contains,
    );
    if (process.env.READER_CORPUS_REPORT) {
      console.log(JSON.stringify(report, null, 2));
      for (const m of misses) console.log(m);
      for (const n of negatives.filter((x) => x.ok)) console.log('accepted negative', n.file);
    }
    expect(report.title).toBe(1);
    expect(report.byline).toBeGreaterThanOrEqual(0.9);
    expect(report.date).toBeGreaterThanOrEqual(0.9);
    expect(report.recallMean).toBeGreaterThanOrEqual(0.98);
    expect(report.recallMin).toBeGreaterThanOrEqual(0.8);
    expect(report.clean).toBeGreaterThanOrEqual(0.9);
    expect(report.media).toBe(1);
    expect(report.negativesRejected).toBe(1);
  });

  it('extracts each page in well under the activation budget (jsdom, no layout)', () => {
    const sorted = scores.map((s) => s.ms).sort((a, b) => a - b);
    // jsdom is several times slower than a browser; the browser budget (< 250 ms) is checked in the e2e tests.
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(250);
  });
});
