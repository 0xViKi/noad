import { sessionPriority } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import type { NetworkRule } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { checkTempRule, SessionRules } from './session-rules.ts';

describe('temporary rules', () => {
  it('accepts plain allow/block network rules only', () => {
    expect(checkTempRule('||ads.example^').ok).toBe(true);
    expect(checkTempRule('@@||cdn.example^$domain=news.example').ok).toBe(true);
    expect(checkTempRule('example.com##.ad')).toEqual({
      ok: false,
      error: 'Temporary rules are network rules (allow or block).',
    });
    expect(checkTempRule('/ads\\d/')).toMatchObject({ ok: false });
    expect(checkTempRule('||a.example^$redirect=noop.js')).toMatchObject({ ok: false });
    expect(checkTempRule('||a.example^$removeparam=utm')).toMatchObject({ ok: false });
    expect(checkTempRule('! note')).toMatchObject({ ok: false });
  });

  it('installs, keeps in session storage, decides, removes and clears', async () => {
    const api = createFakeApi();
    const applied: (readonly NetworkRule[])[] = [];
    const s = new SessionRules({ api, apply: (r) => (applied.push(r), Promise.resolve()), now: () => 5 });
    expect(await s.add('||ads.example^')).toEqual([{ filter: '||ads.example^', at: 5 }]);
    await s.add('@@||ads.example^$script');
    await s.add('||ads.example^'); // duplicate: ignored
    expect((await s.list()).map((r) => r.filter)).toEqual(['||ads.example^', '@@||ads.example^$script']);
    expect(applied.at(-1)!.map((r) => r.origin.layer)).toEqual(['user', 'user']);
    expect(s.decide({ url: 'https://ads.example/a.js', type: 'script' })).toEqual({
      action: 'allow',
      filter: '@@||ads.example^$script',
    });
    expect(s.decide({ url: 'https://ads.example/a.png', type: 'image' })).toEqual({
      action: 'block',
      filter: '||ads.example^',
    });
    await expect(s.add('example.com##.ad')).rejects.toThrow('network rules');

    // A new service worker: the rules come back from session storage.
    const again: (readonly NetworkRule[])[] = [];
    const s2 = new SessionRules({ api, apply: (r) => (again.push(r), Promise.resolve()) });
    expect(await s2.restore()).toHaveLength(2);
    expect(again[0]).toHaveLength(2);

    await s2.remove('||ads.example^');
    expect(s2.decide({ url: 'https://ads.example/a.png', type: 'image' })).toBeNull();
    expect(await s2.clear()).toEqual([]);
    expect(again.at(-1)).toEqual([]);
  });

  it('refuses where the browser cannot hold them', async () => {
    const s = new SessionRules({ api: createFakeApi() });
    expect(s.supported).toBe(false);
    await expect(s.add('||a.example^')).rejects.toThrow('cannot keep temporary rules');
  });

  it('DNR band: above site settings (7000), below pause (9000); allow above block', () => {
    expect(sessionPriority(6000)).toBe(8600);
    expect(sessionPriority(5000)).toBe(8200);
    expect(sessionPriority(5100)).toBe(8300);
    expect(sessionPriority(4900)).toBe(8100);
  });
});
