import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { MotionFxKey, ThemePreference, UiSettings } from '@noad/shared-types';
import { applyTheme, reducedMotion, setNumberStyle } from '@noad/ui-components';
import { rpc } from './rpc.ts';
import '../styles.css';

let disposeTheme: () => void = () => {};
let page: 'dashboard' | 'popup' | 'other' = 'other';

let current: Pick<UiSettings, 'accent' | 'font'> = { accent: 'lime', font: 'grotesk' };
let stored: UiSettings | null = null;
let applied: string | null = null;

/** The display settings in use (null until they arrive from the background). */
export function currentUi(): UiSettings | null {
  return stored;
}

/** Applies a theme preference, replacing any previous OS-theme listener. */
export function setTheme(pref: ThemePreference): void {
  disposeTheme();
  disposeTheme = applyTheme(pref, document, current);
}

// Where the pointer last pressed: the centre of the "circle" theme change.
let pointer = { x: 50, y: 50, unit: '%' };
if (typeof window !== 'undefined')
  window.addEventListener(
    'pointerdown',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY, unit: 'px' };
    },
    { capture: true, passive: true },
  );

type ViewTransitionDoc = Document & {
  startViewTransition?: (
    update: () => void,
  ) => { skipTransition?: () => void; ready?: Promise<unknown>; finished?: Promise<unknown> } | undefined;
};

/** Motion choices the popup does not use: it has no side menu, charts or moving background. */
const NOT_IN_POPUP: ReadonlySet<MotionFxKey> = new Set(['nav', 'ambient', 'charts']);

/**
 * Applies the stored display settings: theme, accent, font, shape, motion,
 * number style and grid everywhere; the motion choices on the dashboard and
 * the popup (not the nav marker, background or charts there); density on the
 * dashboard only (the popup has its own text size).
 */
export function setAppearance(ui: UiSettings): void {
  stored = ui;
  const root = document.documentElement;
  const apply = () => {
    current = { accent: ui.accent, font: ui.font };
    setTheme(ui.theme);
    root.dataset['motion'] = ui.motion;
    root.dataset['shape'] = ui.shape;
    root.dataset['grid'] = ui.grid ? 'on' : 'off';
    root.dataset['page'] = page;
    setNumberStyle(ui.numbers);
    for (const key of Object.keys(ui.motionFx) as MotionFxKey[]) {
      const attr = `fx${key[0]!.toUpperCase()}${key.slice(1)}`;
      if (page === 'dashboard' || (page === 'popup' && !NOT_IN_POPUP.has(key)))
        root.dataset[attr] = ui.motionFx[key];
      else delete root.dataset[attr];
    }
    if (page === 'dashboard') root.dataset['density'] = ui.density;
    else delete root.dataset['density'];
  };
  // A theme or accent change on the dashboard or popup: Motion → Theme change (fade, circle, instant).
  const look = `${ui.theme}|${ui.accent}`;
  const changed = applied !== null && applied !== look;
  applied = look;
  const doc = document as ViewTransitionDoc;
  if (
    changed &&
    page !== 'other' &&
    ui.motionFx.theme !== 'instant' &&
    !reducedMotion() &&
    ui.motion === 'full' &&
    typeof doc.startViewTransition === 'function'
  ) {
    root.style.setProperty('--noad-vt-x', `${pointer.x}${pointer.unit}`);
    root.style.setProperty('--noad-vt-y', `${pointer.y}${pointer.unit}`);
    // A view transition covers the page until it ends; never let one stall (a hidden
    // or throttled tab) and hold the clicks: it ends after 800 ms at the latest.
    const run = doc.startViewTransition(apply);
    run?.ready?.catch(() => undefined); // a skipped transition rejects these: not an error
    run?.finished?.catch(() => undefined);
    setTimeout(() => run?.skipTransition?.(), 800);
  } else apply();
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
