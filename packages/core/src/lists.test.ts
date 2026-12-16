import { describe, expect, it, vi } from 'vitest';
import { type EnforcementBackend, memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import type { ListSelection } from '@noad/catalog';
import { ListManager, ListStore, sha256Hex } from '@noad/filter-list-manager';
import type { BackendStatus, ProtectionSettings } from '@noad/shared-types';
import { ConfigRepository, MemoryBlobStore } from '@noad/storage';
import { LIST_UPDATE_ALARM, startBackground } from './index.ts';
import { StatsRecorder } from './stats.ts';

const EASYLIST_URL = 'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt';
const CUSTOM_URL = 'https://lists.example/mine.txt';

function rules(prefix: string, n: number): string {
  return Array.from({ length: n }, (_, i) => `||${prefix}${i}.example^`).join('\n');
}
const BUNDLED = rules('bundled', 150);

function harness(routes: Record<string, () => Response>, granted: string[] = []) {
  const api = createFakeApi({ id: 'x', granted: { origins: granted } });
  const alarmListeners: ((a: { name: string }) => void)[] = [];
  const created: string[] = [];
  api.alarms = {
    create: (name) => {
      created.push(name);
      return Promise.resolve();
    },
    get: () => Promise.resolve(undefined),
    onAlarm: {
      addListener: (cb) => alarmListeners.push(cb),
      removeListener: () => undefined,
    },
  };
  const applied: { settings: ProtectionSettings; lists: ListSelection | undefined }[] = [];
  const refreshed: string[][] = [];
  const status: BackendStatus = { kind: 'webrequest', ready: true, active: [], rules: null, error: null };
  const backend: EnforcementBackend = {
    kind: 'webrequest',
    apply: (settings, lists) => {
      applied.push({ settings, lists });
      return Promise.resolve();
    },
    refresh: (ids) => {
      refreshed.push([...ids]);
      return Promise.resolve();
    },
    status: () => status,
  };
  const fetch = vi.fn((input: RequestInfo | URL) => {
    const url = new Request(input).url;
    const route = routes[url];
    return Promise.resolve(route ? route() : new Response('', { status: 404 }));
  }) as unknown as typeof globalThis.fetch;
  const manager = new ListManager({
    store: new ListStore(new MemoryBlobStore()),
    fetch,
    loadBundled: () => Promise.resolve(BUNDLED),
    bundledSha: () => sha256Hex(BUNDLED),
    activate: (ids) => backend.refresh(ids),
  });
  const config = new ConfigRepository(memoryStorageArea());
  startBackground({
    api,
    target: 'firefox',
    config,
    env: {},
    backend,
    stats: new StatsRecorder({ local: memoryStorageArea(), flushDelayMs: 60_000 }),
    lists: {
      manager,
      bundledInfo: async () => ({ sha256: await sha256Hex(BUNDLED), fetchedAt: '2026-12-15T00:00:00Z' }),
    },
  });
  const call = async (method: string, params?: unknown): Promise<unknown> => {
    const listeners = (api.runtime.onMessage as unknown as { listeners: ((...a: unknown[]) => boolean)[] })
      .listeners;
    return new Promise((resolve, reject) => {
      listeners[0]!(
        { noad: 1, method, params },
        { id: 'x', url: api.runtime.getURL('dashboard.html') },
        (res: { ok: boolean; result?: unknown; error?: { message: string } }) =>
          res.ok ? resolve(res.result) : reject(new Error(res.error?.message)),
      );
    });
  };
  return { api, call, applied, refreshed, created, alarmListeners, config, fetch };
}

const text = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/plain' } });

interface Row {
  id: string;
  enabled: boolean;
  inUse: boolean;
  kind: string;
  active: { source: string; rules: number | null } | null;
  canRollback: boolean;
  held: unknown;
  lastError: { code: string } | null;
}
interface Overview {
  autoUpdate: boolean;
  lists: Row[];
}
interface Summary {
  results: { id: string; outcome: string; problems: { code: string }[] }[];
  overview: Overview;
}
const row = (o: Overview, id: string) => o.lists.find((r) => r.id === id)!;

describe('list management (background)', () => {
  it('lists the catalogue with bundled versions and registers the update alarm', async () => {
    const h = harness({});
    const o = (await h.call('lists.get')) as Overview;
    expect(o.autoUpdate).toBe(true);
    expect(row(o, 'easylist')).toMatchObject({
      kind: 'catalog',
      enabled: true,
      inUse: true,
      canRollback: false,
    });
    expect(row(o, 'easylist').active?.source).toBe('bundled');
    expect(row(o, 'ubo-annoyances').inUse).toBe(false); // Strong and up
    await new Promise((r) => setTimeout(r, 0));
    expect(h.created).toEqual([LIST_UPDATE_ALARM]);
  });

  it('updates a list on request and can roll it back', async () => {
    const h = harness({ [EASYLIST_URL]: text(rules('new', 160)) });
    const s = (await h.call('lists.update', { ids: ['easylist'] })) as Summary;
    expect(s.results).toEqual([{ id: 'easylist', outcome: 'updated', problems: [] }]);
    expect(h.refreshed).toEqual([['easylist']]);
    expect(row(s.overview, 'easylist')).toMatchObject({
      active: { source: 'download', rules: 160 },
      canRollback: true,
    });
    const back = (await h.call('lists.rollback', { id: 'easylist' })) as Overview;
    expect(row(back, 'easylist').active?.source).toBe('bundled');
    expect(h.refreshed).toHaveLength(2);
  });

  it('turns catalogue lists off and on', async () => {
    const h = harness({});
    const o = (await h.call('lists.setEnabled', { id: 'easyprivacy', enabled: false })) as Overview;
    expect(row(o, 'easyprivacy')).toMatchObject({ enabled: false, inUse: false });
    expect(h.applied.at(-1)?.lists?.disabled).toEqual(['easyprivacy']);
    await h.call('lists.setEnabled', { id: 'easyprivacy', enabled: true });
    expect(h.applied.at(-1)?.lists?.disabled).toEqual([]);
  });

  it('subscribes to a custom URL only when its host is allowed', async () => {
    const h = harness({ [CUSTOM_URL]: text(rules('mine', 3)) });
    await expect(h.call('lists.addCustom', { title: 'Mine', url: CUSTOM_URL })).rejects.toThrow(
      /allow access/,
    );
    await expect(
      h.call('lists.addCustom', { title: 'Mine', url: 'http://lists.example/x' }),
    ).rejects.toThrow();

    const ok = harness({ [CUSTOM_URL]: text(rules('mine', 3)) }, ['https://lists.example/*']);
    const s = (await ok.call('lists.addCustom', { title: 'Mine', url: CUSTOM_URL })) as Summary;
    expect(s.results[0]?.outcome).toBe('updated');
    const custom = s.overview.lists.find((r) => r.kind === 'custom')!;
    expect(custom).toMatchObject({ enabled: true, inUse: true });
    expect(ok.applied.at(-1)?.lists?.custom).toEqual([custom.id]);
    await expect(ok.call('lists.addCustom', { title: 'Again', url: CUSTOM_URL })).rejects.toThrow(/already/);

    const removed = (await ok.call('lists.removeCustom', { id: custom.id })) as Overview;
    expect(removed.lists.some((r) => r.kind === 'custom')).toBe(false);
    expect(ok.applied.at(-1)?.lists?.custom).toEqual([]);
  });

  it('keeps a failed custom subscription without enforcing it', async () => {
    const h = harness({ [CUSTOM_URL]: () => new Response('<!doctype html>oops') }, [
      'https://lists.example/*',
    ]);
    const s = (await h.call('lists.addCustom', { title: 'Mine', url: CUSTOM_URL })) as Summary;
    expect(s.results[0]).toMatchObject({ outcome: 'failed', problems: [{ code: 'not-a-list-html' }] });
    const custom = s.overview.lists.find((r) => r.kind === 'custom')!;
    expect(custom).toMatchObject({ inUse: false, active: null, lastError: { code: 'not-a-list-html' } });
  });

  it('imports a list from a file; rejects non-lists without keeping an entry', async () => {
    const h = harness({});
    const s = (await h.call('lists.importCustom', {
      title: 'File',
      text: '||a.example^\n||b.example^\n',
    })) as Summary;
    expect(s.results[0]?.outcome).toBe('updated');
    expect(s.overview.lists.filter((r) => r.kind === 'custom')).toHaveLength(1);
    await expect(h.call('lists.importCustom', { title: 'Bad', text: '<html><body>' })).rejects.toThrow();
    const o = (await h.call('lists.get')) as Overview;
    expect(o.lists.filter((r) => r.kind === 'custom')).toHaveLength(1);
    await expect(h.call('lists.removeCustom', { id: 'easylist' })).rejects.toThrow(/turned off/);
  });

  it('holds a suspicious update and applies it when accepted', async () => {
    const h = harness({ [EASYLIST_URL]: text(rules('tiny', 10)) });
    const s = (await h.call('lists.update', { ids: ['easylist'] })) as Summary;
    expect(s.results[0]).toMatchObject({ outcome: 'held', problems: [{ code: 'shrank' }] });
    expect(row(s.overview, 'easylist').held).not.toBeNull();
    expect(h.refreshed).toEqual([]);
    const a = (await h.call('lists.acceptHeld', { id: 'easylist' })) as Summary;
    expect(a.results[0]?.outcome).toBe('updated');
    expect(row(a.overview, 'easylist')).toMatchObject({ held: null, active: { rules: 10 } });
  });

  it('runs due updates from the alarm unless automatic updates are off', async () => {
    const h = harness({ [EASYLIST_URL]: text(rules('new', 160)) });
    await h.call('lists.setAutoUpdate', { enabled: false });
    h.alarmListeners[0]!({ name: LIST_UPDATE_ALARM });
    await new Promise((r) => setTimeout(r, 20));
    expect(h.fetch).not.toHaveBeenCalled();
    await h.call('lists.setAutoUpdate', { enabled: true });
    h.alarmListeners[0]!({ name: LIST_UPDATE_ALARM });
    await vi.waitFor(() => expect(h.refreshed.length).toBeGreaterThan(0));
    // Medium: six catalogue lists are due; only EasyList answers here.
    await vi.waitFor(() => expect(vi.mocked(h.fetch).mock.calls.length).toBe(6));
  });

  it('reports list intelligence over every list with a version, cached per version', async () => {
    const h = harness({ [CUSTOM_URL]: text(`! Title: Mine\n${BUNDLED}\n||extra.example^\n`) }, [
      'https://lists.example/*',
    ]);
    await h.call('lists.addCustom', { title: 'Mine', url: CUSTOM_URL });
    type Intel = {
      lists: { id: string; unique: number }[];
      warnings: { code: string; listIds: string[] }[];
    };
    const first = (await h.call('lists.intelligence')) as Intel;
    // Every catalogue list is the same bundled text here: all near-duplicates of each other.
    const custom = first.lists.find((l) => l.id.startsWith('custom-'))!;
    expect(custom.unique).toBe(1);
    expect(first.lists).toHaveLength(12);
    expect(first.warnings.some((w) => w.code === 'duplicate-list' && w.listIds.includes(custom.id))).toBe(
      true,
    );
    expect(await h.call('lists.intelligence')).toBe(first); // same versions: cached
  });

  it('previews and applies a uBlock Origin backup, and the previous configuration can be restored', async () => {
    const h = harness({ [CUSTOM_URL]: text(`! Title: Mine\n${rules('mine', 120)}\n`) }, [
      'https://lists.example/*',
    ]);
    const backup = JSON.stringify({
      version: '1.67.0',
      selectedFilterLists: [
        'user-filters',
        'easylist',
        'ublock-badware',
        CUSTOM_URL,
        'https://other.example/x.txt',
      ],
      whitelist: ['chrome-extension-scheme', 'news.example'],
      userFilters: '||mine.example^\n',
    });
    type Plan = { mode: string; turnOff: string[]; customLists: { url: string; allowed: boolean }[] };
    const plan = (await h.call('backup.preview', { text: backup })) as Plan;
    expect(plan.mode).toBe('strong');
    expect(plan.customLists).toEqual([
      { title: 'lists.example', url: CUSTOM_URL, allowed: true },
      { title: 'other.example', url: 'https://other.example/x.txt', allowed: false },
    ]);
    // Previewing changes nothing.
    expect((await h.config.load()).config.protection.mode).toBe('medium');

    type Result = {
      backupKey: string;
      items: { source: string; status: string; detail: string }[];
      overview: Overview;
    };
    const result = (await h.call('backup.apply', {
      text: backup,
      choose: {
        lists: true,
        customLists: plan.customLists.map((l) => l.url),
        userRules: true,
        pausedSites: true,
      },
    })) as Result;
    const { config } = await h.config.load();
    expect(config.protection.mode).toBe('strong');
    expect(config.protection.pausedSites).toEqual(['news.example']);
    expect(config.lists.disabled).toEqual([...plan.turnOff].sort());
    expect(config.lists.custom.map((c) => c.title)).toEqual([
      'lists.example',
      'other.example',
      'uBlock Origin – My filters',
    ]);
    const customRows = result.overview.lists.filter((r) => r.kind === 'custom');
    expect(customRows.map((r) => r.active?.source ?? null)).toEqual(['download', null, 'file']);
    expect(result.items.find((i) => i.source === 'other.example')?.detail).toMatch(
      /allow NoAd to access other\.example/,
    );

    // Undo: the configuration from before the import comes back.
    const backups = (await h.call('config.backups')) as { key: string }[];
    expect(backups[0]?.key).toBe(result.backupKey);
    const restored = (await h.call('config.restore', { key: result.backupKey })) as {
      settings: { mode: string };
    };
    expect(restored.settings.mode).toBe('medium');
    expect((await h.config.load()).config.lists.custom).toEqual([]);
  });
});
