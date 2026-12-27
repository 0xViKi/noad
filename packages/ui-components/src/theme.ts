import type { ThemePreference } from '@noad/shared-types';
import {
  ACCENT_COLOURS,
  DISPLAY_FONTS,
  FONTS,
  PALETTES,
  PARTNER_ACCENT,
  PAUSED_ACCENT,
  cssVar,
  type Accent,
  type DisplayFont,
  type Palette,
  type ResolvedTheme,
} from './tokens.ts';

export function resolveTheme(pref: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return prefersDark ? 'dark' : 'light';
  return pref;
}

/** The palette of a theme with an accent applied (the contrast theme keeps its own). */
export function paletteFor(theme: ResolvedTheme, accent: Accent): Palette {
  const base = PALETTES[theme];
  if (theme === 'contrast') return base;
  const a = ACCENT_COLOURS[accent];
  return { ...base, volt: a.fill, onVolt: a.onFill, accent: a.ink[theme] };
}

export interface ThemeOptions {
  accent?: Accent;
  font?: DisplayFont;
}

/**
 * Applies the palette to the document root and keeps following the OS
 * setting when the preference is `system`. Returns a disposer.
 */
export function applyTheme(
  pref: ThemePreference,
  doc: Document = document,
  { accent = 'lime', font = 'grotesk' }: ThemeOptions = {},
): () => void {
  const media = doc.defaultView?.matchMedia('(prefers-color-scheme: dark)');
  const paint = () => {
    const resolved = resolveTheme(pref, media?.matches ?? true);
    const root = doc.documentElement;
    root.dataset['theme'] = resolved;
    root.style.colorScheme = resolved === 'light' ? 'light' : 'dark';
    const palette = paletteFor(resolved, accent);
    for (const key of Object.keys(palette) as Array<keyof Palette>)
      root.style.setProperty(cssVar(key), palette[key]);
    // The paused colour (the accent's opposite): the Resume button and pause signs.
    // The partner: small parts of the power button.
    const other = (a: Accent) =>
      resolved === 'contrast' ? palette.volt : ACCENT_COLOURS[a].ink[resolved === 'light' ? 'light' : 'dark'];
    root.style.setProperty('--noad-paused', other(PAUSED_ACCENT[accent]));
    root.style.setProperty('--noad-partner', other(PARTNER_ACCENT[accent]));
    // Bright fills: the accent's opposite (the author's picture), and the light theme's edge and deep shades.
    root.style.setProperty(
      '--noad-opposite',
      resolved === 'contrast' ? palette.text : ACCENT_COLOURS[PAUSED_ACCENT[accent]].fill,
    );
    const shades = resolved === 'light' ? ACCENT_COLOURS[accent].light : null;
    root.style.setProperty('--noad-edge-light', shades?.edge ?? palette.accent);
    root.style.setProperty('--noad-deep', shades?.deep ?? palette.accent);
    root.style.setProperty('--noad-font-display', DISPLAY_FONTS[font]);
    root.style.setProperty('--noad-font-body', FONTS.body);
    root.style.setProperty('--noad-font-mono', FONTS.mono);
  };
  paint();
  if (pref !== 'system' || !media) return () => {};
  media.addEventListener('change', paint);
  return () => media.removeEventListener('change', paint);
}
