import { createFakeApi } from '@noad/browser-adapters/testing';
import { type UserScriptRegistration, buildUserScripts } from '@noad/scriptlets';
import { describe, expect, it } from 'vitest';
import { UserScriptSync } from './user-scripts.ts';

function fakeUserScripts(opts: { reject?: (s: UserScriptRegistration) => boolean; namesId?: boolean } = {}) {
  let scripts: UserScriptRegistration[] = [];
  const calls = { register: 0, unregister: 0, registered: [] as string[][], unregistered: [] as string[][] };
  const userScripts = {
    getScripts: () => Promise.resolve(scripts.map((s) => ({ id: s.id }))),
    register: (list: UserScriptRegistration[]) => {
      calls.register++;
      calls.registered.push(list.map((s) => s.id));
      // As Chromium: the batch is all or nothing, and the error names the first bad script.
      const bad = list.find((s) => opts.reject?.(s) === true);
      if (bad !== undefined)
        return Promise.reject(
          new Error(
            opts.namesId === false
              ? 'Invalid match pattern'
              : `Script with ID '${bad.id}' has invalid value for matches[0]: Invalid host.`,
          ),
        );
      scripts = [...scripts, ...list];
      return Promise.resolve();
    },
    unregister: (f?: { ids?: string[] }) => {
      calls.unregister++;
      calls.unregistered.push(f?.ids ?? []);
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

  // Each register call makes Chromium rebuild its index of every registered
  // pattern (1.5–3 s with the bundled lists) and page loads wait for it.
  const many = (n: number, extra = '') =>
    buildUserScripts(
      {
        rules: Array.from({ length: n }, (_, i) => ({
          s: [`set-constant.js`, `p${i}${extra}`, '1'],
          i: [`site${i}.example`],
          x: [],
        })).concat(
          Array.from({ length: n }, (_, i) => ({
            s: [`abort-on-property-read.js`, `q${i}`],
            i: [`other${i}.example`],
            x: [],
          })),
        ),
        exceptions: [],
      },
      { key: '__noad_k', globals: {}, paused: [], idPrefix: 'noad-' },
    );

  it('a refused registration costs at most three register calls, never one per script', async () => {
    const f = fakeUserScripts({ reject: (s) => s.id.includes('set-constant.js') });
    const sync = new UserScriptSync(createFakeApi({ extra: { userScripts: f.userScripts } }));
    const p = many(3000);
    expect(p.scripts.length).toBeGreaterThan(2);
    await sync.sync(p);
    expect(f.calls.register).toBeLessThanOrEqual(3);
    expect(f.ids().every((id) => !id.includes('set-constant'))).toBe(true);
    expect(f.ids().length).toBeGreaterThan(0);
    expect(sync.status().state).toBe('active');
  });

  it('a refusal that names no script gives up after one call; injection at commit covers it', async () => {
    const f = fakeUserScripts({ reject: () => true, namesId: false });
    const sync = new UserScriptSync(createFakeApi({ extra: { userScripts: f.userScripts } }));
    await sync.sync(many(50));
    expect(f.calls.register).toBe(1);
    expect(sync.status()).toMatchObject({ state: 'error', scriptlets: 0 });
    expect(sync.status().error).toContain('Invalid match pattern');
    expect(sync.covered('site1.example').size).toBe(0);
  });

  it('changes only what changed: removed ids out, added ids in, one register call', async () => {
    const f = fakeUserScripts();
    const sync = new UserScriptSync(createFakeApi({ extra: { userScripts: f.userScripts } }));
    const before = many(20);
    await sync.sync(before);
    const after = many(20, 'x'); // the set-constant registrations change, the others stay
    await sync.sync(after);
    expect(f.calls.register).toBe(2);
    const kept = before.scripts.map((s) => s.id).filter((id) => after.scripts.some((s) => s.id === id));
    expect(kept.length).toBeGreaterThan(0);
    // Unchanged registrations are neither removed nor registered again.
    expect(f.calls.unregistered.flat().some((id) => kept.includes(id))).toBe(false);
    expect(f.calls.registered[1]!.some((id) => kept.includes(id))).toBe(false);
    expect(f.ids()).toEqual(after.scripts.map((s) => s.id.replace(/^noad-[^-]+-/, '')).sort());
    expect([...sync.covered('site3.example')]).toEqual(['["set-constant.js","p3x","1"]']);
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
