/** Entry point of the `noad` command (bundled to dist/cli/noad.mjs). */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import type { Io } from './io.ts';

const here = dirname(fileURLToPath(import.meta.url));
/** The repository root, from the source (apps/cli/src) or the bundle (dist/cli). */
const root = [resolve(here, '../../..'), resolve(here, '../..')].find((r) =>
  existsSync(`${r}/apps/extension/lists`),
);

const io: Io = {
  readText: (p) => readFile(p, 'utf8'),
  writeText: async (p, t) => {
    await mkdir(dirname(resolve(p)), { recursive: true });
    await writeFile(p, t);
  },
  exists: (p) =>
    stat(p).then(
      () => true,
      () => false,
    ),
  listDir: (p) => readdir(p),
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t),
  listsDir: process.env['NOAD_LISTS_DIR'] ?? (root ? `${root}/apps/extension/lists` : null),
  distDir: root ? `${root}/dist` : null,
  nodeVersion: process.version,
  now: () => Date.now(),
};

process.exitCode = await run(process.argv.slice(2), io);
