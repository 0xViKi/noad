/* eslint-disable no-script-url -- hostile addresses are the test data */
/**
 * Security: the extension's attack surface (brief §26.5).
 *
 * - Manifests: least privilege, every permission justified in
 *   docs/PERMISSIONS.md, a strict extension-page CSP, no external messaging.
 * - Unsafe URLs: list addresses, host names, and links copied into Reader view.
 * - DOM injection: no HTML-string sinks or code evaluation in our source.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildManifest, TARGETS } from '../../apps/extension/manifest.ts';
import { safeUrl } from '../../packages/reader-mode/src/sanitize.ts';
import { HostnameSchema, ListUrlSchema } from '../../packages/shared-types/src/config.ts';

/** Standard Schema check, so this suite needs no direct valibot dependency. */
const v = {
  is: (schema: { '~standard': { validate: (x: unknown) => unknown } }, value: unknown) =>
    !(schema['~standard'].validate(value) as { issues?: unknown }).issues,
};

const ROOT = new URL('../../', import.meta.url).pathname;
const permissionsDoc = readFileSync(join(ROOT, 'docs/PERMISSIONS.md'), 'utf8');

type Manifest = {
  permissions: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  content_security_policy: { extension_pages: string };
  externally_connectable?: unknown;
  web_accessible_resources: { resources: string[] }[];
  background: Record<string, unknown>;
};

describe('manifests', () => {
  for (const target of TARGETS) {
    const m = buildManifest(target, '1.0.0') as unknown as Manifest;
    it(`${target}: every permission is justified in docs/PERMISSIONS.md`, () => {
      for (const p of [...m.permissions, ...(m.optional_permissions ?? [])]) {
        expect(permissionsDoc, p).toContain(`\`${p}\``);
      }
    });

    it(`${target}: strict CSP, no external messaging, few web-accessible files`, () => {
      expect(m.content_security_policy.extension_pages).toBe("script-src 'self'; object-src 'self'");
      expect(m.externally_connectable).toBeUndefined();
      expect(m.web_accessible_resources.flatMap((w) => w.resources).sort()).toEqual([
        'blocked.html',
        'picker.html',
        'skip.html',
        'war/*',
      ]);
      // Nothing broad or dangerous that the product does not use.
      for (const p of [
        'tabs',
        'history',
        'cookies',
        'debugger',
        'nativeMessaging',
        'proxy',
        'bookmarks',
        'identity',
        'contentSettings',
      ]) {
        expect([...m.permissions, ...(m.optional_permissions ?? [])], p).not.toContain(p);
      }
      // The extension audit (S3) asks for it when you open it; never at install.
      expect(m.permissions).not.toContain('management');
      expect(m.optional_permissions).toContain('management');
    });

    it(`${target}: all-sites access is optional except for the policy-installed build`, () => {
      if (target === 'chromium-full') {
        expect(m.host_permissions).toEqual(['<all_urls>']);
      } else {
        expect(m.optional_host_permissions).toEqual(['<all_urls>']);
        for (const h of m.host_permissions ?? []) expect(h).toMatch(/^https:\/\/[a-z0-9.-]+\/\*$/);
      }
    });
  }
});

describe('unsafe URLs', () => {
  it('list subscriptions: https only (http only on loopback), no credentials, no other schemes', () => {
    const bad = [
      'javascript:alert(1)',
      'data:text/plain,||a^',
      'file:///etc/hosts',
      'ftp://lists.example/a.txt',
      'http://lists.example/a.txt',
      'https://user:pass@lists.example/a.txt',
      'https://lists.example/a b.txt',
      ' https://lists.example/a.txt',
      'chrome-extension://abc/list.txt',
      `https://lists.example/${'a'.repeat(3000)}`,
    ];
    for (const url of bad) expect(v.is(ListUrlSchema, url), url).toBe(false);
    for (const url of [
      'https://lists.example/a.txt',
      'http://127.0.0.1:8080/a.txt',
      'http://localhost/a.txt',
    ]) {
      expect(v.is(ListUrlSchema, url), url).toBe(true);
    }
  });

  it('host names: no schemes, paths, ports, spaces or markup', () => {
    for (const host of ['javascript:alert(1)', 'a.test/x', 'a.test:80', 'a test', '<script>', 'A.TEST', '']) {
      expect(v.is(HostnameSchema, host), host).toBe(false);
    }
    expect(v.is(HostnameSchema, 'sub.example.co.uk')).toBe(true);
  });

  it('Reader view keeps only http(s), mailto and fragment links, and small raster data images', () => {
    const base = 'https://news.example/a';
    for (const raw of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'vbscript:x',
      'data:text/html,<script>',
      'blob:x',
    ]) {
      expect(safeUrl(raw, base, 'link'), raw).toBeNull();
    }
    expect(safeUrl('data:image/svg+xml,<svg onload=alert(1)>', base, 'image')).toBeNull();
    expect(safeUrl('mailto:a@b.example', base, 'image')).toBeNull();
    expect(safeUrl('/b', base, 'link')).toBe('https://news.example/b');
    expect(safeUrl('#top', base, 'link')).toBe('#top');
    expect(safeUrl('data:image/png;base64,AAAA', base, 'image')).toBe('data:image/png;base64,AAAA');
  });
});

describe('DOM injection', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === 'node_modules' || name.endsWith('.generated.ts')) continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
    }
  };
  for (const base of ['apps', 'packages']) {
    for (const pkg of readdirSync(join(ROOT, base))) {
      try {
        walk(join(ROOT, base, pkg, 'src'));
      } catch {
        // a package without src/
      }
    }
  }

  it('our source has no HTML-string sinks and never evaluates code', () => {
    expect(files.length).toBeGreaterThan(100);
    const sinks =
      /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|dangerouslySetInnerHTML|setTimeout\(\s*['"`]|setInterval\(\s*['"`]|createContextualFragment|\.srcdoc\s*=|setAttribute\(\s*['"]on/;
    const hits = files.flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((line, i) => [f.slice(ROOT.length), i + 1, line] as const)
        .filter(([, , line]) => sinks.test(line) && !/^\s*(?:\*|\/\/)/.test(line)),
    );
    expect(hits).toEqual([]);
  });

  it('DOMParser is used only by the Firefox HTML filter, which never runs the parsed document', () => {
    const users = files
      .filter((f) => /new DOMParser\(/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(ROOT.length));
    expect(users).toEqual(['packages/cosmetic-engine/src/html-filter.ts']);
  });
});
