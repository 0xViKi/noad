/**
 * Scriptlets as user scripts (`userScripts` API): registered ahead of
 * navigation, they run at document start, before the page's own scripts,
 * which injecting when a frame commits cannot promise.
 *
 * One registration per scriptlet: its packaged file (which registers the
 * function under `<key>:<name>`), then a dispatcher holding the scriptlet's
 * rules. The registration matches only the sites its rules name; in the
 * page, the dispatcher applies uBlock Origin's domain semantics (includes,
 * `~` excludes, exceptions) and runs the calls.
 *
 * Entity rules (`example.*`) cannot be written as match patterns, so they,
 * and scriptlets with an entity-scoped exception, stay with commit-time
 * injection; {@link UserScriptPlan.covered} tells it what already ran.
 */
import { resolveScriptlet } from './catalog.ts';
import { runScriptlets } from './run.ts';

export interface PlanRule {
  /** Canonical call: name, then arguments. */
  s: string[];
  i: string[];
  x: string[];
}

export interface PlanException {
  /** JSON of the call, `[]` for every scriptlet. */
  key: string;
  i: string[];
  x: string[];
}

export interface UserScriptSource {
  file?: string;
  code?: string;
}

export interface UserScriptRegistration {
  id: string;
  matches: string[];
  excludeMatches?: string[];
  js: UserScriptSource[];
  runAt: 'document_start';
  world: 'MAIN' | 'USER_SCRIPT';
  allFrames: boolean;
}

export interface UserScriptOptions {
  /** The build's registry key (`__NOAD_SCRIPTLET_KEY__`). */
  key: string;
  globals: Record<string, unknown>;
  /** Paused sites (their subdomains too). */
  paused: readonly string[];
  /** Registration id prefix; ids also carry a digest of their content. */
  idPrefix: string;
}

export interface UserScriptPlan {
  scripts: UserScriptRegistration[];
  /**
   * The calls (JSON) the registrations of `names` run in a frame of
   * `hostname`; commit-time injection runs the others.
   */
  covered(hostname: string, names: ReadonlySet<string>): Set<string>;
}

type Rule = [args: string[], include: string[], exclude: string[]];
type Exception = [key: string, include: string[], exclude: string[]];

const HOST = /^[a-z0-9.-]+$/;
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;
const isEntity = (d: string) => d.endsWith('.*');
/** A domain a match pattern can name. */
const isPlain = (d: string) => HOST.test(d) && d.includes('.') && !d.startsWith('.') && !d.endsWith('.');
/** Target size of one registration's dispatcher (tables are split in shards). */
const SHARD_BYTES = 32 * 1024;
/**
 * Shard of a domain: from its last two labels, which every domain key that
 * can match a host shares with that host, so a page needs one shard only.
 */
const shardHash = (d: string) => parseInt(digest(d.split('.').slice(-2).join('.')), 36);

