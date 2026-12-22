/**
 * The third-party packages a NoAd app ships: its production dependencies and
 * those of the workspace packages it uses, followed through their own
 * dependencies. Used by the licence test and by the CLI build (which puts the
 * licence texts in the bundle).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

interface PackageJson {
  dependencies?: Record<string, string>;
  license?: string;
}
const read = (path: string): PackageJson => JSON.parse(readFileSync(path, 'utf8')) as PackageJson;

/** Directory of an installed third-party package (pnpm's hoisted view). */
export const thirdPartyDir = (name: string): string => `${root}node_modules/.pnpm/node_modules/${name}`;

/** Name → licence id for every third-party package `app` (`apps/<app>`) ships. */
export function shippedPackages(app: 'extension' | 'cli'): Map<string, string> {
  const out = new Map<string, string>();
  const workspace = new Set<string>();
  const walk = (deps: Record<string, string> | undefined) => {
    for (const name of Object.keys(deps ?? {}).sort()) {
      if (name.startsWith('@noad/')) {
        if (workspace.has(name)) continue;
        workspace.add(name);
        walk(read(`${root}packages/${name.slice('@noad/'.length)}/package.json`).dependencies);
      } else if (!out.has(name)) {
        const meta = read(`${thirdPartyDir(name)}/package.json`);
        out.set(name, meta.license ?? '');
        walk(meta.dependencies);
      }
    }
  };
  walk(read(`${root}apps/${app}/package.json`).dependencies);
  return out;
}

/** The licence file of an installed package (LICENSE, LICENSE.md, …). */
export function licenseText(name: string): string {
  const dir = thirdPartyDir(name);
  const file = readdirSync(dir).find((f) => /^licen[sc]e(?:\.md|\.txt)?$/i.test(f));
  if (!file) throw new Error(`no licence file in ${name}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
}
