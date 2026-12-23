/**
 * Design tokens: the single source of truth for colour. `applyTheme` writes
 * them as CSS custom properties; Tailwind maps them via theme.css.
 *
 * Visual direction (ADR-0005): cyberpunk-inspired command centre. Bright accents
 * carry *meaning* (status), never decoration. Every text/background pair is
 * checked for WCAG AA contrast in tokens.test.ts.
 */
export type ResolvedTheme = 'light' | 'dark' | 'contrast';

export interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  muted: string;
  /** Primary action fill (the accent colour). Always paired with `onVolt` text. */
  volt: string;
  onVolt: string;
  /** The accent as a line or text colour on bg/surface (outlines, glow, markers). */
  accent: string;
  /** The logo's yellow; it does not follow the accent. */
  brand: string;
  onBrand: string;
  /** Status hues, usable as text on bg/surface. */
  cyan: string; // allowed / info
  magenta: string; // blocked
  lime: string; // protected / OK
  amber: string; // warning
  crimson: string; // threat / error
  /** Chart series (validated for CVD separation and lightness band per mode). Never text. */
  seriesAds: string;
  seriesTrackers: string;
  seriesThreats: string;
  /** "Other": a neutral, deliberately outside the categorical hues. */
  seriesOther: string;
}

export const PALETTES: Record<ResolvedTheme, Palette> = {
  dark: {
    bg: '#0a0d14',
    surface: '#121722',
    surface2: '#182030',
    line: '#273044',
    text: '#e8ecf4',
    muted: '#9aa3b8',
    volt: '#f5e60a',
    onVolt: '#07080d',
    accent: '#f5e60a',
    brand: '#f5e60a',
    onBrand: '#07080d',
    cyan: '#00e5ff',
    magenta: '#ff2a6d',
    lime: '#3dff9a',
    amber: '#ffb020',
    crimson: '#ff4d64',
    seriesAds: '#ff2a6d',
    seriesTrackers: '#00a3c4',
    seriesThreats: '#e8a317',
    seriesOther: '#5b6275',
  },
  light: {
    bg: '#f2f3ef',
    surface: '#ffffff',
    surface2: '#e8eae4',
    line: '#c9cdc3',
    text: '#0b0d12',
    muted: '#4f5666',
    volt: '#f5e60a',
    onVolt: '#07080d',
    accent: '#6b5f00',
    brand: '#f5e60a',
    onBrand: '#07080d',
    cyan: '#006f7d',
    magenta: '#b80f47',
    lime: '#0d6e3c',
    amber: '#8a5200',
    crimson: '#b5112c',
    seriesAds: '#c2185b',
    seriesTrackers: '#00809a',
    seriesThreats: '#a35f00',
    seriesOther: '#9aa0ab',
  },
  /** High contrast: black, white lines, the brightest status hues. */
  contrast: {
    bg: '#000000',
    surface: '#000000',
    surface2: '#101010',
    line: '#ffffff',
    text: '#ffffff',
    muted: '#e6e6e6',
    volt: '#ffff00',
    onVolt: '#000000',
    accent: '#ffff00',
    brand: '#ffff00',
    onBrand: '#000000',
    cyan: '#00ffff',
    magenta: '#ff7aa8',
    lime: '#00ff66',
    amber: '#ffcc00',
    crimson: '#ff8080',
    seriesAds: '#ff7aa8',
    seriesTrackers: '#00d0ff',
    seriesThreats: '#ffcc00',
    seriesOther: '#a0a0a0',
  },
};

export { ACCENT_COLOURS, PAUSED_ACCENT, type Accent } from '@noad/shared-types';

/** Display fonts (Dashboard → Appearance → Font); body text stays Inter. */
export type DisplayFont = 'grotesk' | 'orbitron' | 'chakra' | 'oxanium' | 'audiowide';
export const DISPLAY_FONTS: Record<DisplayFont, string> = {
  grotesk: "'Space Grotesk Variable', 'Inter Variable', system-ui, sans-serif",
  orbitron: "'Orbitron Variable', 'Space Grotesk Variable', system-ui, sans-serif",
  chakra: "'Chakra Petch', 'Space Grotesk Variable', system-ui, sans-serif",
  oxanium: "'Oxanium Variable', 'Space Grotesk Variable', system-ui, sans-serif",
  audiowide: "'Audiowide', 'Space Grotesk Variable', system-ui, sans-serif",
};

export const FONTS = {
  display: "'Space Grotesk Variable', 'Inter Variable', system-ui, sans-serif",
  body: "'Inter Variable', system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace",
};

/** CSS custom property name for a palette key, e.g. `surface2` -> `--noad-surface2`. */
export const cssVar = (key: keyof Palette): string => `--noad-${key}`;
