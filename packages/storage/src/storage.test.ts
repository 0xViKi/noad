import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import {
  defaultConfig,
  defaultPrivacySettings,
  defaultUiSettings,
  defaultUiV16Additions,
} from '@noad/shared-types';
import {
  CONFIG_BACKUP_PREFIX,
  CONFIG_KEY,
  ConfigRepository,
  migrateConfigData,
  MAX_CONFIG_BACKUPS,
} from './config-repository.ts';
import { assertMigrationChain, migrate, type Migration } from './migrations.ts';

const clock = () => {
  let t = 1000;
  return () => ++t;
};

/** A v16/v17 ui object: the v16 additions plus the v14 style fields. */
function v17Ui(): Record<string, unknown> {
  return {
    theme: 'dark',
    mode: 'simple',
    modePicker: 'chip',
    siteLayout: 'cards',
    ...defaultUiV16Additions(),
  };
}

/** What the v17 → v18 → … → v22 migrations make of an older ui object. */
function v18Ui(ui: Record<string, unknown>): Record<string, unknown> {
  const { popupWidth: _width, motionFx: _fx, ...v16 } = defaultUiV16Additions();
  return {
    ...ui,
    ...v16,
    popupView: 'advanced',
    popupOpens: 'last',
    popupStart: 'last',
    switchStyle: 'segmented',
    notice: 'card',
  };
}

describe('migrate', () => {
  // A synthetic v1 -> v2 -> v3 chain to exercise the runner.
  const V3 = v.strictObject({ schemaVersion: v.literal(3), name: v.string(), tags: v.array(v.string()) });
  const chain: Migration[] = [
    { from: 1, describe: 'rename title->name', migrate: ({ title, ...rest }) => ({ ...rest, name: title }) },
    { from: 2, describe: 'add tags', migrate: (o) => ({ ...o, tags: [] }) },
  ];
  const opts = { migrations: chain, targetVersion: 3, schema: V3 };

  it('applies the full chain in order', () => {
    expect(migrate({ schemaVersion: 1, title: 'x' }, opts)).toEqual({
      status: 'ok',
      value: { schemaVersion: 3, name: 'x', tags: [] },
      applied: [1, 2],
    });
  });
  it('starts from the stored version', () => {
    expect(migrate({ schemaVersion: 2, name: 'y' }, opts)).toMatchObject({ status: 'ok', applied: [2] });
  });
  it('refuses newer data', () => {
    expect(migrate({ schemaVersion: 4 }, opts)).toEqual({ status: 'newer', version: 4 });
  });
  it('reports invalid input', () => {
    expect(migrate('garbage', opts).status).toBe('invalid');
    expect(migrate({ schemaVersion: 'one' }, opts).status).toBe('invalid');
    expect(migrate({ schemaVersion: 3, name: 1, tags: [] }, opts).status).toBe('invalid');
  });
  it('reports a throwing migration without partial results', () => {
    const bad: Migration[] = [
      {
        from: 1,
        describe: 'boom',
        migrate: () => {
          throw new Error('boom');
        },
      },
      chain[1]!,
    ];
    expect(migrate({ schemaVersion: 1, title: 'x' }, { ...opts, migrations: bad })).toEqual({
      status: 'migration-failed',
      from: 1,
      reason: 'boom',
    });
  });
  it('does not mutate the input', () => {
    const input = { schemaVersion: 1, title: 'x' };
    migrate(input, opts);
    expect(input).toEqual({ schemaVersion: 1, title: 'x' });
  });
  it('validates chain shape', () => {
    expect(() => assertMigrationChain(chain, 3)).not.toThrow();
    expect(() => assertMigrationChain([chain[1]!], 3)).toThrow();
    expect(() => assertMigrationChain(chain, 4)).toThrow();
  });
});