/** Runs in the page (MAIN world): must stay self-contained. */
export function dispatchScriptlets(
  run: typeof runScriptlets,
  key: string,
  globals: Record<string, unknown>,
  name: string,
  rules: Rule[],
  exceptions: Exception[],
  paused: string[],
): void {
  const loc = self.location;
  const hosts: string[] = [];
  if (loc.hostname !== '') hosts.push(loc.hostname);
  const anc = (loc as { ancestorOrigins?: { length: number; [i: number]: string } }).ancestorOrigins;
  if (anc) {
    for (let i = 0; i < anc.length; i++) {
      try {
        const h = new URL(anc[i] ?? '').hostname;
        if (h !== '') hosts.push(h);
      } catch {
        // an opaque origin
      }
    }
  }
  const clear = () => {
    const k = `${key}:${name}`;
    const g = self as unknown as Record<string, { calls?: unknown } | undefined>;
    if (g[k]?.calls === null) delete g[k];
  };
  const host = hosts[0];
  const top = hosts[hosts.length - 1];
  const under = (h: string, d: string) => h === d || h.endsWith(`.${d}`);
  if (host === undefined || top === undefined || paused.some((p) => under(top, p))) {
    clear();
    return;
  }
  // Most specific first. Rules here name plain domains only (no entities).
  const keys: string[] = [];
  for (let h = host; ;) {
    keys.push(h);
    const dot = h.indexOf('.');
    if (dot === -1) break;
    h = h.slice(dot + 1);
  }
  const applies = (inc: string[], exc: string[]) => {
    for (const k of keys) {
      if (exc.includes(k)) return false;
      if (inc.includes(k)) return true;
    }
    return inc.length === 0;
  };
  const off = new Set<string>();
  for (const [k, inc, exc] of exceptions) if (applies(inc, exc)) off.add(k);
  if (off.has('[]')) {
    clear();
    return;
  }
  const calls: string[][] = [];
  const seen = new Set<string>();
  for (const [args, inc, exc] of rules) {
    const call = [name, ...args];
    const k = JSON.stringify(call);
    if (seen.has(k) || off.has(k) || !applies(inc, exc)) continue;
    seen.add(k);
    calls.push(call);
  }
  if (calls.length === 0) clear();
  else run(key, globals, calls);
}

/** FNV-1a, for ids that change with their content. */
function digest(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * One pattern per domain: `*://*.d/*` matches `d` and its subdomains (only an
 * IP address needs `*://d/*`). Chromium rebuilds its index of every pattern on
 * each register or update, and page loads wait for it: with the bundled lists
 * a separate `*://d/*` for each domain made that 5 s instead of about 1.2 s.
 */
export function hostPatterns(domains: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const d of domains) {
    if (!isPlain(d)) continue;
    out.add(IPV4.test(d) ? `*://${d}/*` : `*://*.${d}/*`);
  }
  return [...out];
}

function suffixes(hostname: string): string[] {
  const out: string[] = [];
  for (let h = hostname; ;) {
    out.push(h);
    const dot = h.indexOf('.');
    if (dot === -1) return out;
    h = h.slice(dot + 1);
  }
}

function applies(inc: readonly string[], exc: readonly string[], keys: readonly string[]): boolean {
  for (const k of keys) {
    if (exc.includes(k)) return false;
    if (inc.includes(k)) return true;
  }
  return inc.length === 0;
}

type PlanInput = Parameters<typeof userScriptSteps>;

export function buildUserScripts(...input: PlanInput): UserScriptPlan {
  const steps = userScriptSteps(...input);
  for (;;) {
    const r = steps.next();
    if (r.done === true) return r.value;
  }
}

