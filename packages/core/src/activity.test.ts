import { describe, expect, it } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { ACTIVITY_MAX, defaultNotificationPrefs, type NotificationPrefs } from '@noad/shared-types';
import { ConfigRepository } from '@noad/storage';
import { ACTIVITY_KEY, ActivityLog, NOTIFY_QUIET_MS, Notifier } from './activity.ts';
import { runCommand } from './commands.ts';

function store(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    get: (key: string) => Promise.resolve(key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: (items: Record<string, unknown>) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
  };
}

describe('ActivityLog', () => {
  it('keeps the newest entries first, bounded, and persists them', async () => {
    let t = 1000;
    const s = store();
    const seen: string[] = [];
    const log = new ActivityLog({ local: s, now: () => t++, onEntry: (e) => seen.push(e.title) });
    for (let i = 0; i < ACTIVITY_MAX + 5; i++) await log.add('list-update', 'info', `u${i}`);
    const read = await log.read();
    expect(read).toHaveLength(ACTIVITY_MAX);
    expect(read[0]!.title).toBe(`u${ACTIVITY_MAX + 4}`);
    expect(new Set(read.map((e) => e.id)).size).toBe(ACTIVITY_MAX);
    expect((s.data[ACTIVITY_KEY] as unknown[]).length).toBe(ACTIVITY_MAX);
    expect(seen).toHaveLength(ACTIVITY_MAX + 5);
    // A new log over the same storage reads it back; clearing empties it.
    const again = new ActivityLog({ local: s });
    expect((await again.read())[0]!.title).toBe(`u${ACTIVITY_MAX + 4}`);
    await again.clear();
    expect(await new ActivityLog({ local: s }).read()).toEqual([]);
  });

  it('drops damaged stored entries and trims long text', async () => {
    const good = { id: 1, at: 1, kind: 'settings', level: 'info', title: 'ok', detail: '' };
    const s = store({ [ACTIVITY_KEY]: [good, { id: 'x' }, null, { ...good, kind: 'evil' }, 5] });
    const log = new ActivityLog({ local: s, now: () => 2 });
    expect(await log.read()).toEqual([good]);
    const e = await log.add('settings', 'info', 'x'.repeat(500), 'y'.repeat(5000));
    expect(e.title).toHaveLength(200);
    expect(e.detail).toHaveLength(1000);
    expect(await new ActivityLog({ local: store({ [ACTIVITY_KEY]: 'junk' }) }).read()).toEqual([]);
  });
});

describe('Notifier', () => {
  function setup(opts: { declared?: boolean; granted?: boolean; prefs?: NotificationPrefs } = {}) {
    let now = 0;
    const created: { id: string; title: string; message: string }[] = [];
    const api = createFakeApi({
      manifest: { optional_permissions: opts.declared === false ? [] : ['notifications'] },
      granted: { permissions: opts.granted === false ? [] : ['notifications'] },
      extra: {
        notifications: {
          create: (id: string, o: { title: string; message: string }) => {
            created.push({ id, title: o.title, message: o.message });
            return Promise.resolve(id);
          },
        },
      },
    });
    const prefs = opts.prefs ?? defaultNotificationPrefs();
    const n = new Notifier(
      api,
      () => Promise.resolve(prefs),
      () => now,
    );
    const entry = (kind: 'download-warning' | 'list-failure' | 'list-update' | 'threat-blocked', id = 1) => ({
      id,
      at: 0,
      kind,
      level: 'warning' as const,
      title: 'T',
      detail: 'D',
    });
    return { n, created, entry, advance: (ms: number) => (now += ms) };
  }

  it('notifies only allowed kinds, once per quiet period per kind', async () => {
    const { n, created, entry, advance } = setup();
    expect(await n.maybeNotify(entry('list-update'))).toBe(false);
    expect(await n.maybeNotify(entry('threat-blocked'))).toBe(false); // the user sees the blocked page
    expect(await n.maybeNotify(entry('download-warning', 1))).toBe(true);
    expect(await n.maybeNotify(entry('download-warning', 2))).toBe(false);
    expect(await n.maybeNotify(entry('list-failure', 3))).toBe(true);
    advance(NOTIFY_QUIET_MS);
    expect(await n.maybeNotify(entry('download-warning', 4))).toBe(true);
    expect(created.map((c) => c.id)).toEqual(['noad-activity-1', 'noad-activity-3', 'noad-activity-4']);
    expect(created[0]).toMatchObject({ title: 'NoAd: T', message: 'D' });
  });

  it('respects preferences and the permission', async () => {
    const off = setup({ prefs: { security: false, listFailures: true } });
    expect(await off.n.maybeNotify(off.entry('download-warning'))).toBe(false);
    expect(await off.n.maybeNotify(off.entry('list-failure'))).toBe(true);
    const ungranted = setup({ granted: false });
    expect(await ungranted.n.permission()).toBe('not-granted');
    expect(await ungranted.n.maybeNotify(ungranted.entry('download-warning'))).toBe(false);
    const undeclared = setup({ declared: false });
    expect(await undeclared.n.permission()).toBe('unsupported');
  });
});

