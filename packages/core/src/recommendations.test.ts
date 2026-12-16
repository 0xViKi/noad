import { describe, expect, it, vi } from 'vitest';
import { COOKIE_LIST, REGIONAL_LISTS } from '@noad/catalog';
import { RECOMMEND_CONSENT_MIN } from '@noad/shared-types';
import { RECOMMENDATIONS_KEY, RecommendationService } from './recommendations.ts';

function store(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    get: (key: string) => Promise.resolve(key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: (items: Record<string, unknown>) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
    remove: (key: string) => {
      delete data[key];
      return Promise.resolve();
    },
  };
}

const on = { enabled: true, cookieListInUse: false, customUrls: [] as string[] };

describe('RecommendationService', () => {
  it('suggests nothing while off, and nothing before the counts are enough', async () => {
    const r = new RecommendationService(store());
    expect(await r.view({ ...on, enabled: false })).toMatchObject({ enabled: false, items: [] });
    for (let i = 0; i < RECOMMEND_CONSENT_MIN - 1; i++) await r.observe({ consent: true, lang: 'de' });
    expect((await r.view(on)).items).toEqual([]);
  });

  it('suggests the cookie list and regional lists, skips what is in use or subscribed', async () => {
    vi.useFakeTimers();
    const s = store();
    const r = new RecommendationService(s);
    for (let i = 0; i < 12; i++) await r.observe({ consent: true, lang: 'de' });
    for (let i = 0; i < 12; i++) await r.observe({ lang: 'en' });
    for (let i = 0; i < 12; i++) await r.observe({ lang: 'ko' });
    await r.observe({ lang: 'fr' });
    const v = await r.view(on);
    expect(v).toMatchObject({ pages: 37, consentPages: 12, noListFor: ['ko'] });
    expect(v.languages[0]).toEqual({ lang: 'de', pages: 12 });
    expect(v.items.map((i) => i.id)).toEqual(['cookies', 'adguard-german']);
    expect(v.items[1]!.reason).toContain('"de"');
    expect((await r.view({ ...on, cookieListInUse: true })).items.map((i) => i.id)).toEqual([
      'adguard-german',
    ]);
    const german = REGIONAL_LISTS.find((l) => l.id === 'adguard-german')!;
    expect((await r.view({ ...on, customUrls: [german.url, COOKIE_LIST.url] })).items).toEqual([]);

    // Counts only, saved after a short delay; clear deletes them.
    await vi.advanceTimersByTimeAsync(1500);
    expect(s.data[RECOMMENDATIONS_KEY]).toEqual({
      pages: 37,
      consent: 12,
      languages: { de: 12, en: 12, ko: 12, fr: 1 },
    });
    await r.clear();
    expect(s.data[RECOMMENDATIONS_KEY]).toBeUndefined();
    expect((await r.view(on)).pages).toBe(0);
    vi.useRealTimers();
  });

  it('drops damaged stored counts', async () => {
    const r = new RecommendationService(
      store({ [RECOMMENDATIONS_KEY]: { pages: -1, consent: 'x', languages: {} } }),
    );
    expect((await r.view(on)).pages).toBe(0);
    const r2 = new RecommendationService(
      store({ [RECOMMENDATIONS_KEY]: { pages: 3, consent: 1, languages: { de: 2, 'bad key': 1, fr: 1.5 } } }),
    );
    expect((await r2.view(on)).languages).toEqual([{ lang: 'de', pages: 2 }]);
  });

  it('every suggested list is on a host the bundled lists use (no new permission)', async () => {
    const { CATALOG } = await import('@noad/catalog');
    const hosts = new Set(CATALOG.map((e) => new URL(e.url).origin));
    for (const l of [COOKIE_LIST, ...REGIONAL_LISTS]) expect(hosts.has(new URL(l.url).origin)).toBe(true);
  });
});
