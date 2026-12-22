/**
 * Packages Chromium Full (ADR-0012) for policy installation.
 *
 *   node scripts/package-full.ts [--base-url=<url ending in />]
 *
 * Writes artifacts/noad-full/: noad-full.crx, updates.xml, policy.json, and
 * the install scripts. The signing key (which fixes the extension id) is read
 * from $NOAD_FULL_KEY or keys/noad-full.pem, and created on first run. Back
 * it up: a new key means a new extension id and a fresh install.
 */
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extensionId, newPrivateKeyPem, packCrx3, updateManifestXml } from './crx.ts';
import { verifyPackageDir } from './release-lib.ts';
import { zipDirectory } from './zip.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = `${root}artifacts/noad-full`;
const { version } = JSON.parse(await readFile(`${root}apps/extension/package.json`, 'utf8')) as {
  version: string;
};
if (!existsSync(`${root}dist/chromium-full/manifest.json`)) {
  throw new Error('dist/chromium-full is missing: run `pnpm build:chromium-full` first.');
}

const problems = verifyPackageDir(`${root}dist/chromium-full`, 'chromium-full', version);
if (problems.length > 0) throw new Error(`Package not built:\n  ${problems.join('\n  ')}`);

const keyPath = process.env.NOAD_FULL_KEY ?? `${root}keys/noad-full.pem`;
if (!existsSync(keyPath) && process.env.CI) {
  // A new key means a new extension id: never make one silently on a build machine.
  throw new Error('No signing key: set NOAD_FULL_KEY to the path of the existing key.');
}
if (!existsSync(keyPath)) {
  await mkdir(`${root}keys`, { recursive: true });
  await writeFile(keyPath, newPrivateKeyPem(), { mode: 0o600 });
  console.log(`Created signing key ${keyPath}. Back it up: it fixes the extension id.`);
}
const key = await readFile(keyPath, 'utf8');
const id = extensionId(key);

const baseArg = process.argv.find((a) => a.startsWith('--base-url='))?.slice('--base-url='.length);
const baseUrl = baseArg ?? pathToFileURL(`${outDir}/`).href;
if (!baseUrl.endsWith('/')) throw new Error('--base-url must end with "/".');

await mkdir(outDir, { recursive: true });
const zipName = `noad-chromium-full-${version}.zip`;
await writeFile(`${outDir}/${zipName}`, zipDirectory(`${root}dist/chromium-full`));
const crx = packCrx3(await readFile(`${outDir}/${zipName}`), key);
await writeFile(`${outDir}/noad-full.crx`, crx);
const updateUrl = `${baseUrl}updates.xml`;
await writeFile(`${outDir}/updates.xml`, updateManifestXml(id, `${baseUrl}noad-full.crx`, version));
await writeFile(
  `${outDir}/policy.json`,
  `${JSON.stringify({ ExtensionInstallForcelist: [`${id};${updateUrl}`] }, null, 2)}\n`,
);
await writeFile(`${outDir}/extension-id.txt`, `${id}\n`);
await writeFile(`${outDir}/version.txt`, `${version}\n`);
for (const f of ['install-linux.sh', 'install-macos.sh', 'install-windows.ps1']) {
  await copyFile(`${root}scripts/full-install/${f}`, `${outDir}/${f}`);
  if (f.endsWith('.sh')) await chmod(`${outDir}/${f}`, 0o755);
}
console.log(`NoAd Full ${version}\n  id ${id}\n  update URL ${updateUrl}\n  -> ${outDir}`);
