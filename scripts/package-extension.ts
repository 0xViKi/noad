/**
 * Packages the Chromium and Firefox builds and the CLI into artifacts/:
 *
 *   artifacts/noad-chromium-<version>.zip   (load unpacked, or the Chrome Web Store format)
 *   artifacts/noad-firefox-<version>.zip    (unsigned; AMO signing is a separate CI step)
 *   artifacts/noad-cli-<version>.mjs        (Node 22+)
 *
 * Each build is checked first (`verifyPackageDir`): the manifest must match
 * manifest.ts and name only files that exist. ZIPs are deterministic
 * (scripts/zip.ts), so the same source gives the same bytes.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isExtensionVersion, verifyPackageDir } from './release-lib.ts';
import { zipDirectory } from './zip.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(await readFile(`${root}apps/extension/package.json`, 'utf8')) as {
  version: string;
};
if (!isExtensionVersion(version))
  throw new Error(`apps/extension version "${version}" is not a valid extension version.`);

await mkdir(`${root}artifacts`, { recursive: true });
const problems = (['chromium', 'firefox'] as const).flatMap((t) =>
  verifyPackageDir(`${root}dist/${t}`, t, version),
);
if (problems.length > 0) throw new Error(`Packages not built:\n  ${problems.join('\n  ')}`);

for (const target of ['chromium', 'firefox'] as const) {
  const out = `${root}artifacts/noad-${target}-${version}.zip`;
  await writeFile(out, zipDirectory(`${root}dist/${target}`));
  console.log(`  ${out.slice(root.length)}`);
}
await copyFile(`${root}dist/cli/noad.mjs`, `${root}artifacts/noad-cli-${version}.mjs`);
console.log(`  artifacts/noad-cli-${version}.mjs`);
