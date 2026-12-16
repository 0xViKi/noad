import { createFakeApi } from '@noad/browser-adapters/testing';
import { type UserScriptRegistration, buildUserScripts } from '@noad/scriptlets';
import { describe, expect, it } from 'vitest';
import { UserScriptSync } from './user-scripts.ts';

function fakeUserScripts(opts: { reject?: (s: UserScriptRegistration) => boolean } = {}) {
  let scripts: UserScriptRegistration[] = [];
  const calls = { register: 0 };
  const userScripts = {
    getScripts: () => Promise.resolve(scripts.map((s) => ({ id: s.id }))),
    register: (list: UserScriptRegistration[]) => {
      calls.register++;
      if (list.some((s) => opts.reject?.(s) === true))
        return Promise.reject(new Error('Invalid match pattern'));
      scripts = [...scripts, ...list];
      return Promise.resolve();
    },
    unregister: (f?: { ids?: string[] }) => {
      scripts = scripts.filter((s) => f?.ids !== undefined && !f.ids.includes(s.id));
      return Promise.resolve();
    },
  };
  return { userScripts, calls, ids: () => scripts.map((s) => s.id.replace(/^noad-[^-]+-/, '')).sort() };
}

const plan = (paused: string[] = []) =>
  buildUserScripts(
    {
      rules: [
        { s: ['set-constant.js', 'a', '1'], i: ['example.com'], x: [] },
        { s: ['abort-on-property-read.js', 'b'], i: ['example.com'], x: [] },
      ],
      exceptions: [],
    },
    { key: '__noad_k', globals: {}, paused, idPrefix: 'noad-' },
  );

describe('UserScriptSync', () => {
  it('registers, skips unchanged plans, replaces changed ones and reports coverage', async () => {
    const f = fakeUserScripts();
    const sync = new UserScriptSync(createFakeApi({ extra: { userScripts: f.userScripts } }));
    await sync.sync(plan());
    expect(f.ids()).toEqual(['abort-on-property-read.js', 'set-constant.js']);
    expect(sync.status()).toEqual({ state: 'active', scriptlets: 2, error: null });
    expect([...sync.covered('www.example.com')]).toHaveLength(2);
    await sync.sync(plan());
    expect(f.calls.register).toBe(1);
    await sync.sync(plan(['example.com'])); // paused sites are part of the registration
    expect(f.calls.register).toBe(2);
    expect(f.ids()).toHaveLength(2);
    await sync.sync(null);
    expect(f.ids()).toEqual([]);
    expect(sync.status().state).toBe('off');
    expect(sync.covered('www.example.com').size).toBe(0);
  });

  it('keeps the registrations that work when one is refused', async () => {
    const f = fakeUserScripts({ reject: (s) => s.id.endsWith('-set-constant.js') });
    const sync = new UserScriptSync(createFakeApi({ extra: { userScripts: f.userScripts } }));
    await sync.sync(plan());
    expect(f.ids()).toEqual(['abort-on-property-read.js']);
    expect([...sync.covered('example.com')]).toEqual(['["abort-on-property-read.js","b"]']);
  });

  it('reports user scripts as unavailable until the user allows them', async () => {
    const api = createFakeApi();
    const sync = new UserScriptSync(api);
    await sync.sync(plan());
    expect(sync.status().state).toBe('unavailable');
    expect(sync.covered('example.com').size).toBe(0);
    const f = fakeUserScripts();
    (api as unknown as { userScripts: unknown }).userScripts = f.userScripts;
    sync.probe(Date.now() + 60_000);
    await expect.poll(() => sync.status().state).toBe('active');
    expect(f.ids()).toHaveLength(2);
  });
});
