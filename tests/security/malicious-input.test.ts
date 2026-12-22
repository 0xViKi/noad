/* eslint-disable no-script-url -- hostile addresses are the test data */
/**
 * Security: hostile filter lists and imported files (brief §26.5).
 *
 * Filter lists, backups and settings files come from outside and are
 * untrusted. These tests feed the importers payloads that try to run code,
 * break out of the generated CSS, reach files outside the bundled resources,
 * pollute prototypes or exhaust memory, and check that each one is refused or
 * made harmless. Package suites test the same code in more detail
 * (`filter-list-manager/src/hostile.test.ts`, `cosmetic-engine`, `reader-mode`).
 */
import { describe, expect, it } from 'vitest';
import { compileListCosmetics, hideCss } from '../../packages/cosmetic-engine/src/index.ts';
import { BackupImportError, parseBackup } from '../../packages/filter-list-manager/src/backup-import.ts';
import { compileDnr } from '../../packages/rule-compiler/src/dnr.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import { parseScriptlet, redirectPaths } from '../../packages/scriptlets/src/catalog.ts';
import { defaultConfig } from '../../packages/shared-types/src/config.ts';
import { parseNoadBackup } from '../../packages/shared-types/src/noad-backup.ts';
import { checkRulesText } from '../../packages/simulator/src/user-rules.ts';
import { migrateConfigData } from '../../packages/storage/src/config-repository.ts';

const env = defaultPreprocessorEnv('chromium', 'dnr');

/** Cosmetic rules that try to escape the stylesheet NoAd builds. */
const CSS_ATTACKS = [
  'example.com##div{}body{background:url(javascript:alert(1))}',
  'example.com##div}*{background:url(https://evil.test/leak)',
  'example.com##@import url(https://evil.test/x.css)',
  'example.com##div:style(background: url(javascript:alert(1)))',
  'example.com##div:style(behavior: url(evil.htc))',
  'example.com##div:style(width: expression(alert(1)))',
  'example.com##div:style(-moz-binding: url(evil.xml#x))',
  'example.com##div:style(color: red; } body { display: none)',
  'example.com##div:style(color: red /* comment)',
  'example.com##</style><script>alert(1)</script>',
  'example.com##div /* x */',
  'example.com##div:style(background: \\75 rl(evil))',
  `example.com##${'div '.repeat(5000)}`,
];
// `<script>` text in a selector is harmless: hiding CSS goes in through
// `scripting.insertCSS` or a `<style>` element's `textContent`, which no HTML
// parser reads, and the browser drops an invalid selector.
const CSS_MARKERS = [
  'javascript:',
  'evil.test',
  '@import',
  'expression(',
  'behavior',
  '-moz-binding',
  '\\75',
];

