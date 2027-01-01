/**
 * Writes artifacts/SHA256SUMS and artifacts/release.json for the packages in
 * artifacts/ (run after packaging). `sha256sum -c SHA256SUMS` checks a
 * download. Also writes artifacts/RELEASE_NOTES.md for the GitHub release:
 * docs/releases/<version>.md when there is one, else the version's section in
 * CHANGELOG.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './release-lib.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = `${root}artifacts`;
const { version } = JSON.parse(readFileSync(`${root}apps/extension/package.json`, 'utf8')) as {
  version: string;
};

const files: string[] = [];
const walk = (d: string, prefix: string) => {
  for (const name of readdirSync(d).sort()) {
    const path = join(d, name);
    const rel = prefix + name;
    if (statSync(path).isDirectory()) walk(path, `${rel}/`);
    else if (!['SHA256SUMS', 'release.json', 'RELEASE_NOTES.md'].includes(rel) && rel.includes(version))
      files.push(rel);
    else if (rel.startsWith('noad-full/')) files.push(rel);
  }
};
walk(dir, '');
if (files.length === 0)
  throw new Error(`No packages for ${version} in artifacts/: run the packaging scripts first.`);

const entries = files.map((rel) => {
  const data = readFileSync(join(dir, rel));
  return { file: rel, bytes: data.length, sha256: sha256(data) };
});
writeFileSync(join(dir, 'SHA256SUMS'), entries.map((e) => `${e.sha256}  ${e.file}\n`).join(''));

let commit: string | null = null;
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch {
  // not a git checkout
}
writeFileSync(
  join(dir, 'release.json'),
  `${JSON.stringify({ name: 'NoAd', version, commit, node: process.version, files: entries }, null, 2)}\n`,
);

const notesPath = `${root}docs/releases/${version}.md`;
const changelogPath = `${root}CHANGELOG.md`;
if (existsSync(notesPath)) {
  // A release page has no folder: the pictures come from the version's tag.
  const assets = `https://raw.githubusercontent.com/0xViKi/noad/v${version}/docs/assets/`;
  const notes = readFileSync(notesPath, 'utf8').replaceAll('src="../assets/', `src="${assets}`);
  writeFileSync(join(dir, 'RELEASE_NOTES.md'), notes);
} else if (existsSync(changelogPath)) {
  const text = readFileSync(changelogPath, 'utf8');
  const start = text.indexOf(`## [${version}]`);
  if (start >= 0) {
    const end = text.indexOf('\n## [', start + 1);
    writeFileSync(join(dir, 'RELEASE_NOTES.md'), `${text.slice(start, end < 0 ? undefined : end).trim()}\n`);
  }
}
for (const e of entries)
  console.log(`  ${e.sha256.slice(0, 16)}…  ${String(e.bytes).padStart(9)}  ${e.file}`);
