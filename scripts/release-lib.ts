/**
 * Release checks shared by `scripts/package-extension.ts` and the tests:
 * a built extension directory must hold the expected manifest (version,
 * permissions, minimum browser version) and every file the manifest names.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildManifest, type Target } from '../apps/extension/manifest.ts';
import { packageFiles } from './zip.ts';

/** `1.2.3` or `1.2.3.4`, each part 0–65535 without leading zeros (Chromium's rule). */
export function isExtensionVersion(v: string): boolean {
  const parts = v.split('.');
  return (
    parts.length >= 3 &&
    parts.length <= 4 &&
    parts.every((p) => /^(?:0|[1-9]\d{0,4})$/.test(p) && Number(p) <= 65535)
  );
}

type Manifest = Record<string, unknown> & {
  version: string;
  icons?: Record<string, string>;
  action?: { default_popup?: string; default_icon?: Record<string, string> };
  background?: { service_worker?: string; scripts?: string[] };
  content_scripts?: { js?: string[]; css?: string[] }[];
  options_page?: string;
  options_ui?: { page: string };
  declarative_net_request?: { rule_resources: { path: string }[] };
  web_accessible_resources?: { resources: string[] }[];
};

const SAME_KEYS = [
  'manifest_version',
  'permissions',
  'optional_permissions',
  'host_permissions',
  'optional_host_permissions',
  'content_security_policy',
  'minimum_chrome_version',
  'browser_specific_settings',
  'web_accessible_resources',
] as const;

/** Problems with the build in `dir` for `target` at `version`; empty when it is releasable. */
export function verifyPackageDir(dir: string, target: Target, version: string): string[] {
  const problems: string[] = [];
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) return [`${target}: no manifest.json in ${dir}`];
  const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
  const expected = buildManifest(target, version);
  if (m.version !== version) problems.push(`${target}: manifest version ${m.version}, expected ${version}`);
  for (const key of SAME_KEYS) {
    if (JSON.stringify(m[key]) !== JSON.stringify(expected[key])) {
      problems.push(`${target}: manifest "${key}" differs from manifest.ts`);
    }
  }
  const files = new Set(packageFiles(dir));
  const named = [
    ...Object.values(m.icons ?? {}),
    ...Object.values(m.action?.default_icon ?? {}),
    m.action?.default_popup,
    m.background?.service_worker,
    ...(m.background?.scripts ?? []),
    ...(m.content_scripts ?? []).flatMap((c) => [...(c.js ?? []), ...(c.css ?? [])]),
    m.options_page,
    m.options_ui?.page,
    ...(m.declarative_net_request?.rule_resources ?? []).map((r) => r.path),
  ].filter((f): f is string => typeof f === 'string');
  for (const f of named) if (!files.has(f)) problems.push(`${target}: manifest names a missing file: ${f}`);
  for (const res of (m.web_accessible_resources ?? []).flatMap((w) => w.resources)) {
    const prefix = res.endsWith('/*') ? res.slice(0, -1) : null;
    const found = prefix ? [...files].some((f) => f.startsWith(prefix)) : files.has(res);
    if (!found) problems.push(`${target}: web-accessible resource has no file: ${res}`);
  }
  for (const f of files) {
    if (f.endsWith('.map')) problems.push(`${target}: source map in package: ${f}`);
    if (/\.(?:pem|key|env)$/i.test(f)) problems.push(`${target}: secret-like file in package: ${f}`);
  }
  return problems;
}

export const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');
