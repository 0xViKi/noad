/**
 * Lists added after 2.0.0: AdGuard URL Tracking and uBO LAN (Strong), and the
 * optional HaGeZi Multi PRO (off until the user turns it on).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CATALOG,
  DEFAULT_SELECTION,
  catalogEntry,
  engineListIds,
  generatedList,
} from '../../packages/catalog/src/index.ts';
import { stripParams } from '../../packages/browser-adapters/src/enforcement.ts';
import { FilterEngine, compileSegments } from '../../packages/filter-engine/src/index.ts';
import { compileDnr } from '../../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import {
  DEFAULT_OFF_LISTS,
  HAGEZI_PRO_LIST_ID,
  defaultConfig,
} from '../../packages/shared-types/src/config.ts';
import { ruleResources } from '../../apps/extension/manifest.ts';

const list = (id: string) =>
  readFileSync(new URL(`../../apps/extension/lists/${id}.txt`, import.meta.url), 'utf8');
const parse = (id: string, env = defaultPreprocessorEnv('firefox', 'webrequest')) =>
  parseList(list(id), { listId: id, layer: 'subscription', env, maxDiagnostics: 0 }).network;
const engine = (id: string) => new FilterEngine(compileSegments(parse(id)), true);
const dnr = (id: string) =>
  compileDnr(parse(id, defaultPreprocessorEnv('chromium', 'dnr')), {
    maxRules: 30_000,
    maxRegexRules: 1000,
    regexVerdict: () => true,
  });

describe('modes', () => {
  it('turns AdGuard URL Tracking and uBO LAN on from Strong', () => {
    expect(engineListIds('medium')).not.toContain('adguard-url-tracking');
    expect(engineListIds('medium')).not.toContain('ubo-lan');
    expect(engineListIds('strong')).toEqual(expect.arrayContaining(['adguard-url-tracking', 'ubo-lan']));
  });
});

describe('optional lists', () => {
  it('every optional catalogue list is off by default, and every default-off list exists', () => {
    const optional = CATALOG.filter((e) => e.optional !== undefined).map((e) => e.id);
    expect(optional).toEqual([HAGEZI_PRO_LIST_ID]);
    for (const id of optional) expect(DEFAULT_OFF_LISTS).toContain(id);
    for (const id of DEFAULT_OFF_LISTS) {
      expect(catalogEntry(id)?.optional !== undefined || generatedList(id) !== undefined).toBe(true);
    }
    expect(defaultConfig().lists.disabled).toEqual([...DEFAULT_OFF_LISTS]);
    expect(DEFAULT_SELECTION.disabled).toEqual(DEFAULT_OFF_LISTS);
  });

  it('HaGeZi Multi PRO is in no mode until turned on, then in every mode', () => {
    for (const mode of ['light', 'aggressive'] as const) {
      expect(engineListIds(mode)).not.toContain(HAGEZI_PRO_LIST_ID);
      expect(engineListIds(mode, { disabled: [], custom: [] })).toContain(HAGEZI_PRO_LIST_ID);
    }
  });

  it('Chromium installs its ruleset disabled, and all rulesets fit the enabled-ruleset limit', () => {
    const res = ruleResources();
    for (const id of DEFAULT_OFF_LISTS) expect(res.find((r) => r.id === id)?.enabled).toBe(false);
    // Chromium enables at most 50 static rulesets at once: every list plus its redirect ruleset.
    expect(res.length).toBeLessThanOrEqual(50);
  });
});

describe('AdGuard URL Tracking', () => {
  it('removes parameters NoAd’s own URL cleaning does not know', () => {
    const e = engine('adguard-url-tracking');
    const url = 'https://shop.example/item?id=7&pjclid=abc';
    const params = e.removeParams({ url, type: 'document' });
    expect(params).not.toBeNull();
    expect(stripParams(url, params!)).toBe('https://shop.example/item?id=7');
  });

  it('compiles to Chromium rules within budget', () => {
    const out = dnr('adguard-url-tracking');
    expect(out.rules.length).toBeGreaterThan(500);
    expect(out.rules.length).toBeLessThan(2000);
  });
});

describe('uBO LAN', () => {
  it('blocks public sites reaching local addresses, not local pages themselves', () => {
    const e = engine('ubo-lan');
    const block = (url: string, initiator: string) =>
      e.match({ url, type: 'xmlhttprequest', initiator }).action === 'block';
    expect(block('http://192.168.1.1/api', 'https://news.test/')).toBe(true);
    expect(block('http://localhost:8080/x', 'https://news.test/')).toBe(true);
    expect(block('http://router.home.arpa/', 'https://news.test/')).toBe(true);
    // Same-site and local pages may use local addresses.
    expect(block('http://192.168.1.1/api', 'http://192.168.1.1/')).toBe(false);
    expect(block('http://localhost:8080/x', 'http://localhost:3000/')).toBe(false);
    expect(block('https://news.test/a.js', 'https://news.test/')).toBe(false);
  });

  it('compiles for Chromium, regexes included', () => {
    const out = dnr('ubo-lan');
    expect(out.rules.length).toBeGreaterThan(10);
    expect(out.rules.filter((r) => r.condition.regexFilter !== undefined).length).toBeGreaterThan(0);
  });
});

describe('HaGeZi Multi PRO', () => {
  it('blocks its hostnames and their subdomains', () => {
    const e = engine(HAGEZI_PRO_LIST_ID);
    const req = (url: string) => e.match({ url, type: 'script', initiator: 'https://news.test/' }).action;
    expect(req('https://telemetry.001-studio.com/t.js')).toBe('block');
    expect(req('https://a.telemetry.001-studio.com/t.js')).toBe('block');
    expect(req('https://news.test/app.js')).toBe('none');
  });

  it('packs about 240,000 hostnames into few Chromium rules', () => {
    expect(parse(HAGEZI_PRO_LIST_ID).length).toBeGreaterThan(200_000);
    const out = dnr(HAGEZI_PRO_LIST_ID);
    expect(out.rules.length).toBeLessThan(100);
  });
});
