import { describe, expect, it } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import { parseProfilesJson, resolveSitePolicies } from '@noad/shared-types';
import { ConfigRepository } from '@noad/storage';
import { ProfileService } from './profiles.ts';

function setup() {
  const config = new ConfigRepository(memoryStorageArea());
  let n = 0;
  let syncs = 0;
  const profiles = new ProfileService({
    config,
    sync: () => {
      syncs++;
      return Promise.resolve();
    },
    now: () => Date.UTC(2026, 11, 16),
    random: () => String(++n).padStart(8, '0'),
  });
  return { config, profiles, syncs: () => syncs };
}

const STRICT = { scripts: true, images: false, frames: true, thirdParty: true, cosmetic: true };

describe('ProfileService', () => {
  it('saves, applies, flags changes, renames, duplicates and deletes protection profiles', async () => {
    const { config, profiles, syncs } = setup();
    await config.updateLists((l) => ({
      ...l,
      disabled: ['ubo-annoyances'],
      custom: [
        { id: 'custom-a', title: 'A', url: null, enabled: true, addedAt: 1 },
        { id: 'custom-b', title: 'B', url: null, enabled: false, addedAt: 1 },
      ],
    }));
    let view = await profiles.saveProtection('Work');
    expect(view.protection).toEqual([
      {
        id: 'p-00000001',
        name: 'Work',
        setup: {
          mode: 'medium',
          disabledLists: ['ubo-annoyances'],
          customLists: ['custom-a'],
          allowlistOnly: { enabled: false, hosts: [] },
        },
      },
    ]);
    expect(view.active).toBe('p-00000001');
    expect(view.modified).toBe(false);

    // Change the setup: the active profile shows as modified; save a second one.
    await config.updateProtection({ mode: 'aggressive' });
    await profiles.setAllowlistOnly({ enabled: true, hosts: ['cdn.test', 'cdn.test'] });
    view = await profiles.view();
    expect(view.modified).toBe(true);
    view = await profiles.saveProtection('Work');
    expect(view.protection.map((p) => p.name)).toEqual(['Work', 'Work (2)']);
    expect(view.protection[1]?.setup.allowlistOnly).toEqual({ enabled: true, hosts: ['cdn.test'] });

    // Apply the first: mode, lists and Allowlist-only come back, and the backend is synced.
    const before = syncs();
    view = await profiles.applyProtection('p-00000001');
    expect(syncs()).toBe(before + 1);
    const c = (await config.load()).config;
    expect(c.protection.mode).toBe('medium');
    expect(c.protection.allowlistOnly).toEqual({ enabled: false, hosts: [] });
    expect(c.lists.custom.map((l) => l.enabled)).toEqual([true, false]);
    expect(view).toMatchObject({ active: 'p-00000001', modified: false });
    // Applying a profile is a bulk change: a restore point holds the setup it replaced.
    const points = await config.backups();
    expect(points).toHaveLength(1);
    expect((await config.restoreBackup(points[0]!.key)).protection.mode).toBe('aggressive');
    await profiles.applyProtection('p-00000001');

    // Overwrite the active profile with the current setup.
    await config.updateProtection({ mode: 'light' });
    view = await profiles.saveProtection('ignored', 'p-00000001');
    expect(view.protection[0]?.setup.mode).toBe('light');

    view = await profiles.rename('p-00000002', 'Work');
    expect(view.protection[1]?.name).toBe('Work (2)'); // names stay unique
    await profiles.rename('p-00000002', 'Travel');
    view = await profiles.duplicate('p-00000002');
    expect(view.protection.map((p) => p.name)).toEqual(['Work', 'Travel', 'Travel copy']);
    view = await profiles.remove('p-00000001');
    expect(view.active).toBeNull();
    expect(view.protection).toHaveLength(2);
    await expect(profiles.applyProtection('p-00000001')).rejects.toThrow(/no longer exists/);
  });

  it('assigns site profiles to sites; the backends see the profile settings', async () => {
    const { config, profiles } = setup();
    let view = await profiles.saveSite('Strict', STRICT);
    const id = view.site[0]!.id;
    expect(id).toBe('s-00000001');
    await config.setSitePolicy('a.test', { images: true });
    await profiles.assign('a.test', id);
    view = await profiles.assign('b.test', id);
    expect(view.site[0]?.hosts).toEqual(['a.test', 'b.test']);

    let c = (await config.load()).config;
    let resolved = resolveSitePolicies(c.protection.sites, c.profiles.site);
    expect(resolved.find((p) => p.host === 'a.test')).toMatchObject({ ...STRICT, profile: id });

    // Changing the profile changes every site that uses it.
    await profiles.saveSite('Strict', { ...STRICT, images: true }, id);
    c = (await config.load()).config;
    resolved = resolveSitePolicies(c.protection.sites, c.profiles.site);
    expect(resolved.every((p) => p.images)).toBe(true);

    // Unassigning keeps the site's own settings; a site with none is dropped.
    await profiles.assign('b.test', null);
    c = (await config.load()).config;
    expect(c.protection.sites?.map((p) => p.host)).toEqual(['a.test']);
    view = await profiles.duplicate(id);
    expect(view.site.map((p) => p.name)).toEqual(['Strict', 'Strict copy']);

    // Deleting the profile: a.test goes back to its own setting (images).
    await profiles.remove(id);
    c = (await config.load()).config;
    expect(c.protection.sites).toEqual([
      {
        host: 'a.test',
        scripts: false,
        images: true,
        frames: false,
        thirdParty: false,
        cosmetic: true,
        deny: false,
      },
    ]);
    await expect(profiles.assign('a.test', 's-zzzzzzzz')).rejects.toThrow(/no longer exists/);
  });

  it('exports and imports profiles with new ids and unique names, refusing bad files', async () => {
    const { profiles } = setup();
    await profiles.saveProtection('Home');
    await profiles.saveSite('Strict', STRICT);
    const text = await profiles.exportJson();
    const file = parseProfilesJson(text);
    expect(file).toMatchObject({
      format: 'noad-profiles',
      version: 1,
      exportedAt: '2026-12-16T00:00:00.000Z',
    });
    expect(text).not.toContain('p-0000');

    const view = await profiles.importJson(text);
    expect(view.imported).toBe(2);
    expect(view.protection.map((p) => p.name)).toEqual(['Home', 'Home (2)']);
    expect(view.site.map((p) => p.name)).toEqual(['Strict', 'Strict (2)']);
    expect(new Set(view.site.map((p) => p.id)).size).toBe(2);
    // Importing does not apply anything.
    expect(view.active).toBe('p-00000001');

    await expect(profiles.importJson('{')).rejects.toThrow(/not JSON/);
    await expect(profiles.importJson('{"format":"other"}')).rejects.toThrow(/Not a NoAd profiles export/);
    const bad = JSON.stringify({
      format: 'noad-profiles',
      version: 1,
      protection: [],
      site: [{ name: 'x', settings: { ...STRICT, evil: true } }],
    });
    await expect(profiles.importJson(bad)).rejects.toThrow(/Not a NoAd profiles export/);
  });
});
