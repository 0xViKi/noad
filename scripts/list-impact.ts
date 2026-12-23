/**
 * What a candidate filter list would add, before it joins the catalogue.
 *
 *   node scripts/list-impact.ts <mode> <id>=<file> [<id>=<file> ...]
 *
 * For each candidate, against the bundled lists of <mode> (snapshots in
 * apps/extension/lists, plus NoAd's generated lists):
 *
 * - size: lines, network and cosmetic rules, rules NoAd cannot use;
 * - Chromium Standard: DNR rules after compile (regex rules apart) and the
 *   ruleset file size;
 * - overlap: each blocking hostname rule is checked with the base engine
 *   (a third-party script request to that host); `$removeparam` names are
 *   compared with the base lists' names; other rules by their text;
 * - conflicts: candidate hostnames the base lists explicitly allow (`@@`);
 * - speed (Firefox and Chromium Full engine): parse + build, the compiled
 *   snapshot size and match time per request, base vs base + candidate, on the same
 *   request corpus.
 *
 * Numbers depend on the machine: compare runs made on the same one.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { catalogIdsFor, DEFAULT_SELECTION, GENERATED_LISTS } from '../packages/catalog/src/index.ts';
import {
  compileSegment,
  FilterEngine,
  type FilterRequest,
  serializeSegment,
} from '../packages/filter-engine/src/index.ts';
import { compileDnr } from '../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../packages/rule-parser/src/index.ts';
import type { NetworkRule } from '../packages/shared-types/src/index.ts';
import { buildCorpus } from '../tests/differential/differential.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const [modeArg, ...pairs] = process.argv.slice(2);
const MODES = ['light', 'medium', 'strong', 'aggressive'] as const;
const mode = MODES.find((m) => m === modeArg);
if (!mode || pairs.length === 0) {
  console.error('usage: node scripts/list-impact.ts <mode> <id>=<file> ...');
  process.exit(2);
}

const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const v = fn();
  return [v, performance.now() - t];
};
/** The fastest of three runs (builds vary with the garbage collector). */
const best3 = <T>(fn: () => T): [T, number] => {
  let out = time(fn);
  for (let i = 0; i < 2; i++) {
    const n = time(fn);
    if (n[1] < out[1]) out = n;
  }
  return out;
};

interface List {
  id: string;
  text: string;
}
const base: List[] = [
  ...(await Promise.all(
    // As a new install has the mode: opt-in lists off.
    catalogIdsFor(mode).map(async (id) => ({
      id,
      text: await readFile(`${root}apps/extension/lists/${id}.txt`, 'utf8'),
    })),
  )),
  ...GENERATED_LISTS.filter(
    (g) => MODES.indexOf(g.minMode) <= MODES.indexOf(mode) && !DEFAULT_SELECTION.disabled.includes(g.id),
  ).map((g) => ({
    id: g.id,
    text: g.text,
  })),
];
const candidates: List[] = await Promise.all(
  pairs.map(async (p) => {
    const i = p.indexOf('=');
    return { id: p.slice(0, i), text: await readFile(p.slice(i + 1), 'utf8') };
  }),
);

const engineEnv = defaultPreprocessorEnv('firefox', 'webrequest');
const dnrEnv = defaultPreprocessorEnv('chromium', 'dnr');
const parse = (l: List, env = engineEnv) =>
  parseList(l.text, { listId: l.id, layer: 'subscription', env, maxDiagnostics: 100_000 });
const build = (lists: List[]) => {
  const rules: NetworkRule[] = [];
  const segs = lists.map((l) => {
    const network = parse(l).network;
    for (const r of network) rules.push(r);
    return compileSegment(l.id, 'subscription', network);
  });
  return { engine: new FilterEngine(segs, true), rules };
};

/** Match timing over `reqs`: mean and p99 (best of three passes per request), in µs. */
function matchTime(engine: FilterEngine, reqs: FilterRequest[]): { mean: number; p99: number } {
  for (const r of reqs) engine.match(r);
  const best = new Float64Array(reqs.length).fill(Infinity);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < reqs.length; i++) {
      const t = performance.now();
      engine.match(reqs[i]!);
      best[i] = Math.min(best[i]!, performance.now() - t);
    }
  }
  const s = Float64Array.from(best).sort();
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { mean: mean * 1000, p99: s[Math.floor(s.length * 0.99)]! * 1000 };
}

const fmt = (n: number, d = 0) =>
  n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = (a: number, b: number) => (b === 0 ? '–' : `${fmt((100 * a) / b, 1)} %`);

console.log(`Base: ${mode} mode, ${base.length} lists. node ${process.version}\n`);

build(base); // warm-up: the first build includes the JIT's work
const [baseBuilt, tBase] = best3(() => build(base));
const baseSnapshot = base.reduce(
  (n, l) => n + serializeSegment(compileSegment(l.id, 'subscription', parse(l).network)).byteLength,
  0,
);
const baseRemoveparams = new Set(
  baseBuilt.rules
    .filter((r) => !r.exception && typeof r.removeparam === 'string')
    .map((r) => r.removeparam as string),
);
const baseRaw = new Set(baseBuilt.rules.map((r) => r.raw));
const baseAllowedHosts = new Set(
  baseBuilt.rules
    .filter((r) => r.exception && r.pattern.kind === 'hostname' && !r.initiatorDomains)
    .map((r) => (r.pattern as { hostname: string }).hostname),
);

