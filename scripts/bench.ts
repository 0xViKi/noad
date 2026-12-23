/**
 * Engine benchmarks: NoAd vs Ghostery's adblocker (oracle only) on the
 * bundled list snapshots.
 *
 *   node --expose-gc scripts/bench.ts [mode | listId ...]   (default: aggressive, all lists)
 *
 * Measures parse, engine build, matching (per request, over a corpus aimed
 * at every rule plus ordinary requests), retained heap, and the Chromium DNR
 * compile. Numbers depend on the machine; compare runs on the same one.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FiltersEngine, Request } from '@ghostery/adblocker';
import { catalogIdsFor } from '../packages/catalog/src/index.ts';
import {
  compileSegment,
  deserializeSegment,
  FilterEngine,
  type FilterRequest,
  serializeSegment,
} from '../packages/filter-engine/src/index.ts';
import { compileDnr } from '../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../packages/rule-parser/src/index.ts';
import type { NetworkRule } from '../packages/shared-types/src/index.ts';
import { buildCorpus, GHOSTERY_TYPE, type Sample } from '../tests/differential/differential.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const ids = process.argv.slice(2);
const MODES = ['light', 'medium', 'strong', 'aggressive'] as const;
const mode =
  MODES.find((m) => ids.length === 1 && ids[0] === m) ?? (ids.length === 0 ? 'aggressive' : undefined);
// A mode's lists as a new install has them (opt-in lists off).
const listIds = mode ? catalogIdsFor(mode) : ids;
const lists = await Promise.all(
  listIds.map(async (id) => ({ id, text: await readFile(`${root}apps/extension/lists/${id}.txt`, 'utf8') })),
);
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) console.warn('run with node --expose-gc for heap figures');

const heap = (): number => {
  gc?.();
  gc?.();
  // Ghostery keeps its engine in typed arrays, which live outside the JS heap.
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
};
const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const v = fn();
  return [v, performance.now() - t];
};
const ms = (n: number) => `${n.toFixed(0)} ms`;
const mib = (n: number) => `${(n / 2 ** 20).toFixed(1)} MiB`;
const us = (n: number) => `${(n * 1000).toFixed(2)} µs`;

function percentiles(samples: Float64Array): { mean: number; p50: number; p99: number; max: number } {
  const s = Float64Array.from(samples).sort();
  let sum = 0;
  for (const v of s) sum += v;
  return {
    mean: sum / s.length,
    p50: s[Math.floor(s.length * 0.5)]!,
    p99: s[Math.floor(s.length * 0.99)]!,
    max: s[s.length - 1]!,
  };
}

const bytes = lists.reduce((n, l) => n + l.text.length, 0);
console.log(`${mode ? `${mode} mode: ` : ''}${listIds.join(', ')} (${mib(bytes)})`);
console.log(`node ${process.version}, ${process.platform}/${process.arch}\n`);

// --- NoAd -----------------------------------------------------------------
const env = defaultPreprocessorEnv('chromium', 'webrequest');
/** Parses and compiles one list at a time, as the extension does; returns only the snapshots. */
function compileAll(): {
  snapshots: ArrayBuffer[];
  corpus: Sample[];
  ruleCount: number;
  tParse: number;
  tCompile: number;
} {
  const all: NetworkRule[] = [];
  const snapshots: ArrayBuffer[] = [];
  let tParse = 0;
  let tCompile = 0;
  for (const l of lists) {
    const [network, tp] = time(
      () => parseList(l.text, { listId: l.id, layer: 'subscription', env, maxDiagnostics: 0 }).network,
    );
    const [seg, tc] = time(() => compileSegment(l.id, 'subscription', network));
    tParse += tp;
    tCompile += tc;
    snapshots.push(serializeSegment(seg));
    for (const r of network) all.push(r);
  }
  return { snapshots, corpus: buildCorpus(all), ruleCount: all.length, tParse, tCompile };
}
const compiled = compileAll();
const { corpus, ruleCount, tParse, tCompile } = compiled;
let snapshots = compiled.snapshots;
const base = heap();
const [noad, tRestore] = time(
  () =>
    new FilterEngine(
      snapshots.map((b) => deserializeSegment(b)),
      true,
    ),
);
// The restored segments are views on the snapshot buffers, which stay alive with the engine.
const snapshotBytes = snapshots.reduce((n, b) => n + b.byteLength, 0);
const noadHeap = heap() - base + snapshotBytes;
snapshots = [];

