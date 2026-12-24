/**
 * Compiles the bundled list snapshots into Chromium static DNR rulesets.
 * Used by build-extension.ts for the `chromium` target.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  GENERATED_LISTS,
  CATALOG,
  hasRedirectRuleset,
  redirectRulesetId,
  trustsScriptlets,
  trustsUrlSkip,
} from '../packages/catalog/src/index.ts';
import { redirectPaths } from '../packages/scriptlets/src/catalog.ts';
import { blockingIdRanges, compileDnr } from '../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../packages/rule-parser/src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const LISTS_DIR = `${root}apps/extension/lists`;

/** Per static ruleset. Chromium guarantees 30,000 static rules across enabled rulesets. */
const MAX_RULES_PER_RULESET = 30_000;
const MAX_REGEX_PER_RULESET = 1000;

export interface RulesetReport {
  id: string;
  title: string;
  rules: number;
  /** Redirects to bundled resources, in the list's redirect ruleset. */
  redirects: number;
  regexRules: number;
  packedHostnames: number;
  /** Rules folded into others that match the same requests. */
  mergedRules: number;
  /** Source rules not enforced on Chromium Standard, by diagnostic code. */
  notEnforced: number;
  diagnostics: Record<string, number>;
}

async function regexVerdicts(): Promise<(source: string, caseSensitive: boolean) => boolean> {
  let verdicts: Record<string, boolean> = {};
  try {
    verdicts = (
      JSON.parse(await readFile(`${LISTS_DIR}/regex-verdicts.json`, 'utf8')) as {
        verdicts: Record<string, boolean>;
      }
    ).verdicts;
  } catch {
    // No cache: every regex is treated as unchecked and left out.
  }
  // Unchecked regexes are left out: Chromium would skip them, and NoAd must not claim them.
  return (source, caseSensitive) => verdicts[`${caseSensitive ? 1 : 0}:${source}`] === true;
}

export async function buildRulesets(outDir: string): Promise<RulesetReport[]> {
  await mkdir(`${outDir}/rulesets`, { recursive: true });
  const env = defaultPreprocessorEnv('chromium', 'dnr');
  const verdict = await regexVerdicts();
  const sources = [
    ...CATALOG.map((e) => ({ id: e.id, title: e.title, file: `${LISTS_DIR}/${e.id}.txt`, text: '' })),
    ...GENERATED_LISTS.map((g) => ({ id: g.id, title: g.title, file: null, text: g.text })),
  ];
  const reports: RulesetReport[] = [];
  const blockingIds: Record<string, [number, number][]> = {};
  for (const src of sources) {
    const text = src.file === null ? src.text : await readFile(src.file, 'utf8');
    const { network } = parseList(text, { listId: src.id, layer: 'subscription', env, maxDiagnostics: 0 });
    const out = compileDnr(network, {
      maxRules: MAX_RULES_PER_RULESET,
      maxRegexRules: MAX_REGEX_PER_RULESET,
      regexVerdict: verdict,
      redirectResources: redirectPaths(trustsScriptlets(src.id)),
      trustsUrlSkip,
    });
    await writeFile(`${outDir}/rulesets/${src.id}.json`, JSON.stringify(out.rules));
    blockingIds[src.id] = blockingIdRanges(out.rules);
    // Redirects apart, enabled only with all-sites access (see redirectRulesetId).
    if (!hasRedirectRuleset(src.id)) {
      if (out.redirects.length > 0)
        throw new Error(`${src.id}: redirect rules, but the list has no redirect ruleset.`);
    } else {
      const rid = redirectRulesetId(src.id);
      await writeFile(`${outDir}/rulesets/${rid}.json`, JSON.stringify(out.redirects));
      blockingIds[rid] = blockingIdRanges(out.redirects);
    }
    const diagnostics: Record<string, number> = {};
    for (const d of out.diagnostics) diagnostics[d.code] = (diagnostics[d.code] ?? 0) + 1;
    reports.push({
      id: src.id,
      title: src.title,
      rules: out.stats.emitted,
      redirects: out.redirects.length,
      regexRules: out.stats.regexRules,
      packedHostnames: out.stats.packedHostnames,
      mergedRules: out.stats.mergedRules,
      notEnforced: out.stats.notEnforced,
      diagnostics,
    });
  }
  // Read by the background to count DNR matches as blocks (statistics).
  await writeFile(`${outDir}/rulesets/blocking-ids.json`, JSON.stringify(blockingIds));
  await writeFile(`${outDir}/rulesets/report.json`, `${JSON.stringify(reports, null, 2)}\n`);
  return reports;
}
