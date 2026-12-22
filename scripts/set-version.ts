/**
 * Sets the release version in every place that carries it:
 *
 *   node scripts/set-version.ts 1.2.3
 *
 * - apps/extension/package.json (the manifests read it at build time);
 * - apps/cli/package.json and `CLI_VERSION` in apps/cli/src/cli.ts.
 *
 * Then add the version's section to CHANGELOG.md and tag the commit `v1.2.3`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isExtensionVersion } from './release-lib.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = process.argv[2] ?? '';
if (!isExtensionVersion(version)) {
  console.error(
    'Usage: node scripts/set-version.ts <major.minor.patch>  (numbers 0–65535, no leading zeros)',
  );
  process.exit(2);
}

for (const pkg of ['apps/extension/package.json', 'apps/cli/package.json']) {
  const path = `${root}${pkg}`;
  const text = await readFile(path, 'utf8');
  const next = text.replace(/("version":\s*")[^"]*(")/, `$1${version}$2`);
  if (next === text && !text.includes(`"version": "${version}"`))
    throw new Error(`no version field in ${pkg}`);
  await writeFile(path, next);
}
const cliPath = `${root}apps/cli/src/cli.ts`;
const cli = await readFile(cliPath, 'utf8');
const nextCli = cli.replace(
  /export const CLI_VERSION = '[^']*';/,
  `export const CLI_VERSION = '${version}';`,
);
if (!/export const CLI_VERSION = '/.test(cli))
  throw new Error('CLI_VERSION not found in apps/cli/src/cli.ts');
await writeFile(cliPath, nextCli);

const changelog = await readFile(`${root}CHANGELOG.md`, 'utf8').catch(() => '');
if (!changelog.includes(`## [${version}]`)) {
  console.warn(`CHANGELOG.md has no "## [${version}]" section yet: add one before tagging.`);
}
console.log(`Version set to ${version}. Commit, then tag v${version}.`);
