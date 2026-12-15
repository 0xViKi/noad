/**
 * Builds the extension for one or more targets.
 *
 *   node scripts/build-extension.ts [chromium|firefox|all] [--dev]
 *
 * Output: dist/<target>/ (load unpacked / temporary add-on from here).
 * Pages (popup, onboarding) are ES-module bundles; the background is a single
 * self-contained IIFE file so it runs as a Chromium service worker and a
 * Firefox event page without module-loading differences.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, type InlineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { buildManifest, type Target } from '../apps/extension/manifest.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const extDir = `${root}apps/extension`;

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const which = args.find((a) => !a.startsWith('--')) ?? 'all';
const targets: Target[] = which === 'all' ? ['chromium', 'firefox'] : [which as Target];
for (const t of targets) {
  if (t !== 'chromium' && t !== 'firefox') throw new Error(`Unknown target "${String(t)}".`);
}

const { version } = JSON.parse(await readFile(`${extDir}/package.json`, 'utf8')) as { version: string };

for (const target of targets) {
  const outDir = `${root}dist/${target}`;
  const shared: InlineConfig = {
    configFile: false,
    logLevel: 'warn',
    define: { __NOAD_TARGET__: JSON.stringify(target) },
    mode: dev ? 'development' : 'production',
  };
  const esTarget = target === 'chromium' ? 'chrome128' : 'firefox128';

  // 1. Extension pages.
  await build({
    ...shared,
    root: `${extDir}/src/pages`,
    base: './',
    publicDir: `${extDir}/public`,
    plugins: [react(), tailwind()],
    build: {
      outDir,
      emptyOutDir: true,
      target: esTarget,
      minify: !dev,
      sourcemap: dev,
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: {
          popup: `${extDir}/src/pages/popup.html`,
          onboarding: `${extDir}/src/pages/onboarding.html`,
        },
      },
    },
  });

  // 2. Background (single file, no imports at runtime).
  await build({
    ...shared,
    root: extDir,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      target: esTarget,
      minify: !dev,
      sourcemap: dev ? 'inline' : false,
      lib: {
        entry: `${extDir}/src/background/index.ts`,
        formats: ['iife'],
        name: 'noadBackground',
        fileName: () => 'background.js',
      },
    },
  });

  // 3. Manifest.
  await writeFile(`${outDir}/manifest.json`, `${JSON.stringify(buildManifest(target, version), null, 2)}\n`);
  console.log(`built ${target} ${version}${dev ? ' (dev)' : ''} -> dist/${target}`);
}
