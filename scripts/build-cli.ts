/** Bundles the `noad` CLI into one Node file: dist/cli/noad.mjs. */
import { chmod } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = `${root}dist/cli`;

await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    target: 'node22',
    ssr: `${root}apps/cli/src/main.ts`,
    minify: false,
    rollupOptions: {
      output: { entryFileNames: 'noad.mjs', banner: '#!/usr/bin/env node', codeSplitting: false },
    },
  },
  // Bundle the workspace packages and their dependencies: the file runs on its own.
  ssr: { noExternal: true, target: 'node' },
});
await chmod(`${outDir}/noad.mjs`, 0o755);
console.log('CLI: dist/cli/noad.mjs');
