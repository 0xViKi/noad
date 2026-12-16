import { DOMParser } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { marksPaywall } from './content/overlays.ts';

const doc = (head: string) =>
  new DOMParser().parseFromString(
    `<!doctype html><html><head>${head}</head><body></body></html>`,
    'text/html',
  ) as unknown as Document;
const ld = (json: string) => `<script type="application/ld+json">${json}</script>`;

describe('marksPaywall', () => {
  it('finds isAccessibleForFree false, as a value or a string, also nested and in @graph', () => {
    expect(marksPaywall(doc(ld('{"@type":"NewsArticle","isAccessibleForFree":false}')))).toBe(true);
    expect(marksPaywall(doc(ld('{"isAccessibleForFree":"False"}')))).toBe(true);
    expect(
      marksPaywall(doc(ld('{"@graph":[{"@type":"WebPage"},{"hasPart":{"isAccessibleForFree":"false"}}]}'))),
    ).toBe(true);
  });
  it('ignores free pages, invalid JSON and other script types', () => {
    expect(marksPaywall(doc(ld('{"isAccessibleForFree":true}')))).toBe(false);
    expect(marksPaywall(doc(ld('{"isAccessibleForFree": false')))).toBe(false);
    expect(marksPaywall(doc('<script>var x = {"isAccessibleForFree": false}</script>'))).toBe(false);
    expect(marksPaywall(doc(''))).toBe(false);
  });
});
