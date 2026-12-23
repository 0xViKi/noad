/**
 * Design tokens: the single source of truth for colour. `applyTheme` writes
 * them as CSS custom properties; Tailwind maps them via theme.css.
 *
 * Visual direction (ADR-0005): cyberpunk-inspired command centre. Bright accents
 * carry *meaning* (status), never decoration. Every text/background pair is
 * checked for WCAG AA contrast in tokens.test.ts.
 */
export type ResolvedTheme = 'light' | 'dark';

export interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  muted: string;
  /** Primary action fill. Always paired with `onVolt` text. */
  volt: string;
  onVolt: string;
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
};

export const FONTS = {
  display: "'Space Grotesk Variable', 'Inter Variable', system-ui, sans-serif",
  body: "'Inter Variable', system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace",
};

/** CSS custom property name for a palette key, e.g. `surface2` -> `--noad-surface2`. */
export const cssVar = (key: keyof Palette): string => `--noad-${key}`;