describe('ConfigRepository', () => {
  it('writes defaults on first run', async () => {
    const area = memoryStorageArea();
    const repo = new ConfigRepository(area);
    const loaded = await repo.load();
    expect(loaded).toEqual({ config: defaultConfig(), diagnostics: [], readOnly: false });
    expect(area.dump()[CONFIG_KEY]).toEqual(defaultConfig());
  });

  it('backs up corrupt data before resetting', async () => {
    const area = memoryStorageArea({ [CONFIG_KEY]: { schemaVersion: 22, ui: 'broken' } });
    const loaded = await new ConfigRepository(area, { now: clock() }).load();
    expect(loaded.diagnostics[0]?.code).toBe('NOAD-C001');
    const dump = area.dump();
    const backupKey = Object.keys(dump).find((k) => k.startsWith(CONFIG_BACKUP_PREFIX))!;
    expect(dump[backupKey]).toMatchObject({ data: { schemaVersion: 22, ui: 'broken' } });
    expect(dump[CONFIG_KEY]).toEqual(defaultConfig());
  });

  it('migrates a released v1 config to the current version, keeping settings and a backup', async () => {
    const v1 = {
      schemaVersion: 1,
      onboarding: { completedAt: 5 },
      ui: { theme: 'dark', mode: 'advanced' },
      stats: { retentionDays: 30, perSiteBreakdown: false },
      storage: { budgetMB: 200 },
    };
    const area = memoryStorageArea({ [CONFIG_KEY]: v1 });
    const loaded = await new ConfigRepository(area, { now: clock() }).load();
    expect(loaded.diagnostics).toEqual([]);
    expect(loaded.config).toEqual({
      ...v1,
      schemaVersion: 22,
      ui: v18Ui({ theme: 'dark', mode: 'advanced', modePicker: 'chip' }),
      notifications: { security: true, listFailures: true, popups: true, messages: true, openPopup: true },
      recommendations: { enabled: false },
      protection: {
        enabled: true,
        mode: 'medium',
        pausedSites: [],
        pauseUntil: {},
        sites: [],
        allowlistOnly: { enabled: false, hosts: [] },
        cnameUncloak: false,
      },
      lists: { autoUpdate: true, disabled: ['noad-session-recorders', 'hagezi-pro'], custom: [] },
      profiles: { protection: [], active: null, site: [] },
      privacy: defaultPrivacySettings(),
      reader: {
        defaults: {
          theme: 'auto',
          fontSize: 19,
          fontFamily: 'serif',
          lineHeight: 1.6,
          width: 'medium',
          images: 'full',
        },
        sites: [],
      },
      hiding: { annoyances: [], popups: [] },
      tours: { popup: true, dashboard: true, advanced: true },
    });
    expect(Object.keys(area.dump()).some((k) => k.startsWith(CONFIG_BACKUP_PREFIX))).toBe(true);
  });

  it('updates Reader view defaults and per-site settings', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    expect((await repo.updateReaderDefaults({ theme: 'dark', fontSize: 22 })).reader.defaults).toMatchObject({
      theme: 'dark',
      fontSize: 22,
      fontFamily: 'serif',
    });
    await repo.updateReaderSite('b.example', { auto: true });
    await repo.updateReaderSite('a.example', { selector: 'article.post', prefs: { width: 'wide' } });
    let sites = (await repo.updateReaderSite('a.example', { prefs: { theme: 'sepia' } })).reader.sites;
    expect(sites).toEqual([
      { host: 'a.example', auto: false, selector: 'article.post', prefs: { width: 'wide', theme: 'sepia' } },
      { host: 'b.example', auto: true },
    ]);
    // Clearing everything drops the entry.
    sites = (await repo.updateReaderSite('a.example', { selector: null, prefs: null })).reader.sites;
    expect(sites.map((s) => s.host)).toEqual(['b.example']);
    sites = (await repo.resetReaderSite('b.example')).reader.sites;
    expect(sites).toEqual([]);
  });

  it('updates the privacy guards', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    expect((await repo.updatePrivacy({ fingerprintGuard: true, scamGuard: false })).privacy).toEqual({
      ...defaultPrivacySettings(),
      fingerprintGuard: true,
      scamGuard: false,
    });
  });

  it('updates protection and paused sites', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    await repo.updateProtection({ mode: 'strong' });
    expect((await repo.updateProtection({ enabled: false })).protection).toMatchObject({
      enabled: false,
      mode: 'strong',
    });
    await repo.setSitePaused('example.com', true);
    // Already covered by example.com.
    expect((await repo.setSitePaused('www.example.com', true)).protection.pausedSites).toEqual([
      'example.com',
    ]);
    await repo.setSitePaused('a.test', true);
    // Resuming a subdomain removes the covering entry.
    expect((await repo.setSitePaused('www.example.com', false)).protection.pausedSites).toEqual(['a.test']);
    await expect(repo.setSitePaused('Bad Host', true)).rejects.toThrow();
  });

  it('migrates v3 to v6, keeping paused sites', async () => {
    const v3 = {
      ...defaultConfig(),
      schemaVersion: 3,
      protection: { enabled: true, mode: 'strong', pausedSites: ['a.test'] },
    };
    const area = memoryStorageArea({ [CONFIG_KEY]: v3 });
    const loaded = await new ConfigRepository(area, { now: clock() }).load();
    expect(loaded.config.protection).toEqual({
      enabled: true,
      mode: 'strong',
      pausedSites: ['a.test'],
      pauseUntil: {},
      sites: [],
      allowlistOnly: { enabled: false, hosts: [] },
      cnameUncloak: false,
    });
    expect(loaded.config.profiles).toEqual({ protection: [], active: null, site: [] });
  });

  it('pauses a site for a time, and ends the pause when due', async () => {
    let t = 1_000_000;
    const repo = new ConfigRepository(memoryStorageArea(), { now: () => t });
    await repo.setSitePaused('a.test', true, t + 60_000);
    await repo.setSitePaused('b.test', true);
    await expect(repo.setSitePaused('c.test', true, t - 1)).rejects.toThrow(/30 days/);
    await expect(repo.setSitePaused('c.test', true, t + 31 * 86_400_000)).rejects.toThrow(/30 days/);
    expect(await repo.expirePauses()).toBe(t + 60_000);
    t += 60_000;
    expect(await repo.expirePauses()).toBeNull();
    const p = (await repo.load()).config.protection;
    expect(p.pausedSites).toEqual(['b.test']);
    expect(p.pauseUntil).toEqual({});
    // Pausing again without a time makes a temporary pause permanent.
    await repo.setSitePaused('d.test', true, t + 1000);
    expect((await repo.setSitePaused('d.test', true)).protection.pauseUntil).toEqual({});
    // Resuming clears the expiry.
    await repo.setSitePaused('e.test', true, t + 1000);
    expect((await repo.setSitePaused('e.test', false)).protection.pauseUntil).toEqual({});
  });

  it('keeps a site mode; null returns the site to the global mode', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    let sites = (await repo.setSitePolicy('news.test', { mode: 'light' })).protection.sites ?? [];
    expect(sites).toEqual([expect.objectContaining({ host: 'news.test', mode: 'light' })]);
    sites =
      (await repo.setSitePolicy('news.test', { mode: 'aggressive', images: true })).protection.sites ?? [];
    expect(sites[0]).toMatchObject({ mode: 'aggressive', images: true });
    sites = (await repo.setSitePolicy('news.test', { mode: null })).protection.sites ?? [];
    expect(sites[0]).not.toHaveProperty('mode');
    // Only the mode was left: the entry goes.
    sites = (await repo.setSitePolicy('news.test', { images: false })).protection.sites ?? [];
    expect(sites).toEqual([]);
    expect((await repo.load()).config.protection.sites ?? []).toEqual([]);
  });

  it('keeps per-site settings: set, drop when default, deny ends a pause, reset', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    await repo.setSitePolicy('news.test', { scripts: true });
    await repo.setSitePolicy('a.test', { images: true, cosmetic: false });
    let sites = (await repo.load()).config.protection.sites ?? [];
    expect(sites.map((p) => p.host)).toEqual(['a.test', 'news.test']);
    expect(sites[1]).toEqual({
      host: 'news.test',
      scripts: true,
      images: false,
      frames: false,
      thirdParty: false,
      cosmetic: true,
      deny: false,
    });
    sites = (await repo.setSitePolicy('news.test', { scripts: false })).protection.sites ?? [];
    expect(sites.map((p) => p.host)).toEqual(['a.test']);
    await repo.setSitePaused('bad.test', true);
    const denied = await repo.setSitePolicy('bad.test', { deny: true });
    expect(denied.protection.pausedSites).toEqual([]);
    await repo.setSitePaused('a.test', true, Date.now() + 60_000);
    const reset = await repo.resetSite('a.test');
    expect(reset.protection.sites?.map((p) => p.host)).toEqual(['bad.test']);
    expect(reset.protection.pausedSites).toEqual([]);
    expect(reset.protection.pauseUntil).toEqual({});
    await expect(repo.setSitePolicy('Bad Host', { scripts: true })).rejects.toThrow();
  });

  it('updates list settings through the schema', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    const cfg = await repo.updateLists((l) => ({ ...l, disabled: ['ubo-annoyances'] }));
    expect(cfg.lists.disabled).toEqual(['ubo-annoyances']);
    await expect(
      repo.updateLists((l) => ({
        ...l,
        custom: [{ id: 'custom-1', title: 'x', url: 'http://evil.example/', enabled: true, addedAt: 0 }],
      })),
    ).rejects.toThrow();
    expect((await repo.load()).config.lists.custom).toEqual([]);
  });

  it('saves the configuration before a bulk change and can restore it', async () => {
    let t = 1000;
    const area = memoryStorageArea();
    const repo = new ConfigRepository(area, { now: () => t++ });
    await repo.updateProtection({ mode: 'light' });
    const { config, backupKey } = await repo.changeWithBackup((c) => ({
      ...c,
      protection: { ...c.protection, mode: 'strong', pausedSites: ['a.example'] },
    }));
    expect(config.protection.mode).toBe('strong');
    expect((await repo.backups()).map((b) => b.key)).toEqual([backupKey]);
    const restored = await repo.restoreBackup(backupKey);
    expect(restored.protection).toMatchObject({ mode: 'light', pausedSites: [] });
    // Restoring saved the replaced configuration too.
    expect(await repo.backups()).toHaveLength(2);
    await expect(repo.restoreBackup('config')).rejects.toThrow(/Not a configuration backup/);
    await area.set('config.backup.5', { savedAt: 5, data: { schemaVersion: 3, junk: true } });
    await expect(repo.restoreBackup('config.backup.5')).rejects.toThrow(/cannot be restored/);
  });

  it('never overwrites data from a newer version', async () => {
    const future = { schemaVersion: 99, something: true };
    const area = memoryStorageArea({ [CONFIG_KEY]: future });
    const repo = new ConfigRepository(area);
    const loaded = await repo.load();
    expect(loaded.readOnly).toBe(true);
    expect(loaded.diagnostics[0]?.code).toBe('NOAD-C003');
    await expect(repo.update({ ui: { theme: 'dark' } })).rejects.toThrow(/read-only/);
    expect(area.dump()[CONFIG_KEY]).toEqual(future);
  });

  it('applies patches and persists them', async () => {
    const area = memoryStorageArea();
    const repo = new ConfigRepository(area);
    const next = await repo.update({ ui: { theme: 'dark' }, stats: { retentionDays: 7 } });
    expect(next.ui).toEqual(defaultUiSettings());
    expect(next.stats.retentionDays).toBe(7);
    expect(await new ConfigRepository(area).load()).toMatchObject({ config: next });
  });

  it('serialises concurrent updates', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    await Promise.all([repo.update({ ui: { theme: 'dark' } }), repo.update({ ui: { mode: 'advanced' } })]);
    expect((await repo.load()).config.ui).toEqual({ ...defaultUiSettings(), mode: 'advanced' });
  });

  it('records onboarding completion time', async () => {
    const repo = new ConfigRepository(memoryStorageArea(), { now: () => 5 });
    expect((await repo.markOnboardingComplete()).onboarding.completedAt).toBe(5);
  });

  it('keeps a bounded number of backups', async () => {
    const area = memoryStorageArea();
    const now = clock();
    for (let i = 0; i < MAX_CONFIG_BACKUPS + 3; i++) {
      await area.set(CONFIG_KEY, 'corrupt');
      await new ConfigRepository(area, { now }).load();
    }
    const backups = (await area.keys()).filter((k) => k.startsWith(CONFIG_BACKUP_PREFIX));
    expect(backups).toHaveLength(MAX_CONFIG_BACKUPS);
  });
});

