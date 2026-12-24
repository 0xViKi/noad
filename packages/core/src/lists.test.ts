import { describe, expect, it, vi } from 'vitest';
import { type EnforcementBackend, memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import type { ListSelection } from '@noad/catalog';
import { ListManager, ListStore, sha256Hex } from '@noad/filter-list-manager';
import type { BackendStatus, ProtectionSettings } from '@noad/shared-types';
import { ConfigRepository, MemoryBlobStore } from '@noad/storage';
import { LIST_UPDATE_ALARM, RequestLogger, startBackground } from './index.ts';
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
    clear: () => Promise.resolve(true),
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
  // The element picker: page scripts and stylesheets go to fake tabs.
  const injected: { tabId: number; files?: string[]; args?: unknown[]; css?: string; removed?: true }[] = [];
  api.tabs.get = (tabId) =>
    Promise.resolve({ id: tabId, url: tabId === 7 ? 'https://www.news.example/a' : 'about:blank' });
  api.scripting = {
    executeScript: (d: { target: { tabId: number }; files?: string[]; args?: unknown[] }) => {
      injected.push({
        tabId: d.target.tabId,
        ...(d.files ? { files: d.files } : {}),
        ...(d.args ? { args: d.args } : {}),
      });
      return Promise.resolve([]);
    },
    insertCSS: (d: { target: { tabId: number }; css: string }) => {
      injected.push({ tabId: d.target.tabId, css: d.css });
      return Promise.resolve();
    },
    removeCSS: (d: { target: { tabId: number }; css: string }) => {
      injected.push({ tabId: d.target.tabId, css: d.css, removed: true });
      return Promise.resolve();
    },
  };
  const logger = new RequestLogger({ isOwnUrl: () => false });
  const config = new ConfigRepository(memoryStorageArea());
  startBackground({
    logger,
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
  const call = async (
    method: string,
    params?: unknown,
    sender: Record<string, unknown> = { id: 'x', url: api.runtime.getURL('dashboard.html') },
  ): Promise<unknown> => {
    const listeners = (api.runtime.onMessage as unknown as { listeners: ((...a: unknown[]) => boolean)[] })
      .listeners;
    return new Promise((resolve, reject) => {
      listeners[0]!(
        { noad: 1, method, params },
        sender,
        (res: { ok: boolean; result?: unknown; error?: { message: string } }) =>
          res.ok ? resolve(res.result) : reject(new Error(res.error?.message)),
      );
    });
  };
  return { api, call, applied, refreshed, created, alarmListeners, config, fetch, injected, logger };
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
    expect(await h.call('activity.read')).toEqual([
      expect.objectContaining({ kind: 'list-update', level: 'info', title: 'List updated: EasyList' }),
    ]);
  });

  it('turns catalogue lists off and on', async () => {
    const h = harness({});
    const o = (await h.call('lists.setEnabled', { id: 'easyprivacy', enabled: false })) as Overview;
    expect(row(o, 'easyprivacy')).toMatchObject({ enabled: false, inUse: false });
    expect(h.applied.at(-1)?.lists?.disabled?.toSorted()).toEqual([
      'easyprivacy',
      'hagezi-pro',
      'noad-session-recorders',
    ]);
    await h.call('lists.setEnabled', { id: 'easyprivacy', enabled: true });
    expect(h.applied.at(-1)?.lists?.disabled?.toSorted()).toEqual(['hagezi-pro', 'noad-session-recorders']);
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
    const [entry] = (await h.call('activity.read')) as { kind: string; title: string; detail: string }[];
    expect(entry).toMatchObject({ kind: 'list-failure', title: 'List update failed: Mine' });
    expect(entry!.detail).toMatch(/^Mine: /);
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
    // Medium: sixteen catalogue lists are due (four are NoAd's own); only EasyList answers here.
    await vi.waitFor(() => expect(vi.mocked(h.fetch).mock.calls.length).toBe(16));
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
    expect(first.lists).toHaveLength(24); // 23 catalogue lists (four are NoAd's own) and the custom one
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
        'ublock-annoyances',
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

  it('saves element-picker filters to My filters with the session token only', async () => {
    const h = harness({});
    await h.call('lists.get');
    expect(await h.call('myFilters.get')).toEqual({ filters: [] });
    expect(await h.call('picker.start', { tabId: 7 })).toEqual({ started: true });
    expect(h.injected[0]).toEqual({ tabId: 7, files: ['picker.js'] });
    const [token, host, domain] = h.injected[1]!.args as [string, string, string];
    expect(token).toMatch(/^[a-z0-9]{32}$/);
    expect([host, domain]).toEqual(['www.news.example', 'news.example']);
    await expect(h.call('picker.start', { tabId: 8 })).rejects.toThrow(/web pages/);

    // The picker's page script: the tab's top frame (a content script).
    const panel = {
      id: 'x',
      url: 'https://www.news.example/a',
      frameId: 0,
      tab: { id: 7, url: 'https://www.news.example/a' },
    };
    const save = (filter: string, t = token, sender: Record<string, unknown> = panel) =>
      h.call('picker.save', { token: t, filter }, sender);
    // Wrong token, another tab, another page, a sub-frame, not a content script.
    await expect(save('news.example##.ad', 'z'.repeat(32))).rejects.toThrow(/session has ended/);
    await expect(
      save('news.example##.ad', token, { ...panel, tab: { id: 9, url: panel.tab.url } }),
    ).rejects.toThrow(/session has ended/);
    await expect(
      save('news.example##.ad', token, { ...panel, tab: { id: 7, url: 'https://evil.example/' } }),
    ).rejects.toThrow(/page changed/);
    await expect(save('news.example##.ad', token, { ...panel, frameId: 3 })).rejects.toThrow(
      /session has ended/,
    );
    await expect(save('news.example##.ad', token, { id: 'x', url: panel.url })).rejects.toThrow();
    // Checked again here, whatever the panel allowed.
    await expect(save('##.ad')).rejects.toThrow(/every site/);
    await expect(save('other.example##.ad')).rejects.toThrow(/not this site/);
    await expect(save('news.example#@#.ad')).rejects.toThrow(/exceptions/);
    await expect(save('news.example##+js(set-constant, a, 1)')).rejects.toThrow(/hiding filters only/);
    await expect(save('@@||ads.example^')).rejects.toThrow(/exceptions/);

    expect(await save('news.example##.ad')).toEqual({ filter: 'news.example##.ad', kind: 'cosmetic' });
    expect(h.injected.at(-1)).toEqual({ tabId: 7, css: '.ad{display:none!important}\n' });
    expect(await save('||ads.example/banner.png')).toEqual({
      filter: '||ads.example/banner.png',
      kind: 'network',
    });
    expect(await save('news.example##.ad')).toEqual({ filter: 'news.example##.ad', kind: 'cosmetic' }); // no duplicate
    expect(await h.call('myFilters.get')).toEqual({
      filters: ['news.example##.ad', '||ads.example/banner.png'],
    });
    const overview = (await h.call('lists.get')) as Overview;
    expect(row(overview, 'custom-myfilters')).toMatchObject({ enabled: true, active: { rules: 2 } });

    expect(await h.call('picker.undo', { token, filter: 'news.example##.ad' }, panel)).toEqual({
      removed: true,
    });
    expect(h.injected.at(-1)).toEqual({ tabId: 7, css: '.ad{display:none!important}\n', removed: true });
    expect(await h.call('myFilters.remove', { filter: '||ads.example/banner.png' })).toEqual({ filters: [] });
    // The empty list is gone.
    expect(((await h.call('lists.get')) as Overview).lists.some((r) => r.id === 'custom-myfilters')).toBe(
      false,
    );
  });

  it('exports a full NoAd backup and imports it back, with a restore point', async () => {
    const h = harness({});
    await h.call('lists.get');
    await h.call('myFilters.add', { filter: '||ads.example^' });
    await h.call('lists.importCustom', { title: 'Local', text: rules('local', 20) });
    await h.call('protection.update', { mode: 'strong' });
    await h.call('onboarding.complete');
    const file = (await h.call('backup.export')) as {
      format: string;
      config: { protection: { mode: string }; lists: { custom: { id: string; title: string }[] } };
      localLists: { id: string; text: string }[];
    };
    expect(file.format).toBe('noad-backup');
    expect(file.config.lists.custom.map((c) => c.title).sort()).toEqual(['Local', 'My filters']);
    expect(file.localLists.map((l) => l.id)).toContain('custom-myfilters');
    // The file also names a list to download from a host NoAd may not access.
    file.config.lists.custom.push({
      id: 'custom-remote',
      title: 'Remote',
      url: CUSTOM_URL,
      enabled: true,
      addedAt: 1,
    } as never);

    // Change things, then bring the file back.
    await h.call('myFilters.remove', { filter: '||ads.example^' });
    await h.call('protection.update', { mode: 'light' });
    const local = file.config.lists.custom.find((c) => c.title === 'Local')!.id;
    await h.call('lists.removeCustom', { id: local });
    const onboarded = (await h.config.load()).config.onboarding.completedAt;
    await h.call('myFilters.add', { filter: '||mine.example^' });

    // Preview first: nothing changes yet.
    const preview = (await h.call('backup.importPreview', { text: JSON.stringify(file) })) as {
      items: { kind: string; area: string; text: string }[];
      myFilters: { added: number; removed: number };
    };
    expect(preview.items).toContainEqual({
      kind: 'change',
      area: 'Protection',
      text: 'Mode: light → strong',
    });
    expect(preview.items).toContainEqual({ kind: 'added', area: 'Lists', text: 'Custom list Local' });
    expect(preview.myFilters).toMatchObject({ added: 1, removed: 1 });
    expect((await h.config.load()).config.protection.mode).toBe('light');

    const result = (await h.call('backup.import', { text: JSON.stringify(file) })) as {
      backupKey: string;
      problems: string[];
    };
    expect(result.problems).toEqual([expect.stringMatching(/^Remote: allow NoAd to access lists\.example/)]);
    expect(await h.call('myFilters.get')).toEqual({ filters: ['||ads.example^'] });
    // The My filters text it replaced is a version.
    const view = (await h.call('myFilters.view')) as { versions: { at: number; reason: string }[] };
    expect(view.versions[0]?.reason).toBe('backup import');
    expect(await h.call('myFilters.version', { at: view.versions[0]!.at })).toEqual({
      text: '||mine.example^',
    });
    const { config } = await h.config.load();
    expect(config.protection.mode).toBe('strong');
    expect(config.onboarding.completedAt).toBe(onboarded);
    const overview = (await h.call('lists.get')) as Overview;
    expect(row(overview, local)).toMatchObject({ active: { rules: 20 } });
    // The settings it replaced can be restored.
    expect(((await h.call('config.backups')) as { key: string }[]).map((b) => b.key)).toContain(
      result.backupKey,
    );
    await h.call('config.restore', { key: result.backupKey });
    expect((await h.config.load()).config.protection.mode).toBe('light');

    await expect(h.call('backup.import', { text: 'nope' })).rejects.toThrow(/not JSON/);
    await expect(h.call('backup.import', { text: '{"format":"other"}' })).rejects.toThrow(
      /not a NoAd backup/,
    );
    await expect(
      h.call('backup.import', { text: JSON.stringify({ ...file, config: { schemaVersion: 99 } }) }),
    ).rejects.toThrow(/newer version/);
    await expect(
      h.call('backup.import', { text: JSON.stringify({ ...file, config: { schemaVersion: 8, ui: 1 } }) }),
    ).rejects.toThrow(/no valid NoAd settings/);
  });

  it('rule editor: saves the whole text with comments, refuses errors, keeps versions', async () => {
    type View = { text: string; rules: number; versions: { at: number; rules: number; reason: string }[] };
    type Save = { saved: boolean; view: View; problems: { line: number; severity: string }[] };
    const h = harness({});
    await h.call('lists.get');
    expect(await h.call('myFilters.view')).toEqual({ text: '', rules: 0, versions: [] });

    const first = '!## Ads\n||ads.example^\n! a note\nnews.example##.ad  ';
    const r1 = (await h.call('myFilters.save', { text: first })) as Save;
    expect(r1.saved).toBe(true);
    expect(r1.view.text).toBe('!## Ads\n||ads.example^\n! a note\nnews.example##.ad');
    expect(r1.view.rules).toBe(2);
    expect(r1.problems).toEqual([{ line: 4, severity: 'warning', message: expect.any(String), code: null }]);
    expect(await h.call('myFilters.get')).toEqual({ filters: ['||ads.example^', 'news.example##.ad'] });

    // An error anywhere: nothing saved.
    const bad = (await h.call('myFilters.save', {
      text: `${first}\n||x^$nonsense\nx.example##+js(nowebrtc)`,
    })) as Save;
    expect(bad.saved).toBe(false);
    expect(bad.problems.filter((p) => p.severity === 'error').map((p) => p.line)).toEqual([5, 6]);
    expect(((await h.call('myFilters.view')) as View).rules).toBe(2);

    // The picker and the logger keep comments; each change leaves a version.
    await h.call('myFilters.add', { filter: '||more.example^' });
    const view = (await h.call('myFilters.view')) as View;
    expect(view.text).toBe('!## Ads\n||ads.example^\n! a note\nnews.example##.ad\n||more.example^');
    expect(view.versions.map((v) => v.rules)).toEqual([2]);
    expect(view.versions[0]!.reason).toMatch(/Added/);
    const { text: old } = (await h.call('myFilters.version', { at: view.versions[0]!.at })) as {
      text: string;
    };
    expect(old).toBe('!## Ads\n||ads.example^\n! a note\nnews.example##.ad');
    await expect(h.call('myFilters.version', { at: 1 })).rejects.toThrow(/no longer kept/);

    // Saving an empty text removes the list; the last text stays as a version.
    const empty = (await h.call('myFilters.save', { text: '' })) as Save;
    expect(empty.view).toMatchObject({ text: '', rules: 0 });
    expect(empty.view.versions).toHaveLength(2);
    expect(((await h.call('lists.get')) as Overview).lists.some((r) => r.id === 'custom-myfilters')).toBe(
      false,
    );
  });

  it('blocked domains: add by kind, move, remove, import; one NoAd list per kind', async () => {
    type View = { domains: { domain: string; kind: string }[]; max: number };
    type Change = { view: View; refused: { input: string; reason: string }[] };
    const h = harness({});
    await h.call('lists.get');
    expect(await h.call('myDomains.get')).toEqual({ domains: [], max: 10_000 });

    const a = (await h.call('myDomains.add', {
      domains: ['https://Ads.Example.com/x?y', 'co.uk', 'not a domain'],
      kind: 'ads',
    })) as Change;
    expect(a.view.domains).toEqual([{ domain: 'ads.example.com', kind: 'ads' }]);
    expect(a.refused.map((r) => r.input)).toEqual(['co.uk', 'not a domain']);
    const ids = () =>
      h
        .call('lists.get')
        .then((o) => (o as Overview).lists.filter((r) => r.id.startsWith('custom-mydomain')));
    expect((await ids()).map((r) => r.id)).toEqual(['custom-mydomainads']);

    // Adding as another kind moves it; the emptied list goes.
    const m = (await h.call('myDomains.add', { domains: ['ads.example.com'], kind: 'malware' })) as Change;
    expect(m.view.domains).toEqual([{ domain: 'ads.example.com', kind: 'malware' }]);
    expect((await ids()).map((r) => r.id)).toEqual(['custom-mydomainmal']);

    const i = (await h.call('myDomains.import', {
      text: '! comment\n0.0.0.0 t1.example t2.example\n||t3.example^\n# x\nbad_name\n',
      kind: 'privacy',
    })) as Change;
    expect(i.view.domains.map((d) => `${d.kind}:${d.domain}`)).toEqual([
      'malware:ads.example.com',
      'privacy:t1.example',
      'privacy:t2.example',
      'privacy:t3.example',
    ]);
    expect(i.refused.map((r) => r.input)).toEqual(['bad_name']);

    const r = (await h.call('myDomains.remove', { domain: 'ads.example.com' })) as Change;
    expect(r.view.domains).toHaveLength(3);
    expect((await ids()).map((x) => x.id)).toEqual(['custom-mydomainprv']);
    // Only NoAd's own pages.
    await expect(
      h.call(
        'myDomains.add',
        { domains: ['x.example'], kind: 'ads' },
        { id: 'x', url: 'https://evil.example/', tab: { id: 1 } },
      ),
    ).rejects.toThrow();
  });

  it('serves the request logger and saves logger rules to My filters', async () => {
    const h = harness({});
    await h.call('lists.get');
    const first = (await h.call('logger.read', { since: 0 })) as {
      entries: unknown[];
      rev: number;
      source: string;
      allSites: boolean;
    };
    expect(first).toMatchObject({ entries: [], source: 'engine', allSites: false, capacity: 5000 });
    h.logger.request({ requestId: '1', url: 'https://ads.example/a.js', type: 'script', tabId: 2 });
    const next = (await h.call('logger.read', { since: first.rev })) as { entries: { url: string }[] };
    expect(next.entries.map((e) => e.url)).toEqual(['https://ads.example/a.js']);
    expect(await h.call('logger.clear')).toEqual({ cleared: true });
    expect(((await h.call('logger.read', { since: 0 })) as { entries: unknown[] }).entries).toEqual([]);

    expect(await h.call('myFilters.add', { filter: '@@||cdn.example^$domain=news.example' })).toEqual({
      filters: ['@@||cdn.example^$domain=news.example'],
    });
    await expect(h.call('myFilters.add', { filter: 'news.example##.ad' })).rejects.toThrow(/element picker/);
    // Only NoAd's own pages may add rules.
    await expect(
      h.call(
        'myFilters.add',
        { filter: '||x.example^' },
        { id: 'x', url: 'https://evil.example/', tab: { id: 1 } },
      ),
    ).rejects.toThrow();
  });
});

describe('list recommendations (background)', () => {
  it('counts top-frame page facts only with the setting on; turning it off deletes them', async () => {
    const h = harness({});
    const page = { id: 'x', tab: { id: 3 }, frameId: 0, url: 'https://a.test/' };
    const report = (sender: Record<string, unknown>) =>
      h.call('page.report', { costMs: 1, passes: 1, consent: true, lang: 'de' }, sender);
    await report(page);
    expect(await h.call('recommendations.get')).toMatchObject({ enabled: false, pages: 0 });

    await h.call('config.update', { recommendations: { enabled: true } });
    for (let i = 0; i < 6; i++) await report(page);
    await report({ ...page, frameId: 4 }); // frames do not count
    const v = (await h.call('recommendations.get')) as { pages: number; items: { id: string }[] };
    expect(v.pages).toBe(6);
    expect(v.items.map((i) => i.id)).toEqual(['cookies']);

    // Strong mode uses the cookie list already.
    await h.call('protection.update', { mode: 'strong' });
    expect(((await h.call('recommendations.get')) as typeof v).items).toEqual([]);

    await h.call('config.update', { recommendations: { enabled: false } });
    await h.call('config.update', { recommendations: { enabled: true } });
    expect(((await h.call('recommendations.get')) as typeof v).pages).toBe(0);
  });
});
