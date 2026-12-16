/**
 * NoAd's engine against Ghostery's (oracle only) over every bundled list.
 * Every disagreement must be one of the documented semantic differences in
 * KNOWN_DIFFERENCES; see docs/DIFFERENTIAL.md.
 */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { classify, runDifferential } from '../differential/differential.ts';

const LISTS = [
  'ubo-unbreak',
  'ubo-quick-fixes',
  'easylist',
  'ubo-filters',
  'easyprivacy',
  'ubo-privacy',
  'ubo-badware',
  'ubo-cookies',
  'ubo-annoyances',
  'fanboy-annoyance',
  'stevenblack-hosts',
];

describe('differential: NoAd vs Ghostery', () => {
  it('agrees on every request except documented differences', { timeout: 300_000 }, async () => {
    const lists = await Promise.all(
      LISTS.map(async (id) => ({
        id,
        text: await readFile(new URL(`../../apps/extension/lists/${id}.txt`, import.meta.url), 'utf8'),
      })),
    );
    const r = runDifferential(lists);
    expect(r.samples).toBeGreaterThan(150_000);
    expect(r.bySource.benign.agree).toBe(r.bySource.benign.samples);
    expect(r.agree / r.samples).toBeGreaterThan(0.9995);

    const unexplained = [...r.noadOnly, ...r.ghosteryOnly]
      .filter((d) => classify(d) === undefined)
      .map(
        (d) =>
          `${d.sample.type} ${d.sample.url} <- ${d.sample.initiator ?? '-'}: noad ${d.noad.rule ?? '-'} | ghostery ${d.ghostery.rule ?? '-'}`,
      );
    expect(unexplained).toEqual([]);
  });
});
