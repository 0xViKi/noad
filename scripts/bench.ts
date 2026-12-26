/**
 * Engine benchmarks: NoAd vs Ghostery's adblocker (oracle only) on the
 * bundled list snapshots.
 *
 *   node --expose-gc scripts/bench.ts [mode | listId ...]   (default: aggressive, all lists)
 *
 * Each engine runs alone in its own process: in one process, the engine that
 * runs second is measured up to 4 times too slow (docs/BENCHMARKS.md).
 *
 * Measures parse, engine build, matching (per request, over a corpus aimed
 * at every rule plus ordinary requests), retained heap, and the Chromium DNR
 * compile. Numbers depend on the machine; compare runs on the same one.
 */
import { spawnSync } from 'node:child_process';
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
import { buildCorpus, GHOSTERY_TYPE } from '../tests/differential/differential.ts';

type EngineName = 'noad' | 'ghostery';
/** Set in the child processes: the one engine to measure. */
const only = process.env['NOAD_BENCH_ENGINE'] as EngineName | undefined;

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
if (!gc && !only) console.warn('run with node --expose-gc for heap figures');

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

interface Result {
  corpus: number;
  rules: number;
  parse: number;
  compile: number;
  build: number;
  snapshot: number;
  restore: number;
  memory: number;
  match: ReturnType<typeof measure>;
}

/** Parses every list; the corpus is built from the parsed rules. */
function parseAll(): { network: NetworkRule[][]; tParse: number } {
  const env = defaultPreprocessorEnv('chromium', 'webrequest');
  let tParse = 0;
  const network = lists.map((l) => {
    const [rules, t] = time(
      () => parseList(l.text, { listId: l.id, layer: 'subscription', env, maxDiagnostics: 0 }).network,
    );
    tParse += t;
    return rules;
  });
  return { network, tParse };
}

function measure(
  count: number,
  match: (i: number) => void,
): ReturnType<typeof percentiles> & { p99Best: number } {
  for (let i = 0; i < count; i++) match(i); // warm-up
  const out = new Float64Array(count);
  const best = new Float64Array(count).fill(Infinity);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < count; i++) {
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

/** In its own function, so that the parsed rules are gone when memory is measured. */
function compileAll() {
  const { network, tParse } = parseAll();
  let tCompile = 0;
  const snapshots = network.map((rules, i) => {
    const [seg, t] = time(() => compileSegment(lists[i]!.id, 'subscription', rules));
    tCompile += t;
    return serializeSegment(seg);
  });
  const reqs: FilterRequest[] = buildCorpus(network.flat()).map((s) => ({
    url: s.url,
    type: s.type,
    ...(s.initiator ? { initiator: s.initiator } : {}),
  }));
  return { snapshots, reqs, rules: network.reduce((n, l) => n + l.length, 0), tParse, tCompile };
}

function runNoad(): Result {
  const { snapshots, reqs, rules, tParse, tCompile } = compileAll();
  const base = heap();
  const [engine, restore] = time(
    () =>
      new FilterEngine(
        snapshots.map((b) => deserializeSegment(b)),
        true,
      ),
  );
  // The restored segments are views on the snapshot buffers, which stay alive with the engine.
  const snapshot = snapshots.reduce((n, b) => n + b.byteLength, 0);
  const memory = heap() - base + snapshot;
  snapshots.length = 0;
  return {
    corpus: reqs.length,
    rules,
    parse: tParse,
    compile: tCompile,
    build: tParse + tCompile,
    snapshot,
    restore,
    memory,
    match: measure(reqs.length, (i) => void engine.match(reqs[i]!)),
  };
}

function runGhostery(): Result {
  const reqs = buildCorpus(parseAll().network.flat()).map((s) => ({
    url: s.url,
    type: GHOSTERY_TYPE[s.type] as never,
    ...(s.initiator ? { sourceUrl: s.initiator } : {}),
  }));
  const text = lists
    .map((l) => l.text.replace(/^(?:0\.0\.0\.0|127\.0\.0\.1)[ \t]+([^\s#]+)[ \t]*(?:#.*)?$/gm, '||$1^'))
    .join('\n');
  const base = heap();
  const [engine, build] = time(() =>
    FiltersEngine.parse(text, { loadCosmeticFilters: false, loadNetworkFilters: true }),
  );
  return {
    corpus: reqs.length,
    rules: 0,
    parse: 0,
    compile: 0,
    build,
    snapshot: 0,
    restore: 0,
    memory: heap() - base,
    match: measure(reqs.length, (i) => void engine.match(Request.fromRawDetails(reqs[i]!))),
  };
}

/** Measures one engine in a fresh process. */
function inOwnProcess(engine: EngineName): Result {
  const run = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...ids], {
    env: { ...process.env, NOAD_BENCH_ENGINE: engine },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (run.status !== 0) throw new Error(`The ${engine} process failed.`);
  return JSON.parse(run.stdout) as Result;
}

function dnrCompile(): { time: number; rules: number } {
  const env = defaultPreprocessorEnv('chromium', 'dnr');
  const total = { time: 0, rules: 0 };
  for (const l of lists) {
    const { network } = parseList(l.text, { listId: l.id, layer: 'subscription', env, maxDiagnostics: 0 });
    const [out, t] = time(() =>
      compileDnr(network, { maxRules: 30_000, maxRegexRules: 1000, regexVerdict: () => true }),
    );
    total.time += t;
    total.rules += out.rules.length;
  }
  return total;
}

if (only) {
  process.stdout.write(JSON.stringify(only === 'noad' ? runNoad() : runGhostery()));
} else {
  const bytes = lists.reduce((n, l) => n + l.text.length, 0);
  console.log(`${mode ? `${mode} mode: ` : ''}${listIds.join(', ')} (${mib(bytes)})`);
  console.log(`node ${process.version}, ${process.platform}/${process.arch}\n`);
  const noad = inOwnProcess('noad');
  const ghostery = inOwnProcess('ghostery');
  const row = (k: string, a: string, b: string) =>
    console.log(`${k.padEnd(26)}${a.padStart(14)}${b.padStart(14)}`);
  row('', 'NoAd', 'Ghostery');
  row('network rules', String(noad.rules), '-');
  row('parse', ms(noad.parse), '-');
  row('compile segments', ms(noad.compile), '-');
  row('parse + build', ms(noad.build), ms(ghostery.build));
  row('snapshot size', mib(noad.snapshot), '-');
  row('restore from snapshot', ms(noad.restore), '-');
  row('retained memory', mib(noad.memory), mib(ghostery.memory));
  row(`match mean (${noad.corpus})`, us(noad.match.mean), us(ghostery.match.mean));
  row('match p50', us(noad.match.p50), us(ghostery.match.p50));
  row('match p99', us(noad.match.p99), us(ghostery.match.p99));
  row('match p99, best of 3 runs', us(noad.match.p99Best), us(ghostery.match.p99Best));
  row('match max', ms(noad.match.max), ms(ghostery.match.max));
  const dnr = dnrCompile();
  console.log(`\nDNR compile (per list, all lists): ${ms(dnr.time)} for ${dnr.rules} rules`);
}
