/**
 * What NoAd knows about the vendored uBlock Origin scriptlets and redirect
 * resources (generated into `catalog.generated.ts`), and how rules name them.
 */
import { REDIRECTS, SCRIPTLETS } from './catalog.generated.ts';

export interface ScriptletInfo {
  /** Canonical name, `set-constant.js`. */
  name: string;
  aliases: string[];
  world: 'MAIN' | 'ISOLATED';
  /** Only lists NoAd trusts may use it (uBO's `requiresTrust`). */
  trusted: boolean;
  /** Packaged file that registers it. */
  file: string;
}

export interface RedirectInfo {
  /** File name under `war/`, `noop.js`. */
  name: string;
  aliases: string[];
  mime: string;
  trusted: boolean;
  /** Also usable as a scriptlet (`+js(nofab)`): injected as is, without arguments. */
  script: boolean;
}

/** Folder of the redirect resources in the package (web-accessible). */
export const WAR_DIR = 'war';

const scriptletByToken = new Map<string, ScriptletInfo>();
for (const s of SCRIPTLETS) {
  scriptletByToken.set(s.name, s);
  for (const a of s.aliases) scriptletByToken.set(a, s);
}
const redirectByToken = new Map<string, RedirectInfo>();
for (const r of REDIRECTS) {
  redirectByToken.set(r.name, r);
  for (const a of r.aliases) redirectByToken.set(a, r);
}

/**
 * Resource name or alias → path in the package (`/war/noop.js`), for DNR
 * redirects. Resources uBlock Origin reserves for trusted lists are left out
 * of an untrusted list's map (the rule then simply blocks).
 */
export function redirectPaths(trusted: boolean): Map<string, string> {
  const out = new Map<string, string>();
  for (const [token, r] of redirectByToken) {
    if (r.trusted && !trusted) continue;
    out.set(token, `/${WAR_DIR}/${r.name}`);
  }
  return out;
}

/** A scriptlet invocation resolved to something injectable. */
export type ScriptletTarget =
  { kind: 'scriptlet'; info: ScriptletInfo } | { kind: 'resource'; info: RedirectInfo };

/**
 * Resolves the name used in a rule (`set-constant`, `set`, `ubo-set.js`,
 * `nofab`) the way uBlock Origin does: `.js` is implied.
 */
export function resolveScriptlet(token: string): ScriptletTarget | null {
  let t = token.trim();
  if (t.startsWith('ubo-')) t = t.slice(4); // AdGuard's names for uBO scriptlets
  if (!t.endsWith('.js')) t += '.js';
  const s = scriptletByToken.get(t);
  if (s) return { kind: 'scriptlet', info: s };
  const r = redirectByToken.get(t) ?? redirectByToken.get(token.trim());
  if (r?.script) return { kind: 'resource', info: r };
  return null;
}

/** Resolves a `$redirect=` / `$redirect-rule=` resource name or alias. */
export function resolveRedirect(token: string): RedirectInfo | null {
  return redirectByToken.get(token.trim()) ?? null;
}

/**
 * Splits a scriptlet call's arguments like uBlock Origin: commas separate,
 * whitespace around arguments is dropped, quotes (`"`, `'`, `` ` ``) keep
 * commas and spaces, `\,` is a literal comma.
 */
export function splitScriptletArgs(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = s.length;
  while (i <= n) {
    while (i < n && /\s/.test(s[i] as string)) i++;
    const q = s[i];
    let arg = '';
    if (q === '"' || q === "'" || q === '`') {
      let j = i + 1;
      let closed = false;
      for (; j < n; j++) {
        const ch = s[j] as string;
        if (ch === '\\' && s[j + 1] === q) {
          arg += q;
          j++;
          continue;
        }
        if (ch === q) {
          closed = true;
          break;
        }
        arg += ch;
      }
      const after = s.slice(j + 1);
      const comma = after.indexOf(',');
      if (closed && /^\s*(?:,|$)/.test(after)) {
        out.push(arg);
        if (comma === -1) return out;
        i = j + 1 + comma + 1;
        continue;
      }
      // Not a whole quoted argument: read it raw.
      arg = '';
    }
    let j = i;
    for (; j < n; j++) {
      const ch = s[j] as string;
      if (ch === '\\' && s[j + 1] === ',') {
        arg += ',';
        j++;
        continue;
      }
      if (ch === ',') break;
      arg += ch;
    }
    out.push(arg.trim());
    if (j >= n) return out;
    i = j + 1;
  }
  return out;
}

export type ParsedScriptlet =
  | { ok: true; args: string[]; target: ScriptletTarget }
  | { ok: true; args: []; target: null } // `#@#+js()`: every scriptlet
  | { ok: false; reason: string };

/** `+js(name, a, b)` (uBO) or `//scriptlet('name', 'a')` (AdGuard) → canonical name and arguments. */
export function parseScriptlet(body: string, trustedSource: boolean): ParsedScriptlet {
  const m = /^\+js\((.*)\)$/s.exec(body) ?? /^\/\/scriptlet\((.*)\)$/s.exec(body);
  if (m === null) return { ok: false, reason: 'not a scriptlet call' };
  const inner = (m[1] as string).trim();
  if (inner === '') return { ok: true, args: [], target: null };
  const [name = '', ...args] = splitScriptletArgs(inner);
  const target = resolveScriptlet(name);
  if (target === null) return { ok: false, reason: `unknown scriptlet "${name.slice(0, 60)}"` };
  if (target.info.trusted && !trustedSource) {
    return { ok: false, reason: `scriptlet "${target.info.name}" needs a trusted list` };
  }
  if (target.kind === 'resource' && args.length > 0) {
    return { ok: false, reason: `resource "${target.info.name}" takes no arguments` };
  }
  return { ok: true, args: [target.info.name, ...args], target };
}
