/**
 * Release packaging: deterministic ZIPs that read back exactly, the version
 * rule, and the package check that runs before every package is written.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { buildManifest } from '../../apps/extension/manifest.ts';
import { isExtensionVersion, verifyPackageDir } from '../../scripts/release-lib.ts';
import { crc32, packageFiles, zipDirectory } from '../../scripts/zip.ts';

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'noad-release-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const put = (root: string, rel: string, data: string | Uint8Array) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), data);
};

/** Reads a ZIP through its central directory: name → contents. */
function readZip(zip: Buffer): Map<string, Buffer> {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(p)).toBe(0x02014b50);
    const method = zip.readUInt16LE(p + 10);
    const crc = zip.readUInt32LE(p + 16);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const dataStart = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(dataStart, dataStart + size);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    expect(crc32(data), name).toBe(crc);
    out.set(name, data);
    p += 46 + nameLen;
  }
  return out;
}

describe('deterministic ZIP', () => {
  it('reads back exactly, sorted, without browser-written or hidden files', () => {
    const d = tempDir();
    put(d, 'manifest.json', '{"a":1}');
    put(d, 'b/z.js', 'x'.repeat(10_000));
    put(d, 'a.png', new Uint8Array([137, 80, 78, 71, 0, 1, 2, 3]));
    put(d, '_metadata/generated_indexed_rulesets/_ruleset1', 'chromium cache');
    put(d, '.DS_Store', 'junk');
    expect(packageFiles(d)).toEqual(['a.png', 'b/z.js', 'manifest.json']);
    const files = readZip(zipDirectory(d));
    expect([...files.keys()]).toEqual(['a.png', 'b/z.js', 'manifest.json']);
    expect(files.get('b/z.js')!.toString()).toBe('x'.repeat(10_000));
    expect([...files.get('a.png')!]).toEqual([137, 80, 78, 71, 0, 1, 2, 3]);
  });

  it('gives the same bytes for the same files, whatever their times or order of creation', () => {
    const a = tempDir();
    const b = tempDir();
    put(a, 'x.js', '1');
    put(a, 'y/z.js', '2');
    put(b, 'y/z.js', '2');
    put(b, 'x.js', '1');
    expect(zipDirectory(a).equals(zipDirectory(b))).toBe(true);
  });
});

describe('release checks', () => {
  it('versions follow the browsers’ rule', () => {
    for (const v of ['1.0.0', '0.1.0', '1.2.3.4', '65535.0.0']) expect(isExtensionVersion(v), v).toBe(true);
    for (const v of ['1.0', '1.0.0-beta', '01.0.0', '1.0.0.0.0', '65536.0.0', 'v1.0.0', '']) {
      expect(isExtensionVersion(v), v).toBe(false);
    }
  });

  /** A build directory with the manifest and every file it names. */
  function fakeBuild(target: 'chromium' | 'firefox', version: string): string {
    const d = tempDir();
    const m = buildManifest(target, version) as Record<string, unknown> & {
      icons: Record<string, string>;
      declarative_net_request?: { rule_resources: { path: string }[] };
    };
    put(d, 'manifest.json', JSON.stringify(m));
    for (const f of [
      ...Object.values(m.icons),
      'popup.html',
      'dashboard.html',
      'background.js',
      'content.js',
      'blank-frame.js',
      'blocked.html',
      'skip.html',
      'war/noop.js',
      ...(m.declarative_net_request?.rule_resources ?? []).map((r) => r.path),
    ]) {
      put(d, f, 'x');
    }
    return d;
  }

  it('a complete build passes; missing files, source maps, keys and a wrong version do not', () => {
    for (const target of ['chromium', 'firefox'] as const) {
      const d = fakeBuild(target, '1.0.0');
      expect(verifyPackageDir(d, target, '1.0.0')).toEqual([]);
      expect(verifyPackageDir(d, target, '1.0.1').join()).toContain('manifest version 1.0.0, expected 1.0.1');
      rmSync(join(d, 'popup.html'));
      put(d, 'content.js.map', '{}');
      put(d, 'noad-full.pem', 'key');
      const problems = verifyPackageDir(d, target, '1.0.0').join('\n');
      expect(problems).toContain('missing file: popup.html');
      expect(problems).toContain('source map in package: content.js.map');
      expect(problems).toContain('secret-like file in package: noad-full.pem');
    }
  });

  it('a manifest whose permissions differ from manifest.ts is refused', () => {
    const d = fakeBuild('chromium', '1.0.0');
    const m = buildManifest('chromium', '1.0.0') as { permissions: string[] };
    put(d, 'manifest.json', JSON.stringify({ ...m, permissions: [...m.permissions, 'tabs'] }));
    expect(verifyPackageDir(d, 'chromium', '1.0.0').join()).toContain('"permissions" differs');
  });
});
