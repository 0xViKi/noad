import type { ThemePreference } from '@noad/shared-types';
import { FONTS, PALETTES, cssVar, type Palette, type ResolvedTheme } from './tokens.ts';

export function resolveTheme(pref: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return prefersDark ? 'dark' : 'light';
  return pref;
}

/**
 * Applies the palette to the document root and keeps following the OS
 * setting when the preference is `system`. Returns a disposer.
 */
export function applyTheme(pref: ThemePreference, doc: Document = document): () => void {
  const media = doc.defaultView?.matchMedia('(prefers-color-scheme: dark)');
  const paint = () => {
    const resolved = resolveTheme(pref, media?.matches ?? true);
    const root = doc.documentElement;
    root.dataset['theme'] = resolved;
    root.style.colorScheme = resolved;
    const palette = PALETTES[resolved];
    for (const key of Object.keys(palette) as Array<keyof Palette>)
      root.style.setProperty(cssVar(key), palette[key]);
    root.style.setProperty('--noad-font-display', FONTS.display);
    root.style.setProperty('--noad-font-body', FONTS.body);
    root.style.setProperty('--noad-font-mono', FONTS.mono);
  };
  paint();
  if (pref !== 'system' || !media) return () => {};
  media.addEventListener('change', paint);
  return () => media.removeEventListener('change', paint);
}
