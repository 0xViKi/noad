import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ThemePreference, UiSettings } from '@noad/shared-types';
import { applyTheme } from '@noad/ui-components';
import { rpc } from './rpc.ts';
import '../styles.css';

let disposeTheme: () => void = () => {};
let page: 'dashboard' | 'popup' | 'other' = 'other';

let current: Pick<UiSettings, 'accent' | 'font'> = { accent: 'magenta', font: 'grotesk' };

/** Applies a theme preference, replacing any previous OS-theme listener. */
export function setTheme(pref: ThemePreference): void {
  disposeTheme();
  disposeTheme = applyTheme(pref, document, current);
}

/**
 * Applies the stored display settings: theme, accent, font, shape, motion and
 * grid everywhere; density on the dashboard only (the popup has its own text size).
 */
export function setAppearance(ui: UiSettings): void {
  current = { accent: ui.accent, font: ui.font };
  setTheme(ui.theme);
  const root = document.documentElement;
  root.dataset['motion'] = ui.motion;
  root.dataset['shape'] = ui.shape;
  root.dataset['grid'] = ui.grid ? 'on' : 'off';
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
  setTheme('dark'); // the default, until the stored preference arrives
  try {
    const { config } = await rpc.call('config.get');
    setAppearance(config.ui);
  } catch {
    // Background unavailable: keep the default (dark) theme; the page shows its own error state.
  }
  const root = document.getElementById('root');
  if (!root) throw new Error('missing #root');
  createRoot(root).render(<StrictMode>{node}</StrictMode>);
}
