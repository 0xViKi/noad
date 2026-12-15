import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
  ConfigPatchSchema,
  ConfigV2Schema,
  DIAGNOSTICS,
  RPC_METHODS,
  defaultConfig,
  isRpcMethod,
} from './index.ts';

describe('config schema', () => {
  it('accepts the defaults', () => {
    expect(v.safeParse(ConfigV2Schema, defaultConfig()).success).toBe(true);
  });

  it('rejects unknown keys (strict objects)', () => {
    const bad = { ...defaultConfig(), extra: true };
    expect(v.safeParse(ConfigV2Schema, bad).success).toBe(false);
  });

  it('rejects out-of-range retention', () => {
    const bad = defaultConfig();
    bad.stats.retentionDays = 0;
    expect(v.safeParse(ConfigV2Schema, bad).success).toBe(false);
  });

  it('patch schema rejects fields the UI may not change', () => {
    expect(v.safeParse(ConfigPatchSchema, { schemaVersion: 2 }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { onboarding: { completedAt: 1 } }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { ui: { theme: 'dark' } }).success).toBe(true);
  });
});

describe('diagnostic registry', () => {
  it('uses well-formed codes', () => {
    for (const code of Object.keys(DIAGNOSTICS)) expect(code).toMatch(/^NOAD-[A-Z]\d{3}$/);
  });
});

describe('rpc contract', () => {
  it('only exposes system.ping to content scripts', () => {
    const csMethods = Object.entries(RPC_METHODS)
      .filter(([, m]) => (m.allowedFrom as readonly string[]).includes('content-script'))
      .map(([name]) => name);
    expect(csMethods).toEqual(['system.ping']);
  });

  it('does not treat prototype keys as methods', () => {
    expect(isRpcMethod('toString')).toBe(false);
    expect(isRpcMethod('__proto__')).toBe(false);
    expect(isRpcMethod('config.get')).toBe(true);
  });
});
