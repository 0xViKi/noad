/**
 * Licence verification (RISK_REGISTER R4): every bundled list's header must
 * state the licence the catalogue records, and every third-party component
 * shipped in the extension must be listed in THIRD_PARTY_NOTICES.md.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOG, checkListLicense } from '../../packages/catalog/src/index.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const notices = readFileSync(`${root}THIRD_PARTY_NOTICES.md`, 'utf8');

describe('bundled list licences', () => {
  for (const entry of CATALOG) {
    it(`${entry.id}: header agrees with the catalogue and the notices list it`, () => {
      const text = readFileSync(`${root}apps/extension/lists/${entry.id}.txt`, 'utf8');
      expect(checkListLicense(entry, text)).toBeNull();
      expect(notices).toContain(entry.title);
      expect(notices).toContain(entry.licenseUrl);
    });
  }
});

describe('shipped dependencies', () => {
  it('lists every runtime dependency of the extension with its licence', () => {
    const pkg = JSON.parse(readFileSync(`${root}apps/extension/package.json`, 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const external = Object.keys(pkg.dependencies).filter((d) => !d.startsWith('@noad/'));
    // Runtime dependencies of the workspace packages bundled into the extension.
    external.push(
      'valibot',
      'scheduler',
      '@mozilla/readability',
      '@codemirror/streamparser',
      '@lezer/common',
      '@lezer/lr',
      'style-mod',
      'w3c-keyname',
      'crelt',
      '@marijn/find-cluster-break',
    );
    for (const name of external) {
      const meta = JSON.parse(
        readFileSync(`${root}node_modules/.pnpm/node_modules/${name}/package.json`, 'utf8'),
      ) as { license: string };
      expect(notices, name).toContain(`\`${name}\``);
      expect(notices, `${name} licence`).toContain(meta.license);
    }
  });
});
