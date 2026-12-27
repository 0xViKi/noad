/**
 * NoAd's skip page (Chromium, `$urlskip`): DNR sent a tracking redirect here
 * instead of loading it. The background says where the link goes; the page
 * replaces itself with that address (no history entry for this page).
 *
 * Most links are gone in a moment, so the page is empty, in the theme's
 * colour. Only a slow link shows where it goes.
 */
import { createRpcClient, getExtensionApi } from '@noad/browser-adapters';
import { ACCENTS, THEMES, type Accent, type ThemePreference } from '@noad/shared-types';
import { applyTheme } from '@noad/ui-components/theme';
import { LOOK_KEY } from './shared/look-key.ts';

/** How long the page stays empty. */
const QUIET_MS = 400;

const byId = (id: string) => document.getElementById(id)!;

function look(): { theme: ThemePreference; accent: Accent } {
  let stored: { theme?: unknown; accent?: unknown } = {};
  try {
    stored = (JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') ?? {}) as typeof stored;
  } catch {
    // unreadable: the default look
  }
  return {
    theme: THEMES.find((t) => t === stored.theme) ?? 'dark',
    accent: ACCENTS.find((a) => a === stored.accent) ?? 'lime',
  };
}

const { theme, accent } = look();
applyTheme(theme, document, { accent });
const light = document.documentElement.dataset['theme'] === 'light';
byId('logo').setAttribute('src', `/icons/${accent}/${light ? 'light-' : ''}48.png`);

const rpc = createRpcClient(getExtensionApi());

function opening(url: string): void {
  byId('opening').textContent = `Opening ${new URL(url).hostname.replace(/^www\./, '')}`;
  byId('status').hidden = false;
}

function fail(original: string | null): void {
  byId('status').hidden = true;
  byId('failed').hidden = false;
  if (original !== null) {
    byId('original').textContent = original;
    byId('original-row').hidden = false;
  }
  byId('back').addEventListener('click', () => history.back());
}

rpc.call('urlskip.resolve').then(
  (r) => {
    // Only web addresses: the background checked, and this checks again.
    if (r.go !== null && /^https?:\/\//i.test(r.go)) {
      const go = r.go;
      byId('note').hidden = !r.skipped;
      setTimeout(() => opening(go), QUIET_MS);
      location.replace(go);
    } else fail(r.original);
  },
  () => fail(null),
);
