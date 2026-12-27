import { describe, expect, it } from 'vitest';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { existsSync, readFileSync } from 'node:fs';
import { ACCENT_COLOURS, PAUSED_ACCENT, defaultConfig } from '@noad/shared-types';
import { offForText } from './background.ts';
import { badgeCount, iconFor, pausedIconFor, Toolbar } from './toolbar.ts';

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

  it('skips pages without a tab (prerendered pages have tab id -1)', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config());
    const before = calls.length;
    toolbar.onCommitted(-1, 'https://news.example/a');
    toolbar.setCount(-1, 4);
    expect(calls.length).toBe(before);
  });

  it('shows a red "!" on a tab with a blocked page, until it is dealt with', () => {
    const { toolbar } = setup();
    toolbar.setConfig(config({}, 'cyan'));
    toolbar.setCount(1, 4);
    toolbar.setAlert(1, true);
    expect(toolbar.badgeFor(1)).toEqual({ text: '!', color: '#d10f35', textColor: '#ffffff' });
    expect(toolbar.badgeFor(2)?.text).toBe('');
    toolbar.setAlert(1, false);
    expect(toolbar.badgeFor(1)?.text).toBe('4');
  });

  it('shows the count in the accent colour', () => {
    const { toolbar } = setup();
    toolbar.setConfig(config({}, 'cyan'));
    toolbar.onCommitted(1, 'https://news.example/a');
    toolbar.setCount(1, 14);
    expect(toolbar.badgeFor(1)).toEqual({ text: '14', color: '#00e5ff', textColor: '#07080d' });
  });

  it('shows the paused icon and no number where NoAd is paused, and the plain icon again after', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config({ pausedSites: ['news.example'] }));
    toolbar.onCommitted(1, 'https://www.news.example/a');
    toolbar.setCount(1, 3);
    expect(toolbar.badgeFor(1)).toMatchObject({ text: '', color: '#3dff9a' });
    const tabIcons = () =>
      calls
        .filter((c) => c.fn === 'icon' && c.details['tabId'] === 1)
        .map((c) => (c.details['path'] as Record<string, string>)['16']);
    // One call, not one per count change.
    expect(tabIcons()).toEqual([pausedIconFor('magenta')['16']]);
    expect(pausedIconFor('magenta')['16']).toBe('icons/magenta/paused-16.png');
    toolbar.onCommitted(1, 'https://other.example/');
    expect(tabIcons()).toEqual(['icons/magenta/paused-16.png', 'icons/magenta/16.png']);
    // A new page on a paused site sets the paused icon again (Firefox clears it).
    toolbar.onCommitted(1, 'https://news.example/b');
    toolbar.onCommitted(1, 'https://news.example/c');
    expect(tabIcons()).toEqual([
      'icons/magenta/paused-16.png',
      'icons/magenta/16.png',
      'icons/magenta/paused-16.png',
      'icons/magenta/paused-16.png',
    ]);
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
    expect(icons).toEqual(['icons/magenta/16.png', 'icons/off-16.png']);
  });

  it('shows the icon in the accent colour and changes it with the accent', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config({}, 'lime'));
    toolbar.setConfig(config({}, 'lime'));
    toolbar.setConfig(config({}, 'cyan'));
    const icons = calls
      .filter((c) => c.fn === 'icon')
      .map((c) => (c.details['path'] as Record<string, string>)['32']);
    expect(icons).toEqual(['icons/lime/32.png', 'icons/cyan/32.png']);
  });

  it('follows the theme: a white icon in the light theme, and in System when a page says so', async () => {
    const { toolbar, calls } = setup();
    const themed = (theme: 'light' | 'dark' | 'system') => {
      const c = config({ pausedSites: ['news.example'] });
      return { ...c, ui: { ...c.ui, theme } };
    };
    const last = (tabId?: number) =>
      (
        calls.filter((c) => c.fn === 'icon' && c.details['tabId'] === tabId).at(-1)?.details[
          'path'
        ] as Record<string, string>
      )['16'];
    toolbar.setConfig(themed('light'));
    toolbar.onCommitted(1, 'https://news.example/');
    expect([last(), last(1)]).toEqual(['icons/magenta/light-16.png', 'icons/magenta/light-paused-16.png']);
    // System: dark until a NoAd page reports the system's setting.
    toolbar.setConfig(themed('system'));
    expect([last(), last(1)]).toEqual(['icons/magenta/16.png', 'icons/magenta/paused-16.png']);
    await toolbar.setSystemDark(false);
    expect([last(), last(1)]).toEqual(['icons/magenta/light-16.png', 'icons/magenta/light-paused-16.png']);
    toolbar.setConfig(themed('dark'));
    expect(last()).toBe('icons/magenta/16.png');
  });

  it('has an icon set for every accent, rendered in its fill colour', () => {
    const script = readFileSync(new URL('../../../scripts/render-icons.mjs', import.meta.url), 'utf8');
    for (const [name, c] of Object.entries(ACCENT_COLOURS)) {
      expect(script).toContain(`${name}: '${c.fill}'`);
      expect(script).toContain(`${name}: '${PAUSED_ACCENT[name as 'lime']}'`);
      for (const size of ['16', '32', '48', '128'])
        for (const set of [iconFor, pausedIconFor])
          for (const light of [false, true])
            expect(
              existsSync(
                new URL(
                  `../../../apps/extension/public/${set(name as 'lime', light)[size]}`,
                  import.meta.url,
                ),
              ),
            ).toBe(true);
    }
  });

  it('repaints known tabs when settings change', () => {
    const { toolbar, calls } = setup();
    toolbar.setConfig(config());
    toolbar.onCommitted(5, 'https://a.example/');
    calls.length = 0;
    toolbar.setConfig(config({ pausedSites: ['a.example'] }));
    expect(calls).toContainEqual({ fn: 'text', details: { tabId: 5, text: '' } });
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