/** {@link buildUserScripts} in small steps: the caller may do other work between them. */
export function* userScriptSteps(
  plan: { rules: readonly PlanRule[]; exceptions: readonly PlanException[] },
  opts: UserScriptOptions,
): Generator<void, UserScriptPlan> {
  // Each domain is asked for once per rule and shard: hash it once.
  const hashes = new Map<string, number>();
  const shardOf = (d: string, shards: number) => {
    let h = hashes.get(d);
    if (h === undefined) hashes.set(d, (h = shardHash(d)));
    return h % shards;
  };
  let n = 0;
  // Exceptions per scriptlet (`[]`: all of them).
  const exceptionsOf = (name: string) =>
    plan.exceptions.filter((x) => x.key === '[]' || x.key.startsWith(`[${JSON.stringify(name)}`));
  const groups = new Map<string, { rules: Rule[]; domains: Set<string> }>();
  for (const r of plan.rules) {
    if (++n % 256 === 0) yield;
    const name = r.s[0];
    if (name === undefined) continue;
    const t = resolveScriptlet(name);
    // Resource files (`nofab.js`) run whole: they stay with commit-time injection.
    if (t === null || t.kind !== 'scriptlet' || t.info.name !== name) continue;
    // The others (entities) are left to commit-time injection.
    const inc = r.i.map((d) => d.toLowerCase()).filter(isPlain);
    if (inc.length === 0 || r.x.some(isEntity)) continue;
    let g = groups.get(name);
    if (g === undefined) groups.set(name, (g = { rules: [], domains: new Set() }));
    g.rules.push([r.s.slice(1), inc, r.x.map((d) => d.toLowerCase())]);
    for (const d of inc) g.domains.add(d);
  }
  const excludeMatches = hostPatterns(opts.paused);
  const scripts: UserScriptRegistration[] = [];
  /** Per registered scriptlet: its rules by domain, and its exceptions. */
  const index = new Map<string, { byDomain: Map<string, Rule[]>; exceptions: Exception[] }>();
  for (const [name, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const info = resolveScriptlet(name);
    if (info === null || info.kind !== 'scriptlet') continue;
    const ownExceptions = exceptionsOf(name);
    // The page cannot resolve entities: leave such a scriptlet to commit time.
    if (ownExceptions.some((x) => x.i.some(isEntity) || x.x.some(isEntity))) continue;
    const exceptions: Exception[] = ownExceptions.map((x) => [x.key, x.i, x.x]);
    const shards = Math.max(1, Math.ceil(JSON.stringify(g.rules).length / SHARD_BYTES));
    for (let shard = 0; shard < shards; shard++) {
      yield;
      const domains = [...g.domains].filter((d) => shardOf(d, shards) === shard);
      // A rule naming domains in several shards goes in each, with only that
      // shard's domains: no other can match a page of the shard. Single-label
      // excludes (`~com`) could match any page: they stay.
      const own = (d: string) => shardOf(d, shards) === shard;
      const rules: Rule[] = [];
      for (const [args, inc, exc] of g.rules) {
        const i = inc.filter(own);
        if (i.length > 0) rules.push([args, i, exc.filter((d) => !d.includes('.') || own(d))]);
      }
      const matches = hostPatterns(domains);
      if (matches.length === 0) continue;
      const code = `(${dispatchScriptlets.toString()})(${runScriptlets.toString()}, ${JSON.stringify(opts.key)}, ${JSON.stringify(opts.globals)}, ${JSON.stringify(name)}, ${JSON.stringify(rules)}, ${JSON.stringify(exceptions)}, ${JSON.stringify(opts.paused)});`;
      const reg: UserScriptRegistration = {
        id: '',
        matches,
        js: [{ file: info.info.file }, { code }],
        runAt: 'document_start',
        world: info.info.world === 'MAIN' ? 'MAIN' : 'USER_SCRIPT',
        allFrames: true,
      };
      if (excludeMatches.length > 0) reg.excludeMatches = excludeMatches;
      // `<prefix><digest>.<shard>-<name>`: the name is everything after the first `-`.
      reg.id = `${opts.idPrefix}${digest(JSON.stringify(reg))}.${shard}-${name}`;
      scripts.push(reg);
    }
    const byDomain = new Map<string, Rule[]>();
    for (const rule of g.rules) {
      for (const d of rule[1]) {
        const list = byDomain.get(d);
        if (list === undefined) byDomain.set(d, [rule]);
        else list.push(rule);
      }
    }
    index.set(name, { byDomain, exceptions });
  }
  return {
    scripts,
    covered(hostname, names) {
      // What dispatchScriptlets runs for this frame (paused sites never get here).
      const keys = suffixes(hostname);
      const out = new Set<string>();
      for (const name of names) {
        const ix = index.get(name);
        if (ix === undefined) continue;
        const off = new Set<string>();
        for (const [k, inc, exc] of ix.exceptions) if (applies(inc, exc, keys)) off.add(k);
        if (off.has('[]')) continue;
        for (const key of keys) {
          for (const [args, inc, exc] of ix.byDomain.get(key) ?? []) {
            const call = JSON.stringify([name, ...args]);
            if (!off.has(call) && applies(inc, exc, keys)) out.add(call);
          }
        }
      }
      return out;
    },
  };
}
