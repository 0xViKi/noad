/**
 * Build-time only (Node): turns the vendored uBlock Origin resources into
 * files NoAd injects, after checking every vendored file against the lock.
 *
 * - One file per scriptlet (`scriptlets/<name>`): uBO's function and its
 *   dependencies, unmodified (`Function.prototype.toString` of the vendored
 *   modules), wrapped so they register under a per-build key. The background
 *   then calls them with the rule's arguments (see `runScriptlets`).
 * - Redirect resources are copied as they are (`war/<name>`).
 * - The catalogue (names, aliases, world, trust) as a TypeScript module.
 *
 * Nothing is fetched or evaluated at runtime: the output is ordinary files in
 * the extension package.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { RedirectInfo, ScriptletInfo } from './catalog.ts';

export const VENDOR_DIR = new URL('../../../vendor/ublock/', import.meta.url);

interface UboScriptlet {
  name: string;
  fn: { toString(): string };
  aliases?: string[];
  world?: 'MAIN' | 'ISOLATED';
  dependencies?: string[];
  requiresTrust?: boolean;
}
interface UboResource {
  alias?: string | string[];
  data?: 'text' | 'blob';
  params?: string[];
  requiresTrust?: boolean;
}

export interface UboLock {
  tag: string;
  commit: string;
  files: Record<string, string>;
}

/** Reads the lock and checks every vendored file against it. */
export async function verifyVendor(): Promise<UboLock> {
  const lock = JSON.parse(await readFile(new URL('ublock.lock.json', VENDOR_DIR), 'utf8')) as UboLock;
  for (const [file, sha] of Object.entries(lock.files)) {
    const got = createHash('sha256')
      .update(await readFile(new URL(file, VENDOR_DIR)))
      .digest('hex');
    if (got !== sha) throw new Error(`vendor/ublock/${file} does not match ublock.lock.json`);
  }
  return lock;
}

const MIME: Readonly<Record<string, string>> = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  json: 'application/json',
  txt: 'text/plain',
  xml: 'text/xml',
  gif: 'image/gif',
  png: 'image/png',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
};

export interface Generated {
  lock: UboLock;
  scriptlets: ScriptletInfo[];
  redirects: RedirectInfo[];
  /** `scriptlets/<name>` → file content. */
  files: Map<string, string>;
}

/** `key`: the per-build property name the scriptlet files register under. */
export async function generate(key: string): Promise<Generated> {
  const lock = await verifyVendor();
  const { builtinScriptlets } = (await import(
    new URL('src/js/resources/scriptlets.js', VENDOR_DIR).href
  )) as { builtinScriptlets: UboScriptlet[] };
  const resources = (
    (await import(new URL('src/js/redirect-resources.js', VENDOR_DIR).href)) as {
      default: Map<string, UboResource>;
    }
  ).default;

  const byName = new Map(builtinScriptlets.map((s) => [s.name, s]));
  const scriptlets: ScriptletInfo[] = [];
  const files = new Map<string, string>();
  const header = `uBlock Origin ${lock.tag} (${lock.commit.slice(0, 12)}), Copyright (C) Raymond Hill and contributors, GPL-3.0`;

  for (const s of builtinScriptlets) {
    if (!s.name.endsWith('.js')) continue; // helpers (".fn") are dependencies only
    const code: string[] = [];
    const seen = new Set<string>();
    const queue = [s.name];
    while (queue.length > 0) {
      const dep = byName.get(queue.shift()!);
      if (dep === undefined || seen.has(dep.name)) continue;
      seen.add(dep.name);
      code.push(dep.fn.toString());
      queue.push(...(dep.dependencies ?? []));
    }
    const fnName = /^(?:async\s+)?function\s*\*?\s*([\w$]+)/.exec(s.fn.toString())?.[1];
    if (fnName === undefined) throw new Error(`Cannot name the function of ${s.name}`);
    files.set(`scriptlets/${s.name}`, wrapScriptlet(key, s.name, fnName, code.reverse(), header));
    scriptlets.push({
      name: s.name,
      aliases: [...(s.aliases ?? [])].sort(),
      world: s.world ?? 'MAIN',
      trusted: s.requiresTrust === true,
      file: `scriptlets/${s.name}`,
    });
  }

  const redirects: RedirectInfo[] = [];
  for (const [name, r] of resources) {
    if (r.params !== undefined || !(`src/web_accessible_resources/${name}` in lock.files)) continue;
    const ext = name.includes('.') ? (name.split('.').pop() ?? '') : 'txt';
    redirects.push({
      name,
      aliases: [r.alias ?? []].flat().sort(),
      mime: MIME[ext] ?? 'text/plain',
      trusted: r.requiresTrust === true,
      // Text resources can also be injected as scriptlets (`+js(nobab2)`).
      script: r.data === 'text' && ext === 'js',
    });
  }
  scriptlets.sort((a, b) => a.name.localeCompare(b.name));
  redirects.sort((a, b) => a.name.localeCompare(b.name));
  return { lock, scriptlets, redirects, files };
}

/**
 * One injectable file: uBO's functions (`code`, dependencies first) in a
 * private scope, registered under `key`. If the calls are already there
 * (`runScriptlets` ran first), this scriptlet's calls run now.
 */
export function wrapScriptlet(
  key: string,
  name: string,
  fnName: string,
  code: string[],
  header: string,
): string {
  return [
    `// NoAd: scriptlet "${name}" from ${header}.`,
    '// Generated by packages/scriptlets/src/generate.ts from vendor/ublock/. Do not edit.',
    '(function () {',
    `const KEY = ${JSON.stringify(`${key}:${name}`)};`,
    'let reg = self[KEY];',
    'if (reg === undefined) {',
    '  if (Object.getOwnPropertyDescriptor(self, KEY) !== undefined) return;',
    '  reg = { globals: {}, fn: null, calls: null, done: new Set() };',
    '  Object.defineProperty(self, KEY, { value: reg, configurable: true });',
    '}',
    "if (typeof reg !== 'object' || reg === null || reg.fn !== null) return;",
    'const scriptletGlobals = reg.globals;',
    ...code,
    `reg.fn = ${fnName};`,
    'if (reg.calls !== null) {',
    '  reg.calls.forEach((c, i) => {',
    '    if (reg.done.has(i)) return;',
    '    reg.done.add(i);',
    `    try { ${fnName}(...c.slice(1)); } catch {}`,
    '  });',
    '  if (reg.done.size === reg.calls.length) delete self[KEY];',
    '}',
    '})();',
    '',
  ].join('\n');
}

/** The checked-in catalogue module (`catalog.generated.ts`). */
export function catalogModule(g: Generated): string {
  return [
    `// Generated by scripts/build-scriptlets.ts from vendor/ublock/ (uBlock Origin ${g.lock.tag}). Do not edit.`,
    "import type { RedirectInfo, ScriptletInfo } from './catalog.ts';",
    '',
    `export const UBO_VERSION = ${JSON.stringify(g.lock.tag)};`,
    `export const SCRIPTLETS: readonly ScriptletInfo[] = ${JSON.stringify(g.scriptlets, null, 2)};`,
    `export const REDIRECTS: readonly RedirectInfo[] = ${JSON.stringify(g.redirects, null, 2)};`,
    '',
  ].join('\n');
}