describe('config v11: dark becomes the default theme', () => {
  const v10 = (theme: string) => ({ ...defaultConfig(), schemaVersion: 10, ui: { theme, mode: 'simple' } });
  it('turns the old default "system" into "dark", keeps an explicit light or dark', () => {
    expect(defaultConfig().ui.theme).toBe('dark');
    expect(migrateConfigData(v10('system')).config.ui.theme).toBe('dark');
    expect(migrateConfigData(v10('light')).config.ui.theme).toBe('light');
    expect(migrateConfigData(v10('dark')).config).toMatchObject({
      schemaVersion: 22,
      ui: { theme: 'dark', modePicker: 'chip', popupView: 'advanced' },
    });
  });
});

describe('config v12: privacy and security additions', () => {
  it('adds the new settings at their defaults and keeps the old ones', () => {
    const v11 = {
      ...defaultConfig(),
      schemaVersion: 11,
      privacy: { blockNotificationPrompts: true, fingerprintGuard: true },
    };
    const { config } = migrateConfigData(v11);
    expect(config.schemaVersion).toBe(22);
    expect(config.privacy).toEqual({
      ...defaultPrivacySettings(),
      blockNotificationPrompts: true,
      fingerprintGuard: true,
    });
    expect(config.privacy).toMatchObject({ scamGuard: true, clipboardGuard: true, httpsUpgrade: false });
  });
});

