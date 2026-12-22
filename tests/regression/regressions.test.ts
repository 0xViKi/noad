/**
 * Regression tests for fixed bugs (brief §26.4). Each test names the bug it
 * guards. Bugs that only show in a real browser are guarded by the browser
 * suites; tests/regression/README.md lists every entry and where it is tested.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildManifest, TARGETS } from '../../apps/extension/manifest.ts';
import type { EnforcementBackend } from '../../packages/browser-adapters/src/enforcement.ts';
import { type CosmeticService, WithCosmetics } from '../../packages/core/src/cosmetics.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import { ALL_TYPES_MASK, DEFAULT_TYPES_MASK } from '../../packages/shared-types/src/ir.ts';
import { checkRulesText } from '../../packages/simulator/src/user-rules.ts';

const ROOT = new URL('../../', import.meta.url).pathname;

describe('regressions', () => {
  it('R-0009 WithCosmetics forwards every optional backend method (temporary rules were refused)', () => {
    // The optional methods, read from the interface, so a new one is covered too.
    const source = readFileSync(`${ROOT}packages/browser-adapters/src/enforcement.ts`, 'utf8');
    const body = /export interface EnforcementBackend \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
    const optional = [...body.matchAll(/^\s+(\w+)\?\(/gm)].map((m) => m[1]!);
    expect(optional).toContain('setSessionRules');
    const inner = new Proxy({} as EnforcementBackend, { get: () => () => undefined });
    const wrapped = new WithCosmetics(inner, {} as CosmeticService) as unknown as Record<string, unknown>;
    for (const name of optional) expect(typeof wrapped[name], name).toBe('function');
  });

  it('R-0008 My filters lint reads the raw text (a trailing space gave no warning)', () => {
    const { problems } = checkRulesText('||a.test^ \n');
    expect(problems.some((p) => p.line === 1)).toBe(true);
  });

  it('R-0001 $domain on a ||host^ rule does not imply strict blocking (pages were blocked)', () => {
    const env = defaultPreprocessorEnv('chromium', 'dnr');
    const [plain, scoped] = parseList('||ads.test^\n||ads.test^$domain=news.test\n', {
      listId: 'x',
      layer: 'subscription',
      env,
    }).network;
    expect(plain!.types).toBe(ALL_TYPES_MASK);
    expect(scoped!.types).toBe(DEFAULT_TYPES_MASK);
  });

  it('R-0002 every manifest icon file exists (a browser refused to load the extension)', () => {
    for (const target of TARGETS) {
      const m = buildManifest(target, '1.0.0') as {
        icons: Record<string, string>;
        action: { default_icon?: Record<string, string> };
      };
      for (const path of [...Object.values(m.icons), ...Object.values(m.action.default_icon ?? {})]) {
        expect(
          () => readFileSync(`${ROOT}apps/extension/public/${path}`),
          `${target}: ${path}`,
        ).not.toThrow();
      }
    }
  });
});