describe('keyboard commands', () => {
  async function setup() {
    const api = createFakeApi();
    const opened: string[] = [];
    const reloaded: number[] = [];
    const picked: number[] = [];
    api.tabs.create = (p) => {
      opened.push(p.url!);
      return Promise.resolve({});
    };
    api.tabs.reload = (id) => {
      reloaded.push(id);
      return Promise.resolve();
    };
    const config = new ConfigRepository(memoryStorageArea());
    await config.load();
    const logs: string[] = [];
    const deps = {
      api,
      config,
      change: (w: () => Promise<unknown>) => w(),
      startPicker: (id: number) => Promise.resolve(void picked.push(id)),
      log: (t: string) => void logs.push(t),
    };
    return { deps, config, opened, reloaded, picked, logs };
  }

  it('opens pages, pauses and resumes the tab site, toggles protection and starts the picker', async () => {
    const h = await setup();
    expect(await runCommand(h.deps, 'open-dashboard')).toBe(true);
    expect(await runCommand(h.deps, 'open-logger')).toBe(true);
    expect(h.opened).toEqual([
      'chrome-extension://test-extension-id/dashboard.html',
      'chrome-extension://test-extension-id/dashboard.html#logger',
    ]);

    const tab = { id: 4, url: 'https://news.example.com/a' };
    await runCommand(h.deps, 'pause-site', tab);
    expect((await h.config.load()).config.protection.pausedSites).toEqual(['news.example.com']);
    await h.config.setSitePaused('news.example.com', false);
    await h.config.setSitePaused('example.com', true);
    await runCommand(h.deps, 'pause-site', tab); // resumes the covering entry
    expect((await h.config.load()).config.protection.pausedSites).toEqual([]);
    expect(h.reloaded).toEqual([4, 4]);
    await runCommand(h.deps, 'pause-site', { id: 5, url: 'chrome://settings' });
    expect(h.reloaded).toEqual([4, 4]);

    await runCommand(h.deps, 'toggle-protection');
    expect((await h.config.load()).config.protection.enabled).toBe(false);
    await runCommand(h.deps, 'toggle-protection');
    expect((await h.config.load()).config.protection.enabled).toBe(true);

    await runCommand(h.deps, 'start-picker', tab);
    await runCommand(h.deps, 'start-picker', { id: 9, url: 'about:blank' });
    expect(h.picked).toEqual([4]);
    expect(await runCommand(h.deps, 'toggle-reader', tab)).toBe(false);
    expect(h.logs).toEqual([
      'Paused on news.example.com (shortcut)',
      'Resumed on example.com (shortcut)',
      'Protection turned off everywhere (shortcut)',
      'Protection turned on (shortcut)',
    ]);
  });
});