describe('config v14: display settings', () => {
  it('adds the default mode picker style and site controls layout, keeps the theme', () => {
    const v13 = { ...defaultConfig(), schemaVersion: 13, ui: { theme: 'light', mode: 'advanced' } };
    const { config, migratedFrom } = migrateConfigData(v13);
    expect(migratedFrom).toBe(13);
    expect(config.ui).toEqual(v18Ui({ theme: 'light', mode: 'advanced', modePicker: 'chip' }));
  });

  it('saves a new mode picker style and rejects unknown ones', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    const next = await repo.update({ ui: { modePicker: 'cards' } });
    expect(next.ui).toMatchObject({ modePicker: 'cards', theme: 'dark' });
    const bad = { ...defaultConfig(), ui: { ...defaultConfig().ui, modePicker: 'dial' } };
    expect(() => migrateConfigData(bad)).toThrow();
  });
});

describe('config v13: per-site annoyance hiding', () => {
  it('adds an empty annoyance list and keeps the rest', () => {
    const { hiding: _drop, ...rest } = defaultConfig();
    const v12 = { ...rest, schemaVersion: 12, ui: { theme: 'light', mode: 'advanced' } };
    const { config } = migrateConfigData(v12);
    expect(config.schemaVersion).toBe(22);
    expect(config.hiding).toEqual({ annoyances: [], popups: [] });
    expect(config.ui).toMatchObject({ theme: 'light', mode: 'advanced' });
  });

  it("sets and clears a site's kinds, in a fixed order, without duplicates", async () => {
    const repo = new ConfigRepository(memoryStorageArea(), { now: clock() });
    let c = await repo.setAnnoyances('example.com', ['chat', 'sticky', 'chat']);
    expect(c.hiding.annoyances).toEqual([{ host: 'example.com', kinds: ['sticky', 'chat'] }]);
    c = await repo.setAnnoyances('example.com', []);
    expect(c.hiding.annoyances).toEqual([]);
  });
});

