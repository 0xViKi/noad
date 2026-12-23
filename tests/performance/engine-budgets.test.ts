/**
 * Performance gates on the default (Medium) list set: they fail on a large
 * regression, not on machine noise. Limits are several times the measured
 * values in docs/PERFORMANCE.md (a Linux container; CI runners are slower).
 * Precise figures come from `node --expose-gc scripts/bench.ts`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { catalogIdsFor } from '../../packages/catalog/src/index.ts';
import {
  compileSegment,
  deserializeSegment,
  FilterEngine,
  type FilterRequest,
  serializeSegment,
} from '../../packages/filter-engine/src/index.ts';
import { compileDnr } from '../../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import type { NetworkRule } from '../../packages/shared-types/src/index.ts';
import { buildCorpus } from '../differential/differential.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lists = catalogIdsFor('medium').map((id) => ({
  id,
  text: readFileSync(`${root}apps/extension/lists/${id}.txt`, 'utf8'),
}));
const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const v = fn();
  return [v, performance.now() - t];
};

/** Measured for 1.0.0: parse + build 1.1 s, restore 41 ms, match mean 27 µs (p50 23 µs), DNR compile 0.7 s. */
const BUDGET = { parseBuildMs: 5000, restoreMs: 250, matchMeanUs: 150, matchP50Us: 100, dnrCompileMs: 5000 };

describe('engine performance (Medium lists)', () => {
  const env = defaultPreprocessorEnv('chromium', 'webrequest');
  const all: NetworkRule[] = [];
  const snapshots: ArrayBuffer[] = [];
  const [, tBuild] = time(() => {
    for (const l of lists) {
      const network = parseList(l.text, {
        listId: l.id,
        layer: 'subscription',
        env,
        maxDiagnostics: 0,
      }).network;
      snapshots.push(serializeSegment(compileSegment(l.id, 'subscription', network)));
      for (const r of network) all.push(r);
    }
  });

  it(`parses and builds within ${BUDGET.parseBuildMs} ms`, () => {
    expect(all.length).toBeGreaterThan(100_000);
    expect(tBuild).toBeLessThan(BUDGET.parseBuildMs);
  });

  const [engine, tRestore] = time(
    () =>
      new FilterEngine(
        snapshots.map((b) => deserializeSegment(b)),
        true,
      ),
  );

  it(`restores the engine from its snapshot within ${BUDGET.restoreMs} ms`, () => {
    expect(tRestore).toBeLessThan(BUDGET.restoreMs);
  });

  it(`matches a request in under ${BUDGET.matchMeanUs} µs on average`, () => {
    const reqs: FilterRequest[] = buildCorpus(all).map((s) => ({
      url: s.url,
      type: s.type,
      ...(s.initiator ? { initiator: s.initiator } : {}),
    }));
    for (const r of reqs) engine.match(r); // warm-up
    const samples = new Float64Array(reqs.length);
    reqs.forEach((r, i) => {
      const t = performance.now();
      engine.match(r);
      samples[i] = performance.now() - t;
    });
    const sorted = Float64Array.from(samples).sort();
    const mean = (samples.reduce((a, b) => a + b, 0) / samples.length) * 1000;
    const p50 = sorted[Math.floor(sorted.length / 2)]! * 1000;
    console.log(`match over ${reqs.length} requests: mean ${mean.toFixed(1)} µs, p50 ${p50.toFixed(1)} µs`);
    expect(mean).toBeLessThan(BUDGET.matchMeanUs);
    expect(p50).toBeLessThan(BUDGET.matchP50Us);
  }, 60_000);

  it(`compiles the lists to DNR within ${BUDGET.dnrCompileMs} ms`, () => {
    const dnrEnv = defaultPreprocessorEnv('chromium', 'dnr');
    const [, t] = time(() => {
      for (const l of lists) {
        const network = parseList(l.text, {
          listId: l.id,
          layer: 'subscription',
          env: dnrEnv,
          maxDiagnostics: 0,
        }).network;
        compileDnr(network, { maxRules: 30_000, maxRegexRules: 1000, regexVerdict: () => true });
      }
    });
    expect(t).toBeLessThan(BUDGET.dnrCompileMs);
  }, 30_000);
});
