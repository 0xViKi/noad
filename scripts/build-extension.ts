/**
 * Builds the extension for one or more targets.
 *
 *   node scripts/build-extension.ts [chromium|firefox|all] [--dev]
 *
 * Output: dist/<target>/ (load unpacked / temporary add-on from here).
 * Pages (popup, onboarding, dashboard) are ES-module bundles; the background is a single
 * self-contained IIFE file so it runs as a Chromium service worker and a
 * Firefox event page without module-loading differences.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { existsSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { build, type InlineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { TARGETS, buildManifest, type Target } from '../apps/extension/manifest.ts';
import { CATALOG, isNoAdList, trustsScriptlets } from '../packages/catalog/src/index.ts';
import { WAR_DIR } from '../packages/scriptlets/src/catalog.ts';
import { generate as generateScriptlets } from '../packages/scriptlets/src/generate.ts';
import { compileListCosmetics } from '../packages/cosmetic-engine/src/index.ts';
import { LISTS_DIR, buildRulesets } from './build-rulesets.ts';
import { READER_FONT_SPECS, readerFontScript } from './reader-fonts.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const extDir = `${root}apps/extension`;

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const which = args.find((a) => !a.startsWith('--')) ?? 'all';
const targets: Target[] = which === 'all' ? [...TARGETS] : [which as Target];
for (const t of targets) {
  if (!TARGETS.includes(t)) throw new Error(`Unknown target "${String(t)}".`);
}

const { version } = JSON.parse(await readFile(`${extDir}/package.json`, 'utf8')) as { version: string };

/**
 * Changes whenever code that decides how lists compile changes, so compiled
 * segments cached by an older build are rebuilt instead of reused.
 */
/** The directory of package `name` as seen from `fromDir` (node_modules lookup, symlinks followed). */
function packageDir(name: string, fromDir: string): string {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = `${dir}/node_modules/${name}`;
    if (existsSync(`${candidate}/package.json`)) return realpathSync(candidate);
    if (dirname(dir) === dir) throw new Error(`Cannot find ${name} from ${fromDir}`);
  }
}

/** Shipped third-party components and their licence files (see THIRD_PARTY_NOTICES.md). */
const SHIPPED_LICENSES: [name: string, file: string, via?: string][] = [
  ['react', 'LICENSE'],
  ['react-dom', 'LICENSE'],
  ['scheduler', 'LICENSE', 'react-dom'],
  ['valibot', 'LICENSE.md', '@noad/shared-types'],
  ['@fontsource-variable/inter', 'LICENSE'],
  ['@fontsource-variable/jetbrains-mono', 'LICENSE'],
  ['@fontsource-variable/space-grotesk', 'LICENSE'],
  ['@fontsource-variable/literata', 'LICENSE'],
  ['@fontsource-variable/atkinson-hyperlegible-next', 'LICENSE'],
  ['@fontsource/rajdhani', 'LICENSE'],
  ['@fontsource-variable/exo-2', 'LICENSE'],
  ['tailwindcss', 'LICENSE'],
  ['@mozilla/readability', 'LICENSE.md', '@noad/reader-mode'],
  // CodeMirror 6 (Dashboard → Rules editor) and its dependencies.
  ['@codemirror/state', 'LICENSE'],
  ['@codemirror/view', 'LICENSE'],
  ['@codemirror/commands', 'LICENSE'],
  ['@codemirror/language', 'LICENSE'],
  ['@codemirror/autocomplete', 'LICENSE'],
  ['@codemirror/lint', 'LICENSE'],
  ['@codemirror/search', 'LICENSE'],
  ['@lezer/highlight', 'LICENSE'],
  ['@codemirror/streamparser', 'LICENSE', '@codemirror/language'],
  ['@lezer/common', 'LICENSE', '@codemirror/language'],
  ['@lezer/lr', 'LICENSE', '@codemirror/language'],
  ['style-mod', 'LICENSE', '@codemirror/view'],
  ['w3c-keyname', 'LICENSE', '@codemirror/view'],
  ['crelt', 'LICENSE', '@codemirror/view'],
  ['@marijn/find-cluster-break', 'LICENSE', '@codemirror/state'],
  // Public-suffix data for registrable domains (filter engine, security heuristics).
  ['tldts', 'LICENSE', '@noad/filter-engine'],
  ['tldts-core', 'LICENSE', '@noad/filter-engine>tldts'],
];