describe('config v15: optional HaGeZi Multi PRO', () => {
  it('turns the new list off, also in saved protection profiles, and keeps the rest', () => {
    const setup = {
      mode: 'strong',
      disabledLists: ['easylist'],
      customLists: [],
      allowlistOnly: { enabled: false, hosts: [] },
    };
    const v14 = {
      ...defaultConfig(),
      schemaVersion: 14,
      lists: { autoUpdate: false, disabled: ['easyprivacy'], custom: [] },
      profiles: { protection: [{ id: 'p-abcd1234', name: 'Work', setup }], active: null, site: [] },
    };
    const { config } = migrateConfigData(v14);
    expect(config.schemaVersion).toBe(22);
    expect(config.lists).toEqual({ autoUpdate: false, disabled: ['easyprivacy', 'hagezi-pro'], custom: [] });
    expect(config.profiles.protection[0]?.setup.disabledLists).toEqual(['easylist', 'hagezi-pro']);
    expect(defaultConfig().lists.disabled).toContain('hagezi-pro');
  });
});

describe('config v16: display settings for 3.0.0 and a timed "off on all sites"', () => {
  it('adds the new display settings at their defaults and keeps the old ones', () => {
    const v15 = {
      ...defaultConfig(),
      schemaVersion: 15,
      ui: { theme: 'light', mode: 'advanced', modePicker: 'pips', siteLayout: 'tiles' },
    };
    const { config, migratedFrom } = migrateConfigData(v15);
    expect(migratedFrom).toBe(15);
    expect(config.ui).toEqual(v18Ui({ theme: 'light', mode: 'advanced', modePicker: 'pips' }));
    expect(config.ui).toMatchObject({ accent: 'lime', shape: 'neon', font: 'grotesk', popupText: 'medium' });
  });

  it('accepts the new mode pickers; rejects unknown values', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    const next = await repo.update({ ui: { theme: 'light', modePicker: 'hexchain', accent: 'plasma' } });
    expect(next.ui).toMatchObject({ theme: 'light', modePicker: 'hexchain', accent: 'plasma' });
    const bad = { ...defaultConfig(), ui: { ...defaultConfig().ui, shape: 'blob' } };
    expect(() => migrateConfigData(bad)).toThrow();
  });

  it('sets the switch style; rejects an unknown one', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    const next = await repo.update({ ui: { switchStyle: 'rocker' } });
    expect(next.ui.switchStyle).toBe('rocker');
    const bad = { ...defaultConfig(), ui: { ...defaultConfig().ui, switchStyle: 'hex' } };
    expect(() => migrateConfigData(bad)).toThrow();
  });

  it('18 → 19: removed display choices become the nearest kept one; motion choices go', () => {
    const v18 = {
      ...defaultConfig(),
      schemaVersion: 18,
      ui: {
        ...defaultConfig().ui,
        switchStyle: undefined,
        accent: 'volt',
        font: 'audiowide',
        shape: 'chamfer2',
        modePicker: 'hexcells',
        motionFx: { numbers: 'roll' },
      },
    };
    const { switchStyle: _s, ...ui18 } = v18.ui;
    const { config } = migrateConfigData({ ...v18, ui: ui18 });
    expect(config.schemaVersion).toBe(22);
    expect(config.ui).toMatchObject({
      accent: 'solar',
      font: 'grotesk',
      shape: 'notch',
      modePicker: 'hexchain',
      switchStyle: 'segmented',
    });
    expect('motionFx' in config.ui).toBe(false);
    for (const [from, to] of [
      ['amber', 'ember'],
      ['lime', 'lime'],
    ] as const) {
      const r = migrateConfigData({ ...v18, ui: { ...ui18, accent: from } });
      expect(r.config.ui.accent).toBe(to);
    }
    for (const [from, to] of [
      ['hud', 'frame'],
      ['circuit', 'neon'],
      ['rectangle', 'neon'],
    ] as const) {
      const r = migrateConfigData({ ...v18, ui: { ...ui18, shape: from } });
      expect(r.config.ui.shape).toBe(to);
    }
    const t = migrateConfigData({ ...v18, ui: { ...ui18, modePicker: 'ladder' } });
    expect(t.config.ui.modePicker).toBe('chip');
  });

  it('turns off for a time and on again when it is due; turning on clears the time', async () => {
    let now = 1_000_000;
    const repo = new ConfigRepository(memoryStorageArea(), { now: () => now });
    let c = await repo.updateProtection({ enabled: false, resumeAfter: 15 });
    expect(c.protection).toMatchObject({ enabled: false, offUntil: 1_000_000 + 15 * 60_000 });
    expect(await repo.resumeIfDue(false)).toBe(false);
    now += 15 * 60_000;
    expect(await repo.resumeIfDue(false)).toBe(true);
    c = (await repo.load()).config;
    expect(c.protection.enabled).toBe(true);
    expect(c.protection.offUntil).toBeUndefined();

    await repo.updateProtection({ enabled: false, resumeAfter: 'restart' });
    expect(await repo.resumeIfDue(false)).toBe(false);
    expect(await repo.resumeIfDue(true)).toBe(true);

    await repo.updateProtection({ enabled: false, resumeAfter: 60 });
    c = await repo.updateProtection({ enabled: true });
    expect(c.protection.offUntil).toBeUndefined();
    c = await repo.updateProtection({ enabled: false });
    expect(c.protection.offUntil).toBeUndefined();
    expect(await repo.resumeIfDue(true)).toBe(false);
    await expect(repo.updateProtection({ resumeAfter: 15 })).rejects.toThrow(/turned off/);
  });
});

