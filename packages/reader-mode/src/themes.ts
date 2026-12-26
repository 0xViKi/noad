/**
 * The base colours of each Reader theme (as in styles.ts; a test compares
 * them), for the small pictures in the setup and in Dashboard → Appearance.
 */
import type { ReaderPrefs } from '@noad/shared-types';

export type ReaderTheme = ReaderPrefs['theme'];
export interface ReaderColours {
  dark: boolean;
  bg: string;
  fg: string;
  head: string;
  muted: string;
}
export const READER_COLOURS: Record<Exclude<ReaderTheme, 'auto'>, ReaderColours> = {
  light: { dark: false, bg: '#fcfcfa', fg: '#24262b', head: '#16171a', muted: '#575a63' },
  paper: { dark: false, bg: '#f6f2e8', fg: '#2a2722', head: '#1c1a16', muted: '#5f594e' },
  sepia: { dark: false, bg: '#f4ead5', fg: '#3d2f22', head: '#2e2218', muted: '#664f3b' },
  dark: { dark: true, bg: '#16171b', fg: '#d8d9de', head: '#eeeff2', muted: '#a3a5ae' },
  oled: { dark: true, bg: '#000000', fg: '#b4b4ba', head: '#cfcfd4', muted: '#8c8c93' },
  contrast: { dark: true, bg: '#000000', fg: '#ffffff', head: '#ffffff', muted: '#ffffff' },
  cyberpunk: { dark: true, bg: '#0b0b10', fg: '#e4e4ec', head: '#f5e60a', muted: '#a6a6bd' },
};
