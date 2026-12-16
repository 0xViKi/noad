import type { HostAccessState } from '@noad/shared-types';
import type { ExtensionApi, ManifestLike } from './api.ts';

export const ALL_SITES_ORIGIN = '<all_urls>';
const ALL_SITES_EQUIVALENTS = new Set([ALL_SITES_ORIGIN, '*://*/*', 'http://*/*', 'https://*/*']);

/** Reads the live host-access state. Never cached: the user can revoke access at any time from browser UI. */
export async function getHostAccess(api: ExtensionApi): Promise<HostAccessState> {
  const [allSites, all] = await Promise.all([
    api.permissions.contains({ origins: [ALL_SITES_ORIGIN] }),
    api.permissions.getAll(),
  ]);
  // Hosts the manifest requires (filter-list servers) are not access to the sites the user visits.
  const required = new Set(api.runtime.getManifest().host_permissions ?? []);
  const origins = (all.origins ?? []).filter((o) => !ALL_SITES_EQUIVALENTS.has(o) && !required.has(o)).sort();
  return { allSites, origins };
}

/** Must be called from an extension page in direct response to a user gesture. */
export function requestAllSitesAccess(api: ExtensionApi): Promise<boolean> {
  return api.permissions.request({ origins: [ALL_SITES_ORIGIN] });
}

export type PermissionState = 'granted' | 'optional-not-granted' | 'not-declared';

/** Whether an API permission is declared (required or optional) in the manifest, and granted. */
export async function getPermissionState(
  api: ExtensionApi,
  manifest: ManifestLike,
  permission: string,
): Promise<PermissionState> {
  if (manifest.permissions?.includes(permission) === true) return 'granted';
  if (manifest.optional_permissions?.includes(permission) === true) {
    return (await api.permissions.contains({ permissions: [permission] }))
      ? 'granted'
      : 'optional-not-granted';
  }
  return 'not-declared';
}

/** Opens one of the extension's own pages in a new tab (no `tabs` permission needed). */
export async function openExtensionPage(api: ExtensionApi, path: string): Promise<void> {
  await api.tabs.create({ url: api.runtime.getURL(path) });
}
