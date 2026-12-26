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
  lime: { fill: '#3dff9a', onFill: '#07080d', ink: { dark: '#3dff9a', light: '#0d6e3c' } },
  cyan: { fill: '#00e5ff', onFill: '#07080d', ink: { dark: '#00e5ff', light: '#006f7d' } },
  magenta: { fill: '#ff2a6d', onFill: '#07080d', ink: { dark: '#ff2a6d', light: '#b80f47' } },
  violet: { fill: '#b48cff', onFill: '#07080d', ink: { dark: '#b48cff', light: '#5b33b0' } },
  solar: { fill: '#ffd60a', onFill: '#07080d', ink: { dark: '#ffd60a', light: '#7a6600' } },
  plasma: { fill: '#ff4fd8', onFill: '#07080d', ink: { dark: '#ff4fd8', light: '#c20097' } },
  ember: { fill: '#ff6b1a', onFill: '#07080d', ink: { dark: '#ff6b1a', light: '#b64000' } },
};

/**
 * The paused colour (toolbar pause dot, popup Resume) while NoAd is paused on
 * a site: the accent's opposite on the colour wheel, so "paused" never looks like "protecting".
 */
export const PAUSED_ACCENT: Record<Accent, Accent> = {
  lime: 'magenta',
  magenta: 'lime',
  cyan: 'ember',
  ember: 'cyan',
  violet: 'solar',
  solar: 'violet',
  plasma: 'lime',
};

/** The one other neon colour on small parts of the power button, next to each accent. */
export const PARTNER_ACCENT: Record<Accent, Accent> = {
  lime: 'cyan',
  cyan: 'magenta',
  magenta: 'cyan',
  violet: 'cyan',
  solar: 'magenta',
  plasma: 'cyan',
  ember: 'cyan',
};
