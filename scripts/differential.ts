/**
 * Differential report: NoAd vs Ghostery's engine over the bundled lists.
 *
 *   node scripts/differential.ts [listId ...]   (default: easylist easyprivacy)
 *
 * Prints agreement and the disagreements, grouped by direction.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { classify, runDifferential } from '../tests/differential/differential.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const listIds = ids.length > 0 ? ids : ['easylist', 'easyprivacy'];
const lists = await Promise.all(
  listIds.map(async (id) => ({ id, text: await readFile(`${root}apps/extension/lists/${id}.txt`, 'utf8') })),
);
const t = performance.now();
const r = runDifferential(lists);
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(2)}%`;
console.log(`lists: ${r.lists.join(', ')}  (${((performance.now() - t) / 1000).toFixed(1)} s)`);
console.log(`samples ${r.samples}, agreement ${pct(r.agree, r.samples)}`);
for (const [source, b] of Object.entries(r.bySource))
  console.log(`  ${source}: ${b.samples}, ${pct(b.agree, b.samples)}`);
const show = (title: string, ds: typeof r.noadOnly) => {
  console.log(`\n${title}: ${ds.length}`);
  for (const d of ds.slice(0, Number(process.env['SHOW'] ?? 25))) {
    console.log(`  ${d.sample.type} ${d.sample.url} <- ${d.sample.initiator ?? '-'}`);
    console.log(`    sample from: ${d.sample.rule ?? d.sample.source}`);
    console.log(`    noad: ${d.noad.rule ?? '-'} | ghostery: ${d.ghostery.rule ?? '-'}`);
  }
};
show('NoAd blocks, Ghostery does not', r.noadOnly);
show('Ghostery blocks, NoAd does not', r.ghosteryOnly);

const unexplained = [...r.noadOnly, ...r.ghosteryOnly].filter((d) => classify(d) === undefined);
const byKind = new Map<string, number>();
for (const d of [...r.noadOnly, ...r.ghosteryOnly]) {
  const k = classify(d) ?? 'UNEXPLAINED';
  byKind.set(k, (byKind.get(k) ?? 0) + 1);
}
console.log('\nby cause:');
for (const [k, n] of byKind) console.log(`  ${k}: ${n}`);
if (unexplained.length > 0) process.exitCode = 1;
