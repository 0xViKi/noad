/**
 * Zips dist/<target> into artifacts/noad-<target>-<version>.zip using web-ext
 * (deterministic file ordering). Firefox zips are unsigned (ADR-0004).
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(await readFile(`${root}apps/extension/package.json`, 'utf8')) as {
  version: string;
};
const webExt = `${root}node_modules/.bin/web-ext`;

for (const target of ['chromium', 'firefox'] as const) {
  execFileSync(
    webExt,
    [
      'build',
      '--source-dir',
      `${root}dist/${target}`,
      '--artifacts-dir',
      `${root}artifacts`,
      '--filename',
      `noad-${target}-${version}.zip`,
      '--overwrite-dest',
    ],
    { stdio: 'inherit' },
  );
}
