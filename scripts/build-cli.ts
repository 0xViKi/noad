/** Bundles the `noad` CLI into one Node file: dist/cli/noad.mjs. */
import { chmod } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { licenseText, shippedPackages } from './shipped-packages.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = `${root}dist/cli`;

// MIT and similar licences ask for their text in every copy: put them in the file.
const notices = [...shippedPackages('cli')]
  .map(([name, license]) => `${name} (${license})\n\n${licenseText(name).trim()}`)
  .join('\n\n----\n\n')
  .replaceAll('*/', '* /');
const banner = `#!/usr/bin/env node
/*
 * noad: NoAd filter tools. Copyright (C) 2026 the NoAd contributors.
 * GPL-3.0-or-later: https://www.gnu.org/licenses/gpl-3.0.html (LICENSE in the source).
 * Source: https://github.com/0xViKi/noad
 *
 * This file bundles the third-party packages below, under their own licences.
 *
${notices.replace(/^/gm, ' * ').replace(/ +$/gm, '')}
 */`;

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
      output: { entryFileNames: 'noad.mjs', banner, codeSplitting: false },
    },
  },
  // Bundle the workspace packages and their dependencies: the file runs on its own.
  ssr: { noExternal: true, target: 'node' },
});
await chmod(`${outDir}/noad.mjs`, 0o755);
console.log('CLI: dist/cli/noad.mjs');
