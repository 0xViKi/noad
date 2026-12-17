import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { corpusJsonl, parityCorpus } from '../parity/corpus.ts';
import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/**
 * Phase 9 exit check (Chromium Standard): for every request of the shared
 * corpus, the CLI (NoAd's DNR model over the rules the build ships) and
 * Chromium itself (`testMatchOutcome` over the installed rulesets) decide
 * alike: the same action, by the same rule or by a rule of equal rank.
 */
const CLI = fileURLToPath(new URL('../../dist/cli/noad.mjs', import.meta.url));

type Verdict = { action: string; list: string | null; id: number | null; priority: number | null };
type Sim = {
  chromium: {
    action: string;
    source: string;
    rule: { rulesetId: string; id: number; priority: number } | null;
  };
};

test('CLI and Chromium decide the corpus alike', async ({ openExtensionPage }) => {
  test.setTimeout(240_000);
  const corpus = parityCorpus();
  const dir = mkdtempSync(join(tmpdir(), 'noad-parity-'));
  writeFileSync(join(dir, 'corpus.jsonl'), corpusJsonl(corpus));
  // Without all-sites access Chromium applies no redirect rule: the CLI is told the same.
  const out = execFileSync(
    process.execPath,
    [
      CLI,
      'test-url',
      '--corpus',
      join(dir, 'corpus.jsonl'),
      '--target',
      'chromium-standard',
      '--no-site-access',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const cli = out
    .trim()
    .split('\n')
    .map((l) => (JSON.parse(l) as { 'chromium-standard': Verdict })['chromium-standard']);
  expect(cli).toHaveLength(corpus.length);

  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const differences: string[] = [];
  const counts: Record<string, number> = {};
  for (const [i, s] of corpus.entries()) {
    const request = { url: s.url, type: s.type, ...(s.initiator ? { initiator: s.initiator } : {}) };
    const r = (await rpc(ui, 'rules.simulate', { request })) as Sim;
    expect(r.chromium.source).toBe('browser');
    const b = r.chromium;
    const c = cli[i]!;
    counts[b.action] = (counts[b.action] ?? 0) + 1;
    const sameRule = b.rule === null ? c.id === null : b.rule.rulesetId === c.list && b.rule.id === c.id;
    const tie = b.rule !== null && c.priority === b.rule.priority;
    if (b.action !== c.action || !(sameRule || tie)) {
      differences.push(
        `${s.type} ${s.url} from ${s.initiator ?? '-'}: Chromium ${b.action} ${b.rule ? `${b.rule.rulesetId}#${b.rule.id}` : ''}, CLI ${c.action} ${c.list ?? ''}#${c.id ?? ''}`,
      );
    }
  }
  console.log(`parity (Chromium Standard): ${corpus.length} requests`, counts);
  expect(differences).toEqual([]);
  // The corpus exercises blocks, exceptions and clean requests.
  expect(counts['block'] ?? 0).toBeGreaterThan(100);
  expect((counts['allow'] ?? 0) + (counts['none'] ?? 0)).toBeGreaterThan(30);
});