for (const cand of candidates) {
  const parsed = parse(cand);
  const network = parsed.network;
  const cosmetic = parsed.cosmetic.length;
  const unusable = parsed.stats.dropped;
  const lines = cand.text.split('\n').filter((l) => l.trim() !== '' && !/^[!#[]/.test(l.trim())).length;

  // Chromium Standard.
  const dnrNetwork = parse(cand, dnrEnv).network;
  const dnr = compileDnr(dnrNetwork, { maxRules: 300_000, maxRegexRules: 1000, regexVerdict: () => true });
  const regexRules = dnr.rules.filter((r) => r.condition.regexFilter !== undefined).length;
  const dnrBytes = Buffer.byteLength(JSON.stringify(dnr.rules));

  // Overlap.
  const hostRules = network.filter(
    (r) =>
      !r.exception &&
      r.pattern.kind === 'hostname' &&
      !r.initiatorDomains &&
      r.removeparam === undefined &&
      r.redirect === undefined &&
      r.csp === undefined,
  );
  let covered = 0;
  let conflicts = 0;
  for (const r of hostRules) {
    const host = (r.pattern as { hostname: string }).hostname;
    if (baseAllowedHosts.has(host)) conflicts++;
    const d = baseBuilt.engine.match({
      url: `https://${host}/x.js`,
      type: 'script',
      initiator: 'https://example.org/',
    });
    // NoAd's own Aggressive rule (all third-party scripts) does not count as cover.
    const byLists = [d.decidedBy, ...d.overridden].some(
      (m) => m !== undefined && !m.rule.exception && m.rule.origin.listId !== 'noad-aggressive',
    );
    if ((d.action === 'block' || d.action === 'redirect') && byLists) covered++;
  }
  const params = network.filter((r) => !r.exception && r.removeparam !== undefined);
  const namedParams = params.filter((r) => typeof r.removeparam === 'string');
  const paramsCovered = namedParams.filter((r) => baseRemoveparams.has(r.removeparam as string)).length;
  const other = network.filter((r) => !hostRules.includes(r) && !params.includes(r));
  const otherCovered = other.filter((r) => baseRaw.has(r.raw)).length;

  // Speed: base vs base + candidate, same corpus (requests aimed at both).
  const [withBuilt, tWith] = best3(() => build([...base, cand]));
  // What the extension stores and restores for the list (the compiled segment).
  const snapshotBytes = serializeSegment(compileSegment(cand.id, 'subscription', network)).byteLength;
  const corpus: FilterRequest[] = buildCorpus([
    ...baseBuilt.rules.slice(0, 20_000),
    ...network.slice(0, 20_000),
  ]).map((s) => ({ url: s.url, type: s.type, ...(s.initiator ? { initiator: s.initiator } : {}) }));
  const mBase = matchTime(baseBuilt.engine, corpus);
  const mWith = matchTime(withBuilt.engine, corpus);

  const row = (k: string, v: string) => console.log(`  ${k.padEnd(34)}${v}`);
  console.log(`${cand.id}`);
  row('lines with rules', fmt(lines));
  row('network rules / cosmetic rules', `${fmt(network.length)} / ${fmt(cosmetic)}`);
  row('lines NoAd cannot use', fmt(unusable));
  row('DNR rules (regex)', `${fmt(dnr.rules.length)} (${fmt(regexRules)})`);
  row('DNR ruleset size', `${fmt(dnrBytes / 1024)} KiB`);
  if (hostRules.length > 0) {
    row(
      'hostname rules already blocked',
      `${fmt(covered)} of ${fmt(hostRules.length)} (${pct(covered, hostRules.length)})`,
    );
    row('new hostnames', fmt(hostRules.length - covered));
    row('hostnames the base lists allow', fmt(conflicts));
  }
  if (params.length > 0) {
    row('$removeparam rules', fmt(params.length));
    row(
      'named parameters already removed',
      `${fmt(paramsCovered)} of ${fmt(namedParams.length)} (${pct(paramsCovered, namedParams.length)})`,
    );
  }
  if (other.length > 0)
    row('other rules in base (same text)', `${fmt(otherCovered)} of ${fmt(other.length)}`);
  row(
    'engine parse + build',
    `${fmt(tBase)} → ${fmt(tWith)} ms (${tWith >= tBase ? '+' : ''}${fmt(tWith - tBase)})`,
  );
  row(
    'engine snapshot',
    `+${fmt(snapshotBytes / 2 ** 20, 2)} MiB (base ${fmt(baseSnapshot / 2 ** 20, 1)} MiB)`,
  );
  row(`match mean (${fmt(corpus.length)} requests)`, `${fmt(mBase.mean, 2)} → ${fmt(mWith.mean, 2)} µs`);
  row('match p99', `${fmt(mBase.p99, 2)} → ${fmt(mWith.p99, 2)} µs`);
  console.log('');
}
