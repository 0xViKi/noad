import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
  ConfigPatchSchema,
  ConfigV3Schema,
  CustomListSchema,
  DIAGNOSTICS,
  RPC_METHODS,
  defaultConfig,
  isRpcMethod,
} from './index.ts';

describe('config schema', () => {
  it('accepts the defaults', () => {
    expect(v.safeParse(ConfigV3Schema, defaultConfig()).success).toBe(true);
  });

  it('rejects unknown keys (strict objects)', () => {
    const bad = { ...defaultConfig(), extra: true };
    expect(v.safeParse(ConfigV3Schema, bad).success).toBe(false);
  });

  it('rejects out-of-range retention', () => {
    const bad = defaultConfig();
    bad.stats.retentionDays = 0;
    expect(v.safeParse(ConfigV3Schema, bad).success).toBe(false);
  });

  it('patch schema rejects fields the UI may not change', () => {
    expect(v.safeParse(ConfigPatchSchema, { schemaVersion: 2 }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { onboarding: { completedAt: 1 } }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { ui: { theme: 'dark' } }).success).toBe(true);
  });
});

describe('custom list schema', () => {
  const ok = {
    id: 'custom-a1',
    title: 'Mine',
    url: 'https://lists.example/x.txt',
    enabled: true,
    addedAt: 1,
  };
  const valid = (patch: Record<string, unknown>) =>
    v.safeParse(CustomListSchema, { ...ok, ...patch }).success;
  it('accepts HTTPS, loopback HTTP and file imports', () => {
    expect(valid({})).toBe(true);
    expect(valid({ url: 'http://127.0.0.1:8080/list.txt' })).toBe(true);
    expect(valid({ url: 'http://localhost/list.txt' })).toBe(true);
    expect(valid({ url: null })).toBe(true);
  });
  it('rejects other URLs and ids', () => {
    expect(valid({ url: 'http://lists.example/x.txt' })).toBe(false);
    expect(valid({ url: 'https://user:pw@lists.example/x.txt' })).toBe(false);
    expect(valid({ url: 'data:text/plain,x' })).toBe(false);
    expect(valid({ url: 'https://a.example/ x' })).toBe(false);
    expect(valid({ id: 'easylist' })).toBe(false);
    expect(valid({ id: 'custom-../x' })).toBe(false);
    expect(valid({ title: '' })).toBe(false);
  });
});

describe('diagnostic registry', () => {
  it('uses well-formed codes', () => {
    for (const code of Object.keys(DIAGNOSTICS)) expect(code).toMatch(/^NOAD-[A-Z]\d{3}$/);
  });
});

describe('rpc contract', () => {
  it('exposes only page-scoped, read-only methods to content scripts', () => {
    const csMethods = Object.entries(RPC_METHODS)
      .filter(([, m]) => (m.allowedFrom as readonly string[]).includes('content-script'))
      .map(([name]) => name);
    expect(csMethods).toEqual(['system.ping', 'cosmetic.page', 'cosmetic.generic']);
  });

  it('does not treat prototype keys as methods', () => {
    expect(isRpcMethod('toString')).toBe(false);
    expect(isRpcMethod('__proto__')).toBe(false);
    expect(isRpcMethod('config.get')).toBe(true);
  });
});
