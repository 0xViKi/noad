import type { ACCENTS } from './config.ts';

export type Accent = (typeof ACCENTS)[number];

/**
 * Accent colours (Dashboard → Appearance). `fill` is the fill of active tabs,
 * main buttons, the selected mode and the toolbar badge; its text is `onFill`.
 * `ink` is the accent as a line or text colour on each theme's surfaces.
 * `light` is for the light theme only: `edge` for outlines, rings and the end of
 * a fill (3:1 on white), `deep` for text on an accent tint.
 */
export const ACCENT_COLOURS: Record<
  Accent,
  {
    fill: string;
    onFill: string;
    ink: { dark: string; light: string };
    light: { edge: string; deep: string };
  }
> = {
  lime: {
    fill: '#3dff9a',
    onFill: '#07080d',
    ink: { dark: '#3dff9a', light: '#007941' },
    light: { edge: '#00a058', deep: '#07522c' },
  },
  cyan: {
    fill: '#00e5ff',
    onFill: '#07080d',
    ink: { dark: '#00e5ff', light: '#007288' },
    light: { edge: '#0099b8', deep: '#00505c' },
  },
  magenta: {
    fill: '#ff2a6d',
    onFill: '#07080d',
    ink: { dark: '#ff2a6d', light: '#d10a48' },
    light: { edge: '#ff2a6d', deep: '#8a0a35' },
  },
  violet: {
    fill: '#b48cff',
    onFill: '#07080d',
    ink: { dark: '#b48cff', light: '#6d35e6' },
    light: { edge: '#8b5cff', deep: '#40228a' },
  },
  solar: {
    fill: '#ffd60a',
    onFill: '#07080d',
    ink: { dark: '#ffd60a', light: '#816500' },
    light: { edge: '#b28c00', deep: '#574800' },
  },
  plasma: {
    fill: '#ff4fd8',
    onFill: '#07080d',
    ink: { dark: '#ff4fd8', light: '#c40098' },
    light: { edge: '#ff2fc8', deep: '#7d0061' },
  },
  ember: {
    fill: '#ff6b1a',
    onFill: '#07080d',
    ink: { dark: '#ff6b1a', light: '#b84000' },
    light: { edge: '#f25c00', deep: '#7a2b00' },
  },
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
