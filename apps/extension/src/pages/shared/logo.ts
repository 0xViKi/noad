/** NoAd's logo in the accent colour, as on the toolbar: the light theme has its own (white tile, black ring). */
import { useSyncExternalStore } from 'react';
import type { UiSettings } from '@noad/shared-types';

function watchTheme(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

/** The logo's address in the theme now shown; `kind` is '' or 'paused-'. */
export function useLogo(accent: UiSettings['accent'], size: 32 | 48, kind: '' | 'paused-' = ''): string {
  const light = useSyncExternalStore(watchTheme, () => document.documentElement.dataset['theme'] === 'light');
  return `/icons/${accent}/${light ? 'light-' : ''}${kind}${size}.png`;
}
