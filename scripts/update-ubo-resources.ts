/**
 * Vendors uBlock Origin's scriptlets and redirect resources (GPL-3.0, ADR-0011)
 * into vendor/ublock/ at a pinned release, unmodified, with a lock file of
 * SHA-256 hashes. Run on purpose only, after reviewing the release:
 *
 *   node scripts/update-ubo-resources.ts [tag]
 *
 * The build never downloads anything: it reads vendor/ublock/ and checks
 * every file against the lock (scripts/build-scriptlets.ts).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TAG = process.argv[2] ?? '1.77.4';
const REPO = 'https://github.com/gorhill/uBlock';
const OUT = fileURLToPath(new URL('../vendor/ublock/', import.meta.url));

/** Code the scriptlets import, besides src/js/resources/. */
const EXTRA_JS = ['arglist-parser.js', 'jsonpath.js', 'urlskip.js', 'redirect-resources.js'];
/** Web-accessible files that are uBO user interface, not resources: not vendored. */
const UI_PAGES = new Set(['click2load.html', 'dom-inspector.html', 'epicker-ui.html', 'README.txt']);

const tmp = await mkdtemp(join(tmpdir(), 'noad-ubo-'));
const git = (...args: string[]) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' }).trim();
try {
  execFileSync(
    'git',
    ['clone', '--quiet', '--depth', '1', '--branch', TAG, '--filter=blob:none', '--sparse', REPO, tmp],
    { stdio: 'inherit' },
  );
  git(
    'sparse-checkout',
    'set',
    '--no-cone',
    '/src/js/resources/',
    '/src/web_accessible_resources/',
    ...EXTRA_JS.map((f) => `/src/js/${f}`),
    '/LICENSE.txt',
  );
  const commit = git('rev-parse', 'HEAD');

  await rm(OUT, { recursive: true, force: true });
  const files: string[] = ['LICENSE.txt'];
  for (const f of (await readdir(`${tmp}/src/js/resources`)).filter((f) => f.endsWith('.js'))) {
    files.push(`src/js/resources/${f}`);
  }
  for (const f of EXTRA_JS) files.push(`src/js/${f}`);
  for (const f of await readdir(`${tmp}/src/web_accessible_resources`)) {
    if (!UI_PAGES.has(f)) files.push(`src/web_accessible_resources/${f}`);
  }
  files.sort();

  const hashes: Record<string, string> = {};
  for (const f of files) {
    await mkdir(dirname(`${OUT}${f}`), { recursive: true });
    await copyFile(`${tmp}/${f}`, `${OUT}${f}`);
    hashes[f] = createHash('sha256')
      .update(await readFile(`${OUT}${f}`))
      .digest('hex');
  }
  const lock = {
    project: 'uBlock Origin',
    repository: REPO,
    tag: TAG,
    commit,
    license: 'GPL-3.0',
    files: hashes,
  };
  await writeFile(`${OUT}ublock.lock.json`, `${JSON.stringify(lock, null, 2)}\n`);
  await writeFile(
    `${OUT}README.md`,
    `# Vendored from uBlock Origin

Unmodified files from [uBlock Origin](${REPO}) ${TAG} (commit \`${commit}\`),
Copyright (C) Raymond Hill and contributors, GPL-3.0 (see \`LICENSE.txt\`).

- \`src/js/resources/\`: scriptlets (\`##+js(...)\`), with the helpers they import.
- \`src/web_accessible_resources/\`: redirect resources (\`$redirect=\`), listed in
  \`src/js/redirect-resources.js\`.

Refreshed only on purpose with \`node scripts/update-ubo-resources.ts <tag>\`.
The build checks every file against \`ublock.lock.json\` and turns them into
injectable files (\`scripts/build-scriptlets.ts\`); nothing here is edited.
`,
  );
  console.log(`vendored uBlock Origin ${TAG} (${commit.slice(0, 12)}): ${files.length} files`);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
