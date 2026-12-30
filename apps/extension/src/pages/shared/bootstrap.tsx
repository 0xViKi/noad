import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ThemePreference, UiSettings } from '@noad/shared-types';
import { applyTheme, setNumberStyle, watchMotion } from '@noad/ui-components';
import { LOOK_KEY } from './look-key.ts';
import { rpc } from './rpc.ts';
import '../styles.css';

let disposeTheme: () => void = () => {};
let page: 'dashboard' | 'popup' | 'other' = 'other';

let current: Pick<UiSettings, 'accent' | 'font'> = { accent: 'lime', font: 'grotesk' };
let stored: UiSettings | null = null;

/** The display settings in use (null until they arrive from the background). */
export function currentUi(): UiSettings | null {
  return stored;
}

let messages = true;
/** Popup → Messages is on (Settings → Messages), as of when the page opened. */
export function messagesOn(): boolean {
  return messages;
}

/** Applies a theme preference, replacing any previous OS-theme listener. */
export function setTheme(pref: ThemePreference): void {
  disposeTheme();
  disposeTheme = applyTheme(pref, document, current);
}

const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
let told: boolean | null = null;

/**
 * Keeps the theme in use for the skip page, and tells the background the
 * system's dark mode (theme System only): its toolbar icon follows the theme.
 */
function shareTheme(): void {
  if (stored === null) return;
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify({ theme: stored.theme, accent: stored.accent }));
  } catch {
    // storage is full or off: the skip page uses its own colours
  }
  if (stored.theme !== 'system' || dark === undefined || told === dark.matches) return;
  told = dark.matches;
  void rpc.call('ui.systemDark', { dark: told }).catch(() => undefined);
}
dark?.addEventListener('change', shareTheme);

/**
 * Applies the stored display settings: theme, accent, font, shape, switch
 * style, motion level, number style and grid everywhere; density on the
 * dashboard only (the popup has its own text size). Theme and accent changes
 * apply at once.
 */
export function setAppearance(ui: UiSettings): void {
  stored = ui;
  const root = document.documentElement;
  current = { accent: ui.accent, font: ui.font };
  setTheme(ui.theme);
  root.dataset['motion'] = ui.motion;
  root.dataset['shape'] = ui.shape;
  root.dataset['switch'] = ui.switchStyle;
  root.dataset['grid'] = ui.grid ? 'on' : 'off';
  root.dataset['page'] = page;
  setNumberStyle(ui.numbers);
  shareTheme();
  if (page === 'dashboard') root.dataset['density'] = ui.density;
  else delete root.dataset['density'];
}

/**
 * Marks the page's first meaningful render (`noad-ready`) once, for the UI
 * budgets (popup < 150 ms, dashboard < 600 ms from navigation start).
 */
export function markReady(): void {
  if (performance.getEntriesByName('noad-ready').length === 0) performance.mark('noad-ready');
}

/** Applies the stored theme before first render, then mounts the page. */
export async function mount(node: ReactNode, kind: 'dashboard' | 'popup' | 'other' = 'other'): Promise<void> {
  page = kind;
  // A hidden tab: endless animations wait (theme.css, data-page-hidden).
  const hidden = () => {
    if (document.hidden) document.documentElement.dataset['pageHidden'] = '';
    else delete document.documentElement.dataset['pageHidden'];
  };
  hidden();
  document.addEventListener('visibilitychange', hidden);
  watchMotion();
  setTheme('dark'); // the default, until the stored preference arrives
  try {
    const { config } = await rpc.call('config.get');
    messages = config.notifications.messages;
    setAppearance(config.ui);
  } catch {
    // Background unavailable: keep the default (dark) theme; the page shows its own error state.
  }
  const root = document.getElementById('root');
  if (!root) throw new Error('missing #root');
  createRoot(root).render(<StrictMode>{node}</StrictMode>);
}
