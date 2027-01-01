/**
 * The subset of the WebExtension API surface NoAd uses, typed minimally so
 * that tests can supply fakes. Both Chromium MV3 (`chrome.*`) and Firefox
 * (`browser.*`) return promises for every method used here.
 */

export interface MessageSender {
  id?: string;
  url?: string;
  tab?: { id?: number; url?: string };
  frameId?: number;
}

export interface NavigationCommit {
  tabId: number;
  frameId: number;
  url: string;
  /** Chromium only. */
  documentId?: string;
  /** How the navigation started ("link", "typed", "auto_bookmark"...). */
  transitionType?: string;
  /** For example "from_address_bar" or "forward_back". */
  transitionQualifiers?: string[];
}

export interface EventLike<F extends (...args: never[]) => unknown> {
  addListener(callback: F): void;
  removeListener(callback: F): void;
}

export type OnMessageListener = (
  message: unknown,
  sender: MessageSender,
  sendResponse: (response: unknown) => void,
) => boolean | undefined;

export interface StorageAreaLike {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getBytesInUse?(keys?: string | string[] | null): Promise<number>;
}

export interface PermissionSet {
  origins?: string[];
  permissions?: string[];
}

export interface ManifestLike {
  version: string;
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
}

/** The parts of a browser tab NoAd reads; the address needs access to the site. */
export interface TabLike {
  id?: number;
  url?: string;
  windowId?: number;
  active?: boolean;
  /** In a private (incognito) window. */
  incognito?: boolean;
}

export interface ExtensionApi {
  runtime: {
    id: string;
    getURL(path: string): string;
    getManifest(): ManifestLike;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: EventLike<OnMessageListener>;
    onInstalled: EventLike<(details: { reason: string }) => void>;
    /** Fires when the browser starts (not when the service worker wakes). */
    onStartup?: EventLike<() => void>;
    /** Restarts the extension (closes its pages). */
    reload?(): void;
    /** Firefox only. */
    getBrowserInfo?: () => Promise<{ name: string; version: string }>;
  };
  permissions: {
    contains(set: PermissionSet): Promise<boolean>;
    getAll(): Promise<PermissionSet>;
    request(set: PermissionSet): Promise<boolean>;
    onAdded?: EventLike<(set: PermissionSet) => void>;
    onRemoved?: EventLike<(set: PermissionSet) => void>;
  };
  storage: { local: StorageAreaLike; session?: StorageAreaLike };
  tabs: {
    create(props: { url?: string; windowId?: number }): Promise<unknown>;
    query?(q: { active?: boolean; currentWindow?: boolean; windowId?: number }): Promise<TabLike[]>;
    onUpdated?: EventLike<
      (tabId: number, change: { status?: string; url?: string }, tab?: { url?: string }) => void
    >;
    onRemoved?: EventLike<(tabId: number) => void>;
    reload?(tabId: number): Promise<void>;
    get?(tabId: number): Promise<TabLike>;
    update?(tabId: number, props: { url: string }): Promise<unknown>;
    /** Closes a tab (blocked pop-ups). Needs no permission. */
    remove?(tabId: number): Promise<void>;
    /** Back in the tab's history; rejects (Chromium) when there is no page before. */
    goBack?(tabId: number): Promise<void>;
    /** A message to a tab's content script (one frame with `frameId`). */
    sendMessage?(tabId: number, message: unknown, options?: { frameId?: number }): Promise<unknown>;
  };
  /** Navigation events (`webNavigation` permission): scriptlets are injected at commit. */
  webNavigation?: {
    onCommitted: EventLike<(details: NavigationCommit) => void>;
    /** A navigation starts, before its request (per-page reports reset here). */
    onBeforeNavigate?: EventLike<(details: { tabId: number; frameId: number; url: string }) => void>;
    /** The page finished loading (Reader view auto-activation). */
    onCompleted?: EventLike<(details: NavigationCommit) => void>;
    onErrorOccurred?: EventLike<
      (details: { tabId: number; frameId: number; url: string; error: string }) => void
    >;
    /** A page opened a new tab or window (pop-up blocking). */
    onCreatedNavigationTarget?: EventLike<
      (details: { sourceTabId: number; sourceFrameId: number; tabId: number; url: string }) => void
    >;
    /** A frame's address; needs no site access (unlike `tabs.get`). */
    getFrame?(details: { tabId: number; frameId: number }): Promise<{
      url: string;
      parentFrameId?: number;
    } | null>;
    getAllFrames?(details: { tabId: number }): Promise<{ frameId: number }[] | null>;
  };
  /** Keyboard shortcuts declared in the manifest (`commands`). */
  commands?: {
    onCommand: EventLike<(command: string, tab?: { id?: number; url?: string }) => void>;
    /** The commands and their current keys (empty when none is set). */
    getAll?(): Promise<{ name?: string; shortcut?: string }[]>;
  };
  /** The toolbar button (MV3 `action`). */
  action?: {
    setBadgeText(details: { tabId?: number; text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { tabId?: number; color: string }): Promise<void>;
    setBadgeTextColor?(details: { tabId?: number; color: string }): Promise<void>;
    setIcon?(details: { tabId?: number; path: Record<string, string> }): Promise<void>;
    /** Opens the popup by itself (Chromium 127+ without a click); rejects when the browser does not let it. */
    openPopup?(options?: { windowId?: number }): Promise<void>;
  };
  /** Scheduled list updates and pause expiry (`alarms` permission). */
  alarms?: {
    create(
      name: string,
      info: { delayInMinutes?: number; periodInMinutes?: number; when?: number },
    ): Promise<void> | void;
    get(name: string): Promise<{ name: string } | undefined>;
    clear(name: string): Promise<boolean>;
    onAlarm: EventLike<(alarm: { name: string }) => void>;
  };
  // Optional namespaces: present only when the browser supports them *and*
  // the corresponding permission is declared/granted.
  declarativeNetRequest?: Record<string, unknown>;
  webRequest?: Record<string, unknown>;
  dns?: Record<string, unknown>;
  scripting?: Record<string, unknown>;
  userScripts?: Record<string, unknown>;
  contentSettings?: Record<string, unknown>;
  privacy?: Record<string, unknown>;
  downloads?: Record<string, unknown>;
  notifications?: Record<string, unknown>;
}

/**
 * Returns the extension API of the running browser. Prefers the promise-based
 * `browser` namespace (Firefox), falling back to `chrome` (Chromium MV3 is
 * promise-based for the methods above).
 */
export function getExtensionApi(): ExtensionApi {
  const g = globalThis as { browser?: unknown; chrome?: unknown };
  const api = g.browser ?? g.chrome;
  if (api === undefined || api === null || typeof api !== 'object' || !('runtime' in api)) {
    throw new Error('NoAd: WebExtension API is not available in this context.');
  }
  return api as ExtensionApi;
}