// --- Ghostery -------------------------------------------------------------
const ghosteryText = lists
  .map((l) => l.text.replace(/^(?:0\.0\.0\.0|127\.0\.0\.1)[ \t]+([^\s#]+)[ \t]*(?:#.*)?$/gm, '||$1^'))
  .join('\n');
const ghosteryBase = heap();
const [ghostery, tGhostery] = time(() =>
  FiltersEngine.parse(ghosteryText, { loadCosmeticFilters: false, loadNetworkFilters: true }),
);
const ghosteryHeap = heap() - ghosteryBase;

// --- Matching -------------------------------------------------------------
const noadReqs: FilterRequest[] = corpus.map((s) => ({
  url: s.url,
  type: s.type,
  ...(s.initiator ? { initiator: s.initiator } : {}),
}));
const ghosteryRaw = corpus.map((s) => ({
  url: s.url,
  type: GHOSTERY_TYPE[s.type] as never,
  ...(s.initiator ? { sourceUrl: s.initiator } : {}),
}));

function measure(match: (i: number) => void): ReturnType<typeof percentiles> & { p99Best: number } {
  for (let i = 0; i < corpus.length; i++) match(i); // warm-up
  const out = new Float64Array(corpus.length);
  const best = new Float64Array(corpus.length).fill(Infinity);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < corpus.length; i++) {
      const t = performance.now();
      match(i);
      const d = performance.now() - t;
      if (pass === 0) out[i] = d;
      best[i] = Math.min(best[i] as number, d);
    }
  }
  return { ...percentiles(out), p99Best: percentiles(best).p99 };
}
// Request parsing (URL, hostname, party) is part of the cost for both engines.
const mNoad = measure((i) => void noad.match(noadReqs[i]!));
const mGhostery = measure((i) => void ghostery.match(Request.fromRawDetails(ghosteryRaw[i]!)));

// --- DNR compile ------------------------------------------------------------
const dnrEnv = defaultPreprocessorEnv('chromium', 'dnr');
let tDnr = 0;
let dnrRules = 0;
for (const l of lists) {
  const network: NetworkRule[] = parseList(l.text, {
    listId: l.id,
    layer: 'subscription',
    env: dnrEnv,
    maxDiagnostics: 0,
  }).network;
  const [out, t] = time(() =>
    compileDnr(network, { maxRules: 30_000, maxRegexRules: 1000, regexVerdict: () => true }),
  );
  tDnr += t;
  dnrRules += out.rules.length;
}

const row = (k: string, a: string, b: string) =>
  console.log(`${k.padEnd(26)}${a.padStart(14)}${b.padStart(14)}`);
row('', 'NoAd', 'Ghostery');
row('network rules', String(ruleCount), '-');
row('parse', ms(tParse), '-');
row('compile segments', ms(tCompile), '-');
row('parse + build', ms(tParse + tCompile), ms(tGhostery));
row('snapshot size', mib(snapshotBytes), '-');
row('restore from snapshot', ms(tRestore), '-');
row('retained memory', mib(noadHeap), mib(ghosteryHeap));
row(`match mean (${corpus.length})`, us(mNoad.mean), us(mGhostery.mean));
row('match p50', us(mNoad.p50), us(mGhostery.p50));
row('match p99', us(mNoad.p99), us(mGhostery.p99));
row('match p99, best of 3 runs', us(mNoad.p99Best), us(mGhostery.p99Best));
row('match max', ms(mNoad.max), ms(mGhostery.max));
console.log(`\nDNR compile (per list, all lists): ${ms(tDnr)} for ${dnrRules} rules`);