describe('config v22: Messages settings, no High contrast', () => {
  it('21 → 22: High contrast becomes Dark, other themes stay; the new switches are on', () => {
    const { messages: _m, openPopup: _o, ...notifications } = defaultConfig().notifications;
    const v21 = (theme: string) => ({
      ...defaultConfig(),
      schemaVersion: 21,
      ui: { ...defaultConfig().ui, theme },
      notifications: { ...notifications, popups: false },
    });
    const { config } = migrateConfigData(v21('contrast'));
    expect(config.ui.theme).toBe('dark');
    expect(config.notifications).toEqual({
      ...notifications,
      popups: false,
      messages: true,
      openPopup: true,
    });
    expect(migrateConfigData(v21('light')).config.ui.theme).toBe('light');
    expect(() => migrateConfigData({ ...v21('contrast'), schemaVersion: 22 })).toThrow();
  });
});

describe('config v21: power button looks', () => {
  it('20 → 21: the removed looks become the Hex ring; the kept ones stay', () => {
    const v20 = (powerStyle: string) => ({
      ...defaultConfig(),
      schemaVersion: 20,
      ui: { ...defaultConfig().ui, powerStyle },
    });
    for (const gone of ['keycap', 'slide', 'dial'])
      expect(migrateConfigData(v20(gone)).config.ui.powerStyle).toBe('hex');
    expect(migrateConfigData(v20('reactor')).config.ui.powerStyle).toBe('reactor');
    expect(() => migrateConfigData({ ...v20('keycap'), schemaVersion: 21 })).toThrow();
  });
});

