/**
 * The activity log (Dashboard → Activity) and system notifications.
 *
 * The log is bounded (ACTIVITY_MAX entries, oldest dropped) and stored in
 * extension local storage. Notifications are sent only for the kinds the user
 * left on in Settings, only with the optional `notifications` permission, and
 * at most one per kind per quiet period, so they never become noise.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import {
  ACTIVITY_KINDS,
  ACTIVITY_MAX,
  type ActivityEntry,
  type ActivityKind,
  type ActivityLevel,
  type NotificationPermission,
  type NotificationPrefs,
} from '@noad/shared-types';

export const ACTIVITY_KEY = 'activity';
/** One notification per kind per this many milliseconds. */
export const NOTIFY_QUIET_MS = 10 * 60_000;
export const NOTIFICATION_PREFIX = 'noad-activity-';

interface StoreLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const LEVELS = new Set<ActivityLevel>(['info', 'warning', 'critical']);
const KINDS = new Set<ActivityKind>(ACTIVITY_KINDS);

function isEntry(x: unknown): x is ActivityEntry {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e['id'] === 'number' &&
    typeof e['at'] === 'number' &&
    KINDS.has(e['kind'] as ActivityKind) &&
    LEVELS.has(e['level'] as ActivityLevel) &&
    typeof e['title'] === 'string' &&
    typeof e['detail'] === 'string'
  );
}

export interface ActivityDeps {
  local: StoreLike;
  now?: () => number;
  /** Called for each new entry (notifications). */
  onEntry?: (entry: ActivityEntry) => void;
}

export class ActivityLog {
  readonly #d: ActivityDeps;
  #entries: ActivityEntry[] | null = null;
  #loading: Promise<ActivityEntry[]> | null = null;
  #write: Promise<void> = Promise.resolve();

  constructor(deps: ActivityDeps) {
    this.#d = deps;
  }

  async #load(): Promise<ActivityEntry[]> {
    if (this.#entries) return this.#entries;
    this.#loading ??= this.#d.local
      .get(ACTIVITY_KEY)
      .then((r) => {
        const raw = r[ACTIVITY_KEY];
        // Damaged entries are dropped, not trusted.
        return Array.isArray(raw) ? raw.filter(isEntry).slice(0, ACTIVITY_MAX) : [];
      })
      .catch(() => []);
    this.#entries = await this.#loading;
    return this.#entries;
  }

  /** Adds an entry (newest first) and persists the log. */
  async add(kind: ActivityKind, level: ActivityLevel, title: string, detail = ''): Promise<ActivityEntry> {
    const entries = await this.#load();
    const at = (this.#d.now ?? Date.now)();
    const entry: ActivityEntry = {
      id: Math.max(at, (entries[0]?.id ?? 0) + 1),
      at,
      kind,
      level,
      title: title.slice(0, 200),
      detail: detail.slice(0, 1000),
    };
    entries.unshift(entry);
    if (entries.length > ACTIVITY_MAX) entries.length = ACTIVITY_MAX;
    await this.#persist();
    this.#d.onEntry?.(entry);
    return entry;
  }

  async read(): Promise<ActivityEntry[]> {
    return [...(await this.#load())];
  }

  async clear(): Promise<void> {
    (await this.#load()).length = 0;
    await this.#persist();
  }

  #persist(): Promise<void> {
    const run = this.#write.then(() => this.#d.local.set({ [ACTIVITY_KEY]: [...(this.#entries ?? [])] }));
    this.#write = run.catch(() => undefined);
    return run;
  }
}

interface NotificationsApi {
  create(
    id: string,
    options: { type: 'basic'; iconUrl: string; title: string; message: string },
  ): Promise<string> | void;
  onClicked?: { addListener(cb: (id: string) => void): void };
}

/** Which preference allows a notification for this entry; null: never notify. */
export function notificationPref(entry: ActivityEntry): keyof NotificationPrefs | null {
  if (entry.kind === 'download-warning') return 'security';
  if (entry.kind === 'list-failure') return 'listFailures';
  return null;
}

export class Notifier {
  readonly #api: ExtensionApi;
  readonly #prefs: () => Promise<NotificationPrefs>;
  readonly #now: () => number;
  readonly #last = new Map<string, number>();
  #listening = false;

  constructor(api: ExtensionApi, prefs: () => Promise<NotificationPrefs>, now: () => number = Date.now) {
    this.#api = api;
    this.#prefs = prefs;
    this.#now = now;
  }

  /** Clicking a NoAd notification opens Dashboard → Activity. Call once at start-up and after a grant. */
  listen(): void {
    const n = this.#api.notifications as unknown as NotificationsApi | undefined;
    if (!n?.onClicked || this.#listening) return;
    this.#listening = true;
    n.onClicked.addListener((id) => {
      if (id.startsWith(NOTIFICATION_PREFIX))
        void this.#api.tabs.create({ url: this.#api.runtime.getURL('dashboard.html#activity') });
    });
  }

  async permission(): Promise<NotificationPermission> {
    const m = this.#api.runtime.getManifest();
    const declared = [...(m.optional_permissions ?? []), ...(m.permissions ?? [])].includes('notifications');
    if (!declared) return 'unsupported';
    const granted = await this.#api.permissions
      .contains({ permissions: ['notifications'] })
      .catch(() => false);
    return granted ? 'granted' : 'not-granted';
  }

  /**
   * Sends a notification for the entry if the user allows it; returns whether one was sent.
   * `always`: the entry has no notification setting of its own (NoAd turned on again);
   * the browser permission still decides.
   */
  async maybeNotify(entry: ActivityEntry, { always = false }: { always?: boolean } = {}): Promise<boolean> {
    if (!always) {
      const pref = notificationPref(entry);
      if (pref === null) return false;
      if (!(await this.#prefs())[pref]) return false;
    }
    const last = this.#last.get(entry.kind);
    if (last !== undefined && this.#now() - last < NOTIFY_QUIET_MS) return false;
    if ((await this.permission()) !== 'granted') return false;
    const n = this.#api.notifications as unknown as NotificationsApi | undefined;
    if (!n) return false;
    this.#last.set(entry.kind, this.#now());
    await n.create(`${NOTIFICATION_PREFIX}${entry.id}`, {
      type: 'basic',
      iconUrl: this.#api.runtime.getURL('icons/128.png'),
      title: `NoAd: ${entry.title}`,
      message: entry.detail || entry.title,
    });
    return true;
  }
}
