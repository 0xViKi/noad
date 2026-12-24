/**
 * Phase 6 lists: NoAd's URL cleaning and the bundled threat feeds compile for
 * both engines, within Chromium's rule budget.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CATALOG,
  TRACKING_PARAMS,
  URL_CLEANING_RULES,
  blockCategory,
  engineListIds,
  isNoAdList,
  rulesetIdsForMode,
} from '../../packages/catalog/src/index.ts';
import { stripParams } from '../../packages/browser-adapters/src/enforcement.ts';
import { FilterEngine, compileSegments } from '../../packages/filter-engine/src/index.ts';
import { compileDnr } from '../../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';

const list = (id: string) =>
  readFileSync(new URL(`../../apps/extension/lists/${id}.txt`, import.meta.url), 'utf8');

const parse = (id: string, text: string) =>
  parseList(text, {
    listId: id,
    layer: 'subscription',
    env: defaultPreprocessorEnv('chromium', 'dnr'),
    maxDiagnostics: 0,
  }).network;
const compile = (id: string, text: string) =>
  compileDnr(parse(id, text), { maxRules: 30_000, maxRegexRules: 1000 });

describe('URL cleaning', () => {
  it('removes exact parameter names only, from pages and frames', () => {
    expect(new Set(TRACKING_PARAMS).size).toBe(TRACKING_PARAMS.length);
    for (const p of TRACKING_PARAMS) expect(p).toMatch(/^[a-z_][a-z0-9_-]*$/i);
    // Chromium applies one redirect per request: one rule removes every parameter.
    const out = compile(URL_CLEANING_RULES.id, URL_CLEANING_RULES.text);
    expect(out.rules).toHaveLength(1);
    expect(out.rules[0]!.action).toEqual({
      type: 'redirect',
      redirect: { transform: { queryTransform: { removeParams: [...TRACKING_PARAMS].sort() } } },
    });
    expect(out.rules[0]!.condition.resourceTypes).toEqual(['main_frame', 'sub_frame']);
  });

  it('is on in every mode and can be turned off like a list', () => {
    expect(rulesetIdsForMode('light')).toContain(URL_CLEANING_RULES.id);
    expect(engineListIds('medium')).toContain(URL_CLEANING_RULES.id);
    expect(engineListIds('medium', { disabled: [URL_CLEANING_RULES.id], custom: [] })).not.toContain(
      URL_CLEANING_RULES.id,
    );
  });

  it('strips the parameters in the engine and keeps the others', () => {
    const engine = new FilterEngine(
      compileSegments(parse(URL_CLEANING_RULES.id, URL_CLEANING_RULES.text)),
      true,
    );
    const url = 'https://shop.example/item?id=7&utm_source=news&fbclid=abc&color=red';
    const params = engine.removeParams({ url, type: 'document' });
    // Every known name is a candidate; only those present are removed.
    expect(params?.names).toHaveLength(TRACKING_PARAMS.length);
    expect(stripParams(url, params!)).toBe('https://shop.example/item?id=7&color=red');
    expect(engine.removeParams({ url: 'https://shop.example/a.js?utm_source=x', type: 'script' })).toBeNull();
  });
});

describe('threat feeds', () => {
  // NoAd's own lists may be empty (they start with their header only).
  const feeds = CATALOG.filter(
    (e) => e.category === 'security' && e.id !== 'ubo-badware' && !isNoAdList(e.id),
  );

  it.each(feeds.map((e) => e.id))('%s compiles within one ruleset and counts as threats', (id) => {
    const out = compile(id, list(id));
    expect(out.rules.length).toBeGreaterThan(0);
    expect(out.rules.length).toBeLessThan(30_000);
    expect(out.diagnostics.filter((d) => d.code === 'NOAD-K004')).toEqual([]);
    expect(blockCategory(id)).toBe('threats');
  });

  it('blocks malware and phishing domains in Light mode', () => {
    expect(rulesetIdsForMode('light')).toEqual(expect.arrayContaining(['urlhaus', 'phishing-filter']));
    expect(rulesetIdsForMode('medium')).toContain('nocoin');
  });
});