describe('config v20: notice style, last view, tours', () => {
  it('19 → 20: Site becomes the view used last, other starts stay, existing users see no tour', () => {
    const { notice: _n, ...ui19 } = defaultConfig().ui;
    const { tours: _t, ...rest } = defaultConfig();
    const v19 = (popupStart: string) => ({ ...rest, schemaVersion: 19, ui: { ...ui19, popupStart } });
    const { config, migratedFrom } = migrateConfigData(v19('site'));
    expect(migratedFrom).toBe(19);
    expect(config.schemaVersion).toBe(22);
    expect(config.ui).toMatchObject({ popupStart: 'last', notice: 'card' });
    expect(config.tours).toEqual({ popup: true, dashboard: true, advanced: true });
    expect(migrateConfigData(v19('hide')).config.ui.popupStart).toBe('hide');
  });

  it('new users get the tours; seeing one is saved', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    expect((await repo.load()).config.tours).toEqual({ popup: false, dashboard: false, advanced: false });
    const next = await repo.update({ tours: { popup: true }, ui: { notice: 'slim' } });
    expect(next.tours).toEqual({ popup: true, dashboard: false, advanced: false });
    expect(next.ui.notice).toBe('slim');
  });
});

describe('config v18: one popup size and layout', () => {
  it('drops the width and style, opens existing users in Advanced on their start tab', () => {
    const v17 = {
      ...defaultConfig(),
      schemaVersion: 17,
      ui: { ...v17Ui(), popupStart: 'hide', popupWidth: 460, siteLayout: 'tiles' },
    };
    const { config, migratedFrom } = migrateConfigData(v17);
    expect(migratedFrom).toBe(17);
    expect(config.schemaVersion).toBe(22);
    expect(config.ui).toMatchObject({ popupStart: 'hide', popupView: 'advanced', popupOpens: 'last' });
    expect(config.ui).not.toHaveProperty('popupWidth');
    expect(config.ui).not.toHaveProperty('siteLayout');
  });

  it('opens new users in Simple and saves the view and the start', async () => {
    expect(defaultConfig().ui).toMatchObject({ popupView: 'simple', popupOpens: 'last', popupStart: 'last' });
    const repo = new ConfigRepository(memoryStorageArea());
    const next = await repo.update({
      ui: { popupView: 'advanced', popupOpens: 'simple', popupStart: 'last' },
    });
    expect(next.ui).toMatchObject({ popupView: 'advanced', popupOpens: 'simple', popupStart: 'last' });
    const bad = { ...defaultConfig(), ui: { ...defaultConfig().ui, popupWidth: 380 } };
    expect(() => migrateConfigData(bad)).toThrow();
  });
});

