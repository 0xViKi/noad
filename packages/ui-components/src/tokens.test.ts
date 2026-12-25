import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';
import { ACCENT_COLOURS, PALETTES, PAUSED_ACCENT, type Accent, type Palette } from './tokens.ts';
import { paletteFor, resolveTheme } from './theme.ts';

const TEXT_KEYS: Array<keyof Palette> = ['text', 'muted', 'cyan', 'magenta', 'lime', 'amber', 'crimson'];
const BACKGROUNDS: Array<keyof Palette> = ['bg', 'surface', 'surface2'];

describe.each(Object.entries(PALETTES))('%s palette', (_name, palette) => {
  it.each(TEXT_KEYS.flatMap((fg) => BACKGROUNDS.map((bg) => [fg, bg] as const)))(
    '%s on %s meets WCAG AA (4.5:1)',
    (fg, bg) => {
      expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5);
    },
  );
  it('chart series stand out from the surface (3:1 for graphics)', () => {
    for (const key of ['seriesAds', 'seriesTrackers', 'seriesThreats'] as const) {
      expect(contrastRatio(palette[key], palette.surface)).toBeGreaterThanOrEqual(3);
    }
  });
  it('primary action text is legible on volt', () => {
    expect(contrastRatio(palette.onVolt, palette.volt)).toBeGreaterThanOrEqual(7);
  });
  it('borders are visible against surfaces (3:1 for non-text is not required for hairlines, but must differ)', () => {
    expect(contrastRatio(palette.line, palette.surface)).toBeGreaterThan(1.2);
  });
});

describe('accent colours', () => {
  const accents = Object.keys(ACCENT_COLOURS) as Accent[];
  it.each(accents)('%s: text on the fill meets WCAG AA (4.5:1)', (a) => {
    expect(contrastRatio(ACCENT_COLOURS[a].onFill, ACCENT_COLOURS[a].fill)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(accents.flatMap((a) => (['dark', 'light'] as const).map((t) => [a, t] as const)))(
    '%s ink in the %s theme is readable on every surface (4.5:1)',
    (a, t) => {
      const p = paletteFor(t, a);
      for (const bg of BACKGROUNDS) expect(contrastRatio(p.accent, p[bg])).toBeGreaterThanOrEqual(4.5);
    },
  );
  it('the contrast theme keeps its own yellow', () => {
    expect(paletteFor('contrast', 'magenta').volt).toBe(PALETTES.contrast.volt);
  });
  it('the paused colour is a different accent; the pairs go both ways except plasma (to lime)', () => {
    for (const a of accents) {
      expect(PAUSED_ACCENT[a]).not.toBe(a);
      if (a !== 'plasma') expect(PAUSED_ACCENT[PAUSED_ACCENT[a]]).toBe(a);
    }
    expect(PAUSED_ACCENT).toEqual({
      lime: 'magenta',
      magenta: 'lime',
      cyan: 'ember',
      ember: 'cyan',
      violet: 'solar',
      solar: 'violet',
      plasma: 'lime',
    });
  });
});

describe('resolveTheme', () => {
  it('follows the system only when asked', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('contrast', false)).toBe('contrast');
  });
});
