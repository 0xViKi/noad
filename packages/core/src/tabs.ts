import type { ExtensionApi } from '@noad/browser-adapters';

/** Closes a tab; false when the browser has no such call. */
export async function closeTab(api: ExtensionApi, tabId: number): Promise<boolean> {
  const { tabs } = api;
  if (!tabs.remove) return false;
  // Closing the last tab would close the browser: open an empty one first.
  const open = (await tabs.query?.({}).catch(() => null)) ?? null;
  if (open?.length === 1) await tabs.create({});
  await tabs.remove(tabId);
  return true;
}

/** Opens an address in a new tab of the window `tabId` is in: a private page stays in its private window. */
export async function openNear(api: ExtensionApi, tabId: number, url?: string): Promise<unknown> {
  const windowId = (await api.tabs.get?.(tabId).catch(() => undefined))?.windowId;
  return api.tabs.create({
    ...(url === undefined ? {} : { url }),
    ...(windowId === undefined ? {} : { windowId }),
  });
}
