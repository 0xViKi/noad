/**
 * Licence verification (docs/LICENSE_AUDIT.md): every bundled list's header must
 * state the licence the catalogue records, and every third-party component
 * shipped in the extension must be listed in THIRD_PARTY_NOTICES.md.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOG, checkListLicense } from '../../packages/catalog/src/index.ts';
import { licenseText, shippedPackages } from '../../scripts/shipped-packages.ts';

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
  const shipped = shippedPackages('extension');
  const build = readFileSync(`${root}scripts/build-extension.ts`, 'utf8');

  it('finds the known runtime dependencies', () => {
    for (const name of ['react', 'valibot', 'tldts', '@mozilla/readability', '@codemirror/view']) {
      expect(shipped.has(name), name).toBe(true);
    }
  });

  it('lists every shipped package with its licence, and copies its licence text', () => {
    for (const [name, license] of shipped) {
      expect(notices, name).toContain(`\`${name}\``);
      expect(notices, `${name} licence`).toContain(license);
      expect(build, `${name} in SHIPPED_LICENSES`).toContain(`['${name}', '`);
    }
  });

  it('ships only licences compatible with GPL-3.0-or-later', () => {
    for (const [name, license] of shipped) {
      expect(['MIT', 'Apache-2.0', 'OFL-1.1', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC'], name).toContain(
        license,
      );
    }
  });
});

describe('CLI bundle', () => {
  it('ships only compatible licences, and each has a licence file to embed', () => {
    const cli = shippedPackages('cli');
    expect(cli.has('valibot')).toBe(true);
    for (const [name, license] of cli) {
      expect(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC'], name).toContain(license);
      expect(licenseText(name).length, name).toBeGreaterThan(100);
    }
  });
});
