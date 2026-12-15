import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import { defaultConfig } from '@noad/shared-types';
import {
  CONFIG_BACKUP_PREFIX,
  CONFIG_KEY,
  ConfigRepository,
  MAX_CONFIG_BACKUPS,
} from './config-repository.ts';
import { assertMigrationChain, migrate, type Migration } from './migrations.ts';

const clock = () => {
  let t = 1000;
  return () => ++t;
};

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
    const area = memoryStorageArea({ [CONFIG_KEY]: { schemaVersion: 1, ui: 'broken' } });
    const loaded = await new ConfigRepository(area, { now: clock() }).load();
    expect(loaded.diagnostics[0]?.code).toBe('NOAD-C001');
    const dump = area.dump();
    const backupKey = Object.keys(dump).find((k) => k.startsWith(CONFIG_BACKUP_PREFIX))!;
    expect(dump[backupKey]).toMatchObject({ data: { schemaVersion: 1, ui: 'broken' } });
    expect(dump[CONFIG_KEY]).toEqual(defaultConfig());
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
    expect(next.ui).toEqual({ theme: 'dark', mode: 'simple' });
    expect(next.stats.retentionDays).toBe(7);
    expect(await new ConfigRepository(area).load()).toMatchObject({ config: next });
  });

  it('serialises concurrent updates', async () => {
    const repo = new ConfigRepository(memoryStorageArea());
    await Promise.all([repo.update({ ui: { theme: 'dark' } }), repo.update({ ui: { mode: 'advanced' } })]);
    expect((await repo.load()).config.ui).toEqual({ theme: 'dark', mode: 'advanced' });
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
