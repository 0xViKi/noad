/**
 * Keyboard shortcuts (manifest `commands`). Chromium lets an extension
 * suggest keys for at most four; the rest start without a key and the user
 * can set one in the browser's shortcut settings.
 */
import { type ExtensionApi, isSitePaused } from '@noad/browser-adapters';
import type { ConfigRepository } from '@noad/storage';

export const COMMANDS = {
  'toggle-reader': 'Open or close Reader view',
  'open-dashboard': 'Open the NoAd dashboard',
  'pause-site': 'Pause or resume NoAd on this site',
  'start-picker': 'Hide an element on this page',
  'open-logger': 'Open the request logger',
  'toggle-protection': 'Turn NoAd on or off everywhere',
} as const;
export type CommandId = keyof typeof COMMANDS;

export interface CommandDeps {
  api: ExtensionApi;
  config: ConfigRepository;
  /** Persists a change and enforces it (ProtectionController.change). */
  change(write: () => Promise<unknown>): Promise<unknown>;
  startPicker?(tabId: number): Promise<unknown>;
  log?(title: string): void;
}

function webHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

/** Runs a shortcut. Returns false for commands it does not handle (Reader view has its own). */
export async function runCommand(
  d: CommandDeps,
  command: string,
  tab?: { id?: number; url?: string },
): Promise<boolean> {
  const open = (path: string) => d.api.tabs.create({ url: d.api.runtime.getURL(path) });
  switch (command) {
    case 'open-dashboard':
      await open('dashboard.html');
      return true;
    case 'open-logger':
      await open('dashboard.html#logger');
      return true;
    case 'toggle-protection': {
      const { config } = await d.config.load();
      const enabled = !config.protection.enabled;
      await d.change(() => d.config.updateProtection({ enabled }));
      d.log?.(enabled ? 'Protection turned on (shortcut)' : 'Protection turned off everywhere (shortcut)');
      return true;
    }
    case 'pause-site': {
      const host = webHost(tab?.url);
      if (host === null || tab?.id === undefined) return true;
      const { config } = await d.config.load();
      const sites = config.protection.pausedSites;
      const covering = sites.find((s) => isSitePaused([s], host));
      await d.change(() =>
        covering ? d.config.setSitePaused(covering, false) : d.config.setSitePaused(host, true),
      );
      d.log?.(covering ? `Resumed on ${covering} (shortcut)` : `Paused on ${host} (shortcut)`);
      await d.api.tabs.reload?.(tab.id).catch(() => undefined);
      return true;
    }
    case 'start-picker':
      if (tab?.id !== undefined && webHost(tab.url) !== null) await d.startPicker?.(tab.id);
      return true;
    default:
      return false;
  }
}