async function engineBuildId(): Promise<string> {
  const h = createHash('sha256');
  for (const dir of [
    'packages/rule-parser/src',
    'packages/filter-engine/src',
    'packages/shared-types/src',
    'packages/cosmetic-engine/src',
    'packages/rule-compiler/src',
    'packages/scriptlets/src',
  ]) {
    const files = (await readdir(`${root}${dir}`))
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .sort();
    for (const f of files) h.update(f).update(await readFile(`${root}${dir}/${f}`));
  }
  return `${version}+${h.digest('hex').slice(0, 12)}`;
}
const buildId = await engineBuildId();
// Property the scriptlet files register under in a page. Derived from the
// build id, so the same source gives the same bytes (reproducible packages).
// A random key would not add protection: every install of a release shares
// the key, and it is readable in the package.
const scriptletKey = `__noad_${createHash('sha256').update(`scriptlet-key\0${buildId}`).digest('base64url').slice(0, 12)}`;
// uBlock Origin's scriptlets and redirect resources (vendor/ublock, hash-checked).
const scriptlets = await generateScriptlets(scriptletKey);

for (const target of targets) {
  const outDir = `${root}dist/${target}`;
  const shared: InlineConfig = {
    configFile: false,
    logLevel: 'warn',
    define: {
      __NOAD_TARGET__: JSON.stringify(target),
      __NOAD_ENGINE_BUILD__: JSON.stringify(buildId),
      __NOAD_SCRIPTLET_KEY__: JSON.stringify(scriptletKey),
    },
    mode: dev ? 'development' : 'production',
  };
  const esTarget = target === 'firefox' ? 'firefox128' : 'chrome128';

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
          dashboard: `${extDir}/src/pages/dashboard.html`,
          blocked: `${extDir}/src/pages/blocked.html`,
          skip: `${extDir}/src/pages/skip.html`,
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

  // 2b. Content script (single file, isolated world).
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
        entry: `${extDir}/src/content/index.ts`,
        formats: ['iife'],
        name: 'noadContent',
        fileName: () => 'content.js',
      },
    },
  });

  // 2b'. Last click in blank and srcdoc frames (pop-up guard).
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
        entry: `${extDir}/src/content/blank-frame.ts`,
        formats: ['iife'],
        name: 'noadBlankFrame',
        fileName: () => 'blank-frame.js',
      },
    },
  });

  // 2c. Element picker page script (injected on demand, isolated world).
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
        entry: `${extDir}/src/picker/index.ts`,
        formats: ['iife'],
        name: 'noadPicker',
        fileName: () => 'picker.js',
      },
    },
  });

  // 2c''. Zapper page script (injected on demand, isolated world).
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
        entry: `${extDir}/src/zapper/index.ts`,
        formats: ['iife'],
        name: 'noadZapper',
        fileName: () => 'zapper.js',
      },
    },
  });

  // 2c'. Reader view page script (injected on demand, isolated world).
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
        entry: `${extDir}/src/reader/index.ts`,
        formats: ['iife'],
        name: 'noadReader',
        fileName: () => 'reader.js',
      },
    },
  });

  // 2c''. Reader view fonts: one data script per family, injected when needed.
  await mkdir(`${outDir}/reader-fonts`, { recursive: true });
  for (const spec of READER_FONT_SPECS) {
    const { js } = readerFontScript(spec, packageDir(spec.pkg, extDir));
    await writeFile(`${outDir}/reader-fonts/${spec.name}.js`, js);
  }

  // 2d. Page guards (registered in the page's own world when turned on, P6.2).
  for (const name of ['notifications', 'fingerprint', 'fingerprint-plus', 'scam', 'clipboard', 'copylinks']) {
    await build({
      ...shared,
      root: extDir,
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: false,
        target: esTarget,
        minify: !dev,
        sourcemap: false,
        lib: {
          entry: `${extDir}/src/guards/${name}.ts`,
          formats: ['iife'],
          name: `noadGuard_${name.replace(/-/g, '_')}`,
          fileName: () => `guards/${name}.js`,
        },
      },
    });
  }

  // 3. Filtering data: static DNR rulesets (both Chromium builds) and list
  // snapshots for the in-memory engine (webRequest targets).
  if (target !== 'firefox') {
    const reports = await buildRulesets(outDir);
    const total = reports.reduce((n, r) => n + r.rules, 0);
    console.log(`  ${reports.length} rulesets, ${total} DNR rules`);
  }
  // List text: every list for the engine builds; NoAd's own lists (under 1 KB each) also for
  // Chromium Standard, so Dashboard → Filter lists can show their domains.
  await mkdir(`${outDir}/lists`, { recursive: true });
  for (const e of CATALOG)
    if (target !== 'chromium' || isNoAdList(e.id))
      await copyFile(`${LISTS_DIR}/${e.id}.txt`, `${outDir}/lists/${e.id}.txt`);
  await copyFile(`${LISTS_DIR}/lists.lock.json`, `${outDir}/lists.lock.json`);
  // Cosmetic bundles for the bundled list versions (every target: Chromium
  // Standard ships no list text, and the others skip parsing at startup).
  await mkdir(`${outDir}/cosmetics`, { recursive: true });
  for (const e of CATALOG) {
    const bundle = compileListCosmetics(e.id, await readFile(`${LISTS_DIR}/${e.id}.txt`, 'utf8'), target, {
      trustedScriptlets: trustsScriptlets(e.id),
    });
    await writeFile(`${outDir}/cosmetics/${e.id}.json`, JSON.stringify(bundle));
  }

  // Scriptlets (one file each) and redirect resources.
  await mkdir(`${outDir}/scriptlets`, { recursive: true });
  for (const [path, code] of scriptlets.files) await writeFile(`${outDir}/${path}`, code);
  await mkdir(`${outDir}/${WAR_DIR}`, { recursive: true });
  for (const r of scriptlets.redirects) {
    await copyFile(
      new URL(`src/web_accessible_resources/${r.name}`, new URL('../vendor/ublock/', import.meta.url)),
      `${outDir}/${WAR_DIR}/${r.name}`,
    );
  }

  // Licences: NoAd's, the notices, and each shipped component's full text.
  await copyFile(`${root}LICENSE`, `${outDir}/LICENSE`);
  await copyFile(`${root}THIRD_PARTY_NOTICES.md`, `${outDir}/THIRD_PARTY_NOTICES.md`);
  await mkdir(`${outDir}/licenses`, { recursive: true });
  for (const [name, file, via] of SHIPPED_LICENSES) {
    // Found the way Node resolves it: from the package that imports it, up the tree.
    // `via` names the importing packages, outermost first, separated by ">".
    let base = `${root}apps/extension`;
    for (const step of via?.split('>') ?? []) base = packageDir(step, base);
    const from = `${packageDir(name, base)}/${file}`;
    await copyFile(from, `${outDir}/licenses/${name.replace('/', '__')}.txt`);
  }
  await copyFile(`${root}vendor/ublock/LICENSE.txt`, `${outDir}/licenses/ublock-origin.txt`);
  // Full texts of the list licences that ask for them (MIT, CC0).
  for (const name of await readdir(`${LISTS_DIR}/licenses`)) {
    await copyFile(`${LISTS_DIR}/licenses/${name}`, `${outDir}/licenses/list-${name}`);
  }

  // 4. Manifest.
  await writeFile(`${outDir}/manifest.json`, `${JSON.stringify(buildManifest(target, version), null, 2)}\n`);
  console.log(`built ${target} ${version}${dev ? ' (dev)' : ''} -> dist/${target}`);
}
