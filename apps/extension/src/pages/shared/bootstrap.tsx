import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ThemePreference } from '@noad/shared-types';
import { applyTheme } from '@noad/ui-components';
import { rpc } from './rpc.ts';
import '../styles.css';

let disposeTheme: () => void = () => {};

/** Applies a theme preference, replacing any previous OS-theme listener. */
export function setTheme(pref: ThemePreference): void {
  disposeTheme();
  disposeTheme = applyTheme(pref);
}

/** Applies the stored theme before first render, then mounts the page. */
export async function mount(node: ReactNode): Promise<void> {
  setTheme('system');
  try {
    const { config } = await rpc.call('config.get');
    setTheme(config.ui.theme);
  } catch {
    // Background unavailable: keep the system theme; the page shows its own error state.
  }
  const root = document.getElementById('root');
  if (!root) throw new Error('missing #root');
  createRoot(root).render(<StrictMode>{node}</StrictMode>);
}
