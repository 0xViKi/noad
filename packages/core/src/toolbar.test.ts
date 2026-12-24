import { describe, expect, it } from 'vitest';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { defaultConfig } from '@noad/shared-types';
import { offForText } from './background.ts';
import { badgeCount, PAUSED_BADGE, Toolbar } from './toolbar.ts';

function setup() {
  const calls: { fn: string; details: Record<string, unknown> }[] = [];
  const rec =
    (fn: string) =>
    (details: Record<string, unknown>): Promise<void> => {
      calls.push({ fn, details });
      return Promise.resolve();
    };
  const api = createFakeApi({
    extra: {
      action: {
        setBadgeText: rec('text'),
        setBadgeBackgroundColor: rec('color'),
        setBadgeTextColor: rec('textColor'),
        setIcon: rec('icon'),
      },
    },
  });
  return { toolbar: new Toolbar(api), calls };
}

describe('Toolbar', () => {
  const config = (
    patch: Partial<ReturnType<typeof defaultConfig>['protection']> = {},
    accent = 'magenta',
  ) => {
    const c = defaultConfig();
    return { ...c, ui: { ...c.ui, accent: accent as 'magenta' }, protection: { ...c.protection, ...patch } };
  };

  it('shows the count in the accent colour', () => {
    const { toolbar } = setup();
    toolbar.setConfig(config({}, 'cyan'));
    toolbar.onCommitted(1, 'https://news.example/a');
    toolbar.setCount(1, 14);
    expect(toolbar.badgeFor(1)).toEqual({ text: '14', color: '#00e5ff', textColor: '#07080d' });
  });

  it("shows a pause sign in the accent's opposite colour where NoAd is paused", () => {
    const { toolbar } = setup();
    toolbar.setConfig(config({ pausedSites: ['news.example'] }));
    toolbar.onCommitted(1, 'https://www.news.example/a');
    toolbar.setCount(1, 3);
    expect(toolbar.badgeFor(1)).toMatchObject({ text: PAUSED_BADGE, color: '#3dff9a' });
  });

  it('shows no number and a grey icon while NoAd is off on all sites', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config());
    toolbar.setConfig(config({ enabled: false }));
    toolbar.setCount(2, 9);
    expect(toolbar.badgeFor(2)?.text).toBe('');
    const icons = calls
      .filter((c) => c.fn === 'icon')
      .map((c) => (c.details['path'] as Record<string, string>)['16']);
    expect(icons).toEqual(['icons/16.png', 'icons/off-16.png']);
  });

  it('repaints known tabs when settings change', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config());
    toolbar.onCommitted(5, 'https://a.example/');
    calls.length = 0;
    toolbar.setConfig(config({ pausedSites: ['a.example'] }));
    expect(calls).toContainEqual({ fn: 'text', details: { tabId: 5, text: PAUSED_BADGE } });
  });
});

describe('badge text and off-for text', () => {
  it('formats counts', () => {
    expect([badgeCount(0), badgeCount(7), badgeCount(1000)]).toEqual(['', '7', '999+']);
  });
  it('says how long NoAd stays off', () => {
    expect([offForText(15), offForText(60), offForText(120), offForText('restart')]).toEqual([
      'for 15 minutes',
      'for 1 hour',
      'for 2 hours',
      'until the browser restarts',
    ]);
  });
});
