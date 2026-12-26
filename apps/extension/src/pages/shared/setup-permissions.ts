/**
 * The browser permissions the first setup asks for: what each one is for,
 * whether it is there, and how to get it. A request must run in the user's
 * click, or the browser shows no prompt.
 */
import { useCallback, useEffect, useState } from 'react';
import type { BrowserPrivacyId, CapabilityReport, PrivacyView } from '@noad/shared-types';
import { requestAllSitesAccess } from '@noad/browser-adapters';
import { api, rpc } from './rpc.ts';

/** The browser settings "Allow and set" makes private. Never cookies: that can break sign-in. */
export const SETUP_BROWSER_SETTINGS: readonly BrowserPrivacyId[] = [
  'webrtc',
  'hyperlinkAuditing',
  'topics',
  'protectedAudience',
  'adMeasurement',
];

export type PermissionId = 'sites' | 'scripts' | 'browser' | 'downloads' | 'logger';

export interface PermissionRow {
  id: PermissionId;
  ready: boolean;
  /** Not in this browser version: shown, but not counted. */
  unsupported?: boolean;
}

export interface SetupPermissions {
  firefox: boolean;
  caps: CapabilityReport;
  privacy: PrivacyView;
  rows: PermissionRow[];
}

/** The settings among SETUP_BROWSER_SETTINGS that NoAd can still make private. */
export function openBrowserSettings(view: PrivacyView) {
  return view.browser.filter(
    (s) =>
      SETUP_BROWSER_SETTINGS.includes(s.id) &&
      s.value !== s.privateValue &&
      s.levelOfControl !== 'not_controllable' &&
      s.levelOfControl !== 'controlled_by_other_extensions',
  );
}

export function useSetupPermissions(): {
  state: SetupPermissions | null;
  error: string | null;
  refresh: () => void;
} {
  const [state, setState] = useState<SetupPermissions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    Promise.all([
      rpc.call('capabilities.get'),
      rpc.call('privacy.get'),
      rpc.call('security.downloads'),
      api.permissions.contains({ permissions: ['webRequest'] }).catch(() => false),
    ]).then(
      ([caps, privacy, downloads, logger]) => {
        const scripts = caps.entries.find((e) => e.id === 'userScripts');
        const rows: PermissionRow[] = [{ id: 'sites', ready: caps.hostAccess.allSites }];
        if (scripts && scripts.level !== 'not-requested')
          rows.push({
            id: 'scripts',
            ready: scripts.level === 'full',
            unsupported: scripts.level === 'unsupported',
          });
        if (privacy.permission !== 'unsupported')
          rows.push({
            id: 'browser',
            ready: privacy.permission === 'granted' && openBrowserSettings(privacy).length === 0,
          });
        if (downloads.permission !== 'unsupported')
          rows.push({ id: 'downloads', ready: downloads.permission === 'granted' });
        rows.push({ id: 'logger', ready: logger });
        setState({ firefox: caps.target === 'firefox', caps, privacy, rows });
        setError(null);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);
  useEffect(() => {
    refresh();
    // Back from the browser's own page (Allow User Scripts): look again.
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  return { state, error, refresh };
}

const NOT_GRANTED = 'Not allowed. You can allow it at any time.';

/** Asks for a permission (call it in a click). Resolves with a message for the user, or null. */
export async function askPermission(id: PermissionId, firefox: boolean): Promise<string | null> {
  switch (id) {
    case 'sites':
      return (await requestAllSitesAccess(api)) ? null : NOT_GRANTED;
    case 'scripts':
      if (firefox)
        return (await api.permissions.request({ permissions: ['userScripts'] })) ? null : NOT_GRANTED;
      // The switch is on the browser's own page for NoAd.
      await api.tabs.create({ url: `chrome://extensions/?id=${api.runtime.id}` });
      return 'Turn on "Allow User Scripts" there, then come back to this page.';
    case 'browser': {
      if (!(await api.permissions.request({ permissions: ['privacy'] }))) return NOT_GRANTED;
      const failed: string[] = [];
      for (const s of openBrowserSettings(await rpc.call('privacy.get'))) {
        await rpc
          .call('privacy.setBrowser', { id: s.id, value: s.privateValue })
          .catch(() => failed.push(s.label));
      }
      return failed.length === 0 ? null : `Not changed: ${failed.join(', ')}. See Dashboard → Privacy.`;
    }
    case 'downloads':
      return (await api.permissions.request({ permissions: ['downloads'] })) ? null : NOT_GRANTED;
    case 'logger':
      return (await api.permissions.request({ permissions: ['webRequest'] })) ? null : NOT_GRANTED;
  }
}

/** True when this page can use user scripts, while the background may not know it yet. */
export async function userScriptsHere(): Promise<boolean> {
  try {
    const us = (api as unknown as { userScripts?: { getScripts?: () => Promise<unknown> } }).userScripts;
    if (typeof us?.getScripts !== 'function') return false;
    await us.getScripts();
    return true;
  } catch {
    return false;
  }
}
