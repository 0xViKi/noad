import type { ExtensionApi } from '@noad/browser-adapters';
import { defaultConfig } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { PasswordSites } from './passwords.ts';

function setup() {
  const data = new Map<string, unknown>();
  const local = {
    get: (k: string) => Promise.resolve(data.has(k) ? { [k]: structuredClone(data.get(k)) } : {}),
    set: (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) data.set(k, structuredClone(v));
      return Promise.resolve();
    },
    remove: (k: string) => {
      data.delete(k);
      return Promise.resolve();
    },
  };
  const config = defaultConfig();
  const s = new PasswordSites({
    api: { storage: { local } } as unknown as ExtensionApi,
    config: () => Promise.resolve(config),
  });
  return { s, config, local };
}

describe('PasswordSites (password-field warning)', () => {
  it('warns on a new site, then not after a password was used there', async () => {
    const { s } = setup();
    expect(await s.check('https://login.mybank.example/signin')).toMatchObject({
      kind: 'new',
      site: 'mybank.example',
    });
    await s.used('https://login.mybank.example/signin');
    expect(await s.check('https://www.mybank.example/')).toBeNull();
    expect(await s.count()).toBe(1);
  });

  it('warns about look-alikes of a known brand and of your own sites, and never remembers them', async () => {
    const { s } = setup();
    expect(await s.check('https://paypa1.com/login')).toMatchObject({
      kind: 'lookalike',
      imitates: 'PayPal',
    });
    await s.used('https://paypa1.com/login');
    expect(await s.count()).toBe(0);
    await s.used('https://mybankonline.example/');
    expect(await s.check('https://mybankonIine.example/')).toMatchObject({
      kind: 'lookalike',
      imitates: 'mybankonline.example',
    });
    expect(await s.check('https://mybamkonline.example/')).toMatchObject({ kind: 'lookalike' });
    expect((await s.check('https://unrelated.example/'))?.kind).toBe('new');
  });

  it('warns about unencrypted pages, and is quiet when off, paused or local', async () => {
    const { s, config } = setup();
    await s.used('http://old.example/');
    expect(await s.check('http://old.example/')).toMatchObject({ kind: 'insecure', insecure: true });
    expect(await s.check('http://localhost:8080/')).toBeNull();
    expect(await s.check('chrome://settings/')).toBeNull();
    config.protection.pausedSites = ['new.example'];
    expect(await s.check('https://new.example/')).toBeNull();
    config.privacy.passwordWarning = false;
    expect(await s.check('https://other.example/')).toBeNull();
  });

  it('clears the list', async () => {
    const { s, local } = setup();
    await s.used('https://a.example/');
    expect(await local.get('noad.passwordSites')).toEqual({ 'noad.passwordSites': ['a.example'] });
    await s.clear();
    expect(await s.count()).toBe(0);
    expect(await local.get('noad.passwordSites')).toEqual({});
  });
});
