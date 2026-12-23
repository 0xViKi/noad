import { describe, expect, it } from 'vitest';
import { defaultSitePolicy } from '@noad/shared-types';
import { cleanLink, pauseSuffix, settingsSummary, versusAverage } from './popup-logic.ts';

describe('popup helpers', () => {
  it('cleans tracking parameters out of a page address and names them', () => {
    expect(cleanLink('https://news.test/a?utm_source=x&id=3&fbclid=y#top')).toEqual({
      url: 'https://news.test/a?id=3#top',
      removed: ['utm_source', 'fbclid'],
    });
    expect(cleanLink('https://news.test/a?utm_medium=m')).toEqual({
      url: 'https://news.test/a',
      removed: ['utm_medium'],
    });
    expect(cleanLink('https://news.test/a?q=1')).toEqual({ url: 'https://news.test/a?q=1', removed: [] });
  });

  it('words the pause length for the Undo bar', () => {
    expect(pauseSuffix(undefined)).toBe('');
    expect(pauseSuffix(60)).toBe(' for 1 hour');
    expect(pauseSuffix(15)).toBe(' for 15 minutes');
    expect(pauseSuffix(24 * 60)).toBe(' for 24 hours');
    expect(pauseSuffix(7)).toBe(' for 7 min');
  });

  it('compares today with the average of the six days before', () => {
    const days = (n: number[]) => n.map((blocked, i) => ({ date: `2026-12-${10 + i}`, blocked }));
    expect(versusAverage(days([100, 100, 100, 100, 100, 100, 150]))).toBe(50);
    expect(versusAverage(days([200, 200, 200, 200, 200, 200, 100]))).toBe(-50);
    expect(versusAverage(days([0, 0, 0, 0, 0, 0, 5]))).toBeNull();
    expect(versusAverage(days([5]))).toBeNull();
  });

  it('sums up a site’s settings in a few words', () => {
    const p = defaultSitePolicy('news.test');
    expect(settingsSummary(p, undefined)).toBe('defaults · no profile');
    expect(settingsSummary({ ...p, scripts: true, frames: true }, undefined)).toBe('2 blocking · no profile');
    expect(settingsSummary({ ...p, cosmetic: false }, undefined)).toBe('cosmetic off · no profile');
    const profile = { id: 'x', name: 'Strict', settings: { thirdParty: true } } as never;
    expect(settingsSummary(p, profile)).toBe('1 blocking · profile Strict');
  });
});
