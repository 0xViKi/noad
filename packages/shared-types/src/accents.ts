import type { ACCENTS } from './config.ts';

export type Accent = (typeof ACCENTS)[number];

/**
 * Accent colours (Dashboard → Appearance). `fill` is the fill of active tabs,
 * main buttons, the selected mode and the toolbar badge; its text is `onFill`.
 * `ink` is the accent as a line or text colour on each theme's surfaces.
 */
export const ACCENT_COLOURS: Record<
  Accent,
  { fill: string; onFill: string; ink: { dark: string; light: string } }
> = {
  volt: { fill: '#f5e60a', onFill: '#07080d', ink: { dark: '#f5e60a', light: '#6b5f00' } },
  cyan: { fill: '#00e5ff', onFill: '#07080d', ink: { dark: '#00e5ff', light: '#006f7d' } },
  magenta: { fill: '#ff2a6d', onFill: '#07080d', ink: { dark: '#ff2a6d', light: '#b80f47' } },
  lime: { fill: '#3dff9a', onFill: '#07080d', ink: { dark: '#3dff9a', light: '#0d6e3c' } },
  amber: { fill: '#ffb020', onFill: '#07080d', ink: { dark: '#ffb020', light: '#8a5200' } },
  violet: { fill: '#b48cff', onFill: '#07080d', ink: { dark: '#b48cff', light: '#5b33b0' } },
};

/**
 * The toolbar badge colour while NoAd is paused on a site: the accent's
 * opposite, so "paused" never looks like "protecting".
 */
export const PAUSED_ACCENT: Record<Accent, Accent> = {
  volt: 'violet',
  violet: 'volt',
  cyan: 'amber',
  amber: 'cyan',
  magenta: 'lime',
  lime: 'magenta',
};