describe('config v17: pop-ups', () => {
  it('adds no site policies and turns the pop-up notice on, keeping the rest', () => {
    const v16 = { ...defaultConfig(), schemaVersion: 16 } as Record<string, unknown>;
    v16['hiding'] = { annoyances: [{ host: 'a.example', kinds: ['chat'] }] };
    v16['notifications'] = { security: false, listFailures: true };
    const { config, migratedFrom } = migrateConfigData(v16);
    expect(migratedFrom).toBe(16);
    expect(config.schemaVersion).toBe(22);
    expect(config.hiding).toEqual({ annoyances: [{ host: 'a.example', kinds: ['chat'] }], popups: [] });
    expect(config.notifications).toEqual({
      security: false,
      listFailures: true,
      popups: true,
      messages: true,
      openPopup: true,
    });
  });

  it('keeps one policy per site', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    await repo.setPopupPolicy('a.example', 'block');
    await repo.setPopupPolicy('a.example', 'allow');
    expect((await repo.setPopupPolicy('b.example', 'block')).hiding.popups).toEqual([
      { host: 'a.example', policy: 'allow' },
      { host: 'b.example', policy: 'block' },
    ]);
    expect((await repo.setPopupPolicy('a.example', null)).hiding.popups).toEqual([
      { host: 'b.example', policy: 'block' },
    ]);
  });
});
