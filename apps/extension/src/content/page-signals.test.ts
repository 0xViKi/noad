import { DOMParser } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { hasConsentBanner, pageLanguage } from './page-signals.ts';

const doc = (html: string, lang?: string) =>
  new DOMParser().parseFromString(
    `<!doctype html><html${lang === undefined ? '' : ` lang="${lang}"`}><body>${html}</body></html>`,
    'text/html',
  ) as unknown as Document;

describe('page signals for recommendations', () => {
  it('finds common consent banners only', () => {
    expect(hasConsentBanner(doc('<div id="onetrust-banner-sdk"></div>'))).toBe(true);
    expect(hasConsentBanner(doc('<div class="fc-consent-root"></div>'))).toBe(true);
    expect(hasConsentBanner(doc('<div id="cookies">We use cookies</div>'))).toBe(false);
  });

  it('reads the primary language subtag', () => {
    expect(pageLanguage(doc('', 'de-AT'))).toBe('de');
    expect(pageLanguage(doc('', ' PT_br '))).toBe('pt');
    expect(pageLanguage(doc('', ''))).toBeUndefined();
    expect(pageLanguage(doc('', 'x-klingon'))).toBeUndefined();
    expect(pageLanguage(doc(''))).toBeUndefined();
  });
});