describe('hostile filter lists', () => {
  it('no cosmetic rule escapes into the generated stylesheet; ordinary rules still work', () => {
    const text = ['example.com##.ad-banner', ...CSS_ATTACKS].join('\n');
    const bundle = compileListCosmetics('custom-evil', text, 'chromium');
    const out = JSON.stringify(bundle);
    expect(out).toContain('.ad-banner');
    for (const marker of CSS_MARKERS) expect(out, marker).not.toContain(marker);
    // Each kept selector makes exactly one rule: nothing closes it early.
    const hides = bundle.entries.filter((e) => e.k === 'hide').map((e) => e.key);
    const css = hideCss(hides);
    expect(css.split('{').length - 1).toBe(hides.length);
    expect(css.split('}').length - 1).toBe(hides.length);
  });

  it('AdGuard JavaScript rules (#%#) are never kept: NoAd has no way to run list code', () => {
    const text = 'example.com#%#alert(document.cookie)';
    const bundle = compileListCosmetics('custom-evil', text, 'chromium');
    expect(JSON.stringify(bundle)).not.toContain('document.cookie');
  });

  it('a list that is not trusted cannot call trusted scriptlets or unknown ones', () => {
    for (const body of [
      '+js(trusted-set-cookie, session, x)',
      '+js(trusted-replace-fetch-response, /a/, b)',
      '+js(trusted-set-local-storage-item, k, v)',
      '+js(../../evil)',
      '+js(eval, alert(1))',
      '+js(set-constant.js/../../x, a, b)',
    ]) {
      expect(parseScriptlet(body, false), body).toMatchObject({ ok: false });
    }
    expect(parseScriptlet('+js(set-constant, a, 1)', false)).toMatchObject({ ok: true });
  });

  it('redirects only reach bundled resources', () => {
    const untrusted = redirectPaths(false);
    for (const path of untrusted.values()) expect(path).toMatch(/^\/war\/[a-z0-9_.-]+$/i);
    const text = [
      '||a.test^$script,redirect=../../manifest.json',
      '||b.test^$script,redirect=/etc/hosts',
      '||c.test^$script,redirect=https://evil.test/x.js',
      '||d.test^$script,redirect=noop.js',
    ].join('\n');
    const { network } = parseList(text, { listId: 'custom-evil', layer: 'subscription', env });
    const res = compileDnr(network, { redirectResources: untrusted, maxRules: 1000, maxRegexRules: 100 });
    const targets = res.redirects.map(
      (r) => (r.action as { redirect?: { extensionPath?: string } }).redirect,
    );
    expect(targets).toEqual([{ extensionPath: '/war/noop.js' }]);
    const json = JSON.stringify([res.rules, res.redirects]);
    for (const bad of ['manifest.json', '/etc/hosts', 'evil.test/x.js']) expect(json).not.toContain(bad);
  });

  it('pathological lines are bounded: huge lines, many options, nested regexes, control characters', () => {
    const text = [
      `||${'a'.repeat(100_000)}.test^`,
      `||x.test^$${'domain=a.test|'.repeat(5000)}`,
      `/${'(a+)+'.repeat(200)}$/`,
      '\u0000\u0001\u0002##div',
      '##' + '['.repeat(10_000),
    ].join('\n');
    const started = performance.now();
    const parsed = parseList(text, { listId: 'custom-evil', layer: 'subscription', env });
    compileDnr(parsed.network, { maxRules: 1000, maxRegexRules: 100 });
    compileListCosmetics('custom-evil', text, 'chromium');
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('My filters: a text over the size limit is refused, not parsed', () => {
    const res = checkRulesText('||a.test^\n'.repeat(2_000_000));
    expect(res.rules).toBe(0);
    expect(res.problems.length).toBeGreaterThan(0);
  });
});

describe('hostile backups and settings files', () => {
  it('uBlock Origin / AdGuard backups: wrong shapes are refused with a typed error', () => {
    for (const text of [
      '',
      'null',
      '[]',
      '"x"',
      '{}',
      '{"a":1}',
      'not json',
      '\uFEFF{',
      '{"__proto__":{"x":1}}',
    ]) {
      expect(() => parseBackup(text), text).toThrow(BackupImportError);
    }
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
  });

  it('uBlock Origin backup: only https list addresses without credentials are kept', () => {
    const plan = parseBackup(
      JSON.stringify({
        timeStamp: 1,
        version: '1.60.0',
        selectedFilterLists: [
          'javascript:alert(1)',
          'file:///etc/hosts',
          'data:text/plain,||a^',
          'http://evil.test/list.txt',
          'https://user:pass@evil.test/list.txt',
          'chrome-extension://abc/list.txt',
          'https://lists.example/good.txt',
        ],
        userFilters: '||ok.test^\nexample.com#%#alert(1)',
        whitelist: ['javascript:alert(1)', 'about:blank', '<script>', 'example.org'],
        netWhitelist: '',
      }),
    );
    expect(plan.customLists.map((l) => l.url)).toEqual(['https://lists.example/good.txt']);
    for (const site of plan.pausedSites) expect(site).toMatch(/^[a-z0-9.-]+$/);
  });

  it('NoAd backups: the outer shape is strict; a settings file must pass the full schema', () => {
    for (const raw of [
      null,
      [],
      'x',
      {},
      { format: 'noad-backup' },
      { format: 'noad-backup', version: 99 },
    ]) {
      expect(parseNoadBackup(raw), JSON.stringify(raw)).toBeNull();
    }
    const good = defaultConfig();
    const hostile: unknown[] = [
      { ...good, extra: '<script>' },
      { ...good, schemaVersion: 'x' },
      { ...good, protection: { ...good.protection, mode: 'off-by-one' } },
      { ...good, protection: { ...good.protection, pausedSites: ['javascript:alert(1)'] } },
      { ...good, customLists: [{ id: 'custom-a', title: 'x', url: 'javascript:alert(1)' }] },
      JSON.parse(`{"schemaVersion":${good.schemaVersion},"__proto__":{"polluted":1}}`),
      { ...good, schemaVersion: good.schemaVersion + 1 },
    ];
    for (const raw of hostile)
      expect(() => migrateConfigData(raw), JSON.stringify(raw).slice(0, 80)).toThrow();
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(migrateConfigData(good).config).toEqual(good);
  });
});
