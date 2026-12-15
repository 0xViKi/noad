/**
 * Asks real Chromium which list regexes declarativeNetRequest accepts, and
 * caches the answers in apps/extension/lists/regex-verdicts.json.
 *
 *   node scripts/check-regexes.ts
 *
 * RE2 syntax and Chromium's 2 KB compiled-memory limit can only be checked by
 * the browser. The build reads this cache; a regex missing from it is left
 * out of the static rulesets (and reported) rather than risked. Run after
 * scripts/update-lists.ts. Uses the Chromium that Playwright provides, or
 * NOAD_BROWSER_PATH.
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { CATALOG } from '../packages/catalog/src/index.ts';
import { regexesToCheck } from '../packages/rule-compiler/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../packages/rule-parser/src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const listsDir = `${root}apps/extension/lists`;
export const verdictKey = (source: string, caseSensitive: boolean): string =>
  `${caseSensitive ? 1 : 0}:${source}`;

const env = defaultPreprocessorEnv('chromium', 'dnr');
const pending = new Map<string, { source: string; caseSensitive: boolean }>();
for (const entry of CATALOG) {
  const text = await readFile(`${listsDir}/${entry.id}.txt`, 'utf8');
  const { network } = parseList(text, { listId: entry.id, layer: 'subscription', env });
  for (const r of regexesToCheck(network)) pending.set(verdictKey(r.source, r.caseSensitive), r);
}

const ext = await mkdtemp(join(tmpdir(), 'noad-regex-'));
await writeFile(
  join(ext, 'manifest.json'),
  JSON.stringify({
    manifest_version: 3,
    name: 'noad regex check',
    version: '1',
    permissions: ['declarativeNetRequest'],
    background: { service_worker: 'sw.js' },
  }),
);
await writeFile(join(ext, 'sw.js'), '');
const browserPath = process.env.NOAD_BROWSER_PATH;
const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), 'noad-profile-')), {
  ...(browserPath ? { executablePath: browserPath } : { channel: 'chromium' }),
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const version = await sw.evaluate(() => navigator.userAgent);
  const results = await sw.evaluate(
    async (items: { source: string; caseSensitive: boolean }[]) => {
      const out: [string, boolean, string | undefined][] = [];
      for (const { source, caseSensitive } of items) {
        const r = await chrome.declarativeNetRequest.isRegexSupported({
          regex: source,
          isCaseSensitive: caseSensitive,
        });
        out.push([`${caseSensitive ? 1 : 0}:${source}`, r.isSupported, r.reason]);
      }
      return out;
    },
    [...pending.values()],
  );
  const verdicts: Record<string, boolean> = {};
  for (const [key, ok] of results.sort((a, b) => (a[0] < b[0] ? -1 : 1))) verdicts[key] = ok;
  await writeFile(
    `${listsDir}/regex-verdicts.json`,
    `${JSON.stringify({ checkedWith: version, verdicts }, null, 2)}\n`,
  );
  const rejected = results.filter((r) => !r[1]);
  console.log(`${results.length} regexes checked, ${rejected.length} rejected (${version})`);
  for (const [key, , reason] of rejected.slice(0, 10)) console.log(`  ${reason ?? ''}: ${key.slice(2, 90)}`);
} finally {
  await ctx.close();
}
