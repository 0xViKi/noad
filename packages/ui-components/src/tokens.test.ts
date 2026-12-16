import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';
import { PALETTES, type Palette } from './tokens.ts';
import { resolveTheme } from './theme.ts';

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

describe('resolveTheme', () => {
  it('follows the system only when asked', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });
});
