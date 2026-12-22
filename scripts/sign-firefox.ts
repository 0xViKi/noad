/**
 * Signs the Firefox build through addons.mozilla.org as an *unlisted* add-on
 * (ADR-0004: no public listing; the signed file installs on release Firefox).
 *
 *   AMO_JWT_ISSUER=… AMO_JWT_SECRET=… node scripts/sign-firefox.ts
 *
 * Needs an AMO account and its API credentials. Without them it exits with
 * code 0 and a note, so the release workflow still publishes the unsigned
 * package. Writes artifacts/noad-firefox-<version>-signed.xpi.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const issuer = process.env['AMO_JWT_ISSUER'];
const secret = process.env['AMO_JWT_SECRET'];
if (!issuer || !secret) {
  console.log('AMO_JWT_ISSUER / AMO_JWT_SECRET not set: the Firefox package stays unsigned.');
  process.exit(0);
}
const { version } = JSON.parse(readFileSync(`${root}apps/extension/package.json`, 'utf8')) as {
  version: string;
};
const out = mkdtempSync(join(tmpdir(), 'noad-sign-'));
execFileSync(
  `${root}node_modules/.bin/web-ext`,
  ['sign', '--channel', 'unlisted', '--source-dir', `${root}dist/firefox`, '--artifacts-dir', out],
  // Credentials go through the environment, never the command line.
  { stdio: 'inherit', env: { ...process.env, WEB_EXT_API_KEY: issuer, WEB_EXT_API_SECRET: secret } },
);
const xpi = readdirSync(out).find((f) => f.endsWith('.xpi'));
if (!xpi) throw new Error('web-ext sign produced no .xpi');
renameSync(join(out, xpi), `${root}artifacts/noad-firefox-${version}-signed.xpi`);
console.log(`  artifacts/noad-firefox-${version}-signed.xpi`);
