import { Script, createContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { wrapScriptlet } from './generate.ts';
import { type PlanException, type PlanRule, buildUserScripts, hostPatterns } from './user-scripts.ts';

const KEY = '__noad_t';
const opts = { key: KEY, globals: { warOrigin: 'chrome-extension://x/war' }, paused: [], idPrefix: 'noad-' };

const rule = (s: string[], i: string[], x: string[] = []): PlanRule => ({ s, i, x });
const except = (key: string, i: string[], x: string[] = []): PlanException => ({ key, i, x });

/** Runs a registration in a fake page: a stand-in scriptlet records its calls. */
function runIn(
  reg: { js: { file?: string; code?: string }[] },
  name: string,
  href: string,
  ancestors: string[] = [],
): string[][] {
  const ctx = createContext({ URL, JSON, Set, Map, Object });
  ctx['self'] = ctx;
  ctx['location'] = { hostname: new URL(href).hostname, ancestorOrigins: ancestors };
  ctx['calls'] = [];
  const file = wrapScriptlet(KEY, name, 'stub', ['function stub(...a) { self.calls.push(a); }'], 'test');
  new Script(file).runInContext(ctx);
  new Script(reg.js[1]!.code!).runInContext(ctx);
  // The registry is gone afterwards, called or not.
  expect(Object.getOwnPropertyNames(ctx).filter((k) => k.startsWith(KEY))).toEqual([]);
  return ctx['calls'] as string[][];
}

describe('user scripts', () => {
  const plan = {
    rules: [
      rule(['set-constant.js', 'a', '1'], ['example.com'], ['shop.example.com']),
      rule(['set-constant.js', 'b', '2'], ['example.com', 'other.org'], ['news.other.org']),
      rule(['set-constant.js', 'c', '3'], ['google.*']), // entity: commit time
      rule(['set-constant.js', 'd', '4'], ['example.com', 'google.*']),
      rule(['abort-on-property-read.js', 'x'], ['example.com']),
      rule(['nofab.js'], ['example.com']), // a resource file: commit time
    ],
    exceptions: [except('["set-constant.js","b","2"]', ['quiet.example.com'])],
  };
  const built = buildUserScripts(plan, opts);
  const reg = (name: string) => built.scripts.find((s) => s.id.endsWith(`-${name}`))!;

  it('registers each scriptlet for the sites its rules name', () => {
    expect(built.scripts.map((s) => s.id.replace(/^noad-[^-]+-/, ''))).toEqual([
      'abort-on-property-read.js',
      'set-constant.js',
    ]);
    const sc = reg('set-constant.js');
    // `*.d` matches `d` too: one pattern per domain (each pattern slows every update).
    expect(sc.matches.sort()).toEqual(['*://*.example.com/*', '*://*.other.org/*']);
    expect(sc).toMatchObject({ runAt: 'document_start', world: 'MAIN', allFrames: true });
    expect(sc.js[0]).toEqual({ file: 'scriptlets/set-constant.js' });
    // Ids follow content: a changed rule makes new ids.
    const again = buildUserScripts(plan, opts);
    expect(again.scripts.map((s) => s.id)).toEqual(built.scripts.map((s) => s.id));
    const changed = buildUserScripts({ ...plan, rules: plan.rules.slice(1) }, opts);
    expect(changed.scripts.find((s) => s.id.endsWith('-set-constant.js'))!.id).not.toBe(sc.id);
  });

  it('applies includes, excludes and exceptions in the page', () => {
    const sc = reg('set-constant.js');
    expect(runIn(sc, 'set-constant.js', 'https://www.example.com/')).toEqual([
      ['a', '1'],
      ['b', '2'],
      ['d', '4'],
    ]);
    expect(runIn(sc, 'set-constant.js', 'https://shop.example.com/')).toEqual([
      ['b', '2'],
      ['d', '4'],
    ]);
    expect(runIn(sc, 'set-constant.js', 'https://quiet.example.com/')).toEqual([
      ['a', '1'],
      ['d', '4'],
    ]);
    expect(runIn(sc, 'set-constant.js', 'https://news.other.org/')).toEqual([]);
    // Entity rules never run from here.
    expect(runIn(sc, 'set-constant.js', 'https://google.com/')).toEqual([]);
  });

  it('tells commit-time injection which calls it covers', () => {
    const all = new Set(['set-constant.js', 'abort-on-property-read.js']);
    expect([...built.covered('www.example.com', all)].sort()).toEqual([
      '["abort-on-property-read.js","x"]',
      '["set-constant.js","a","1"]',
      '["set-constant.js","b","2"]',
      '["set-constant.js","d","4"]',
    ]);
    expect([...built.covered('quiet.example.com', new Set(['set-constant.js']))].sort()).toEqual([
      '["set-constant.js","a","1"]',
      '["set-constant.js","d","4"]',
    ]);
    // Not registered: not covered.
    expect(built.covered('www.example.com', new Set())).toEqual(new Set());
    expect(built.covered('google.com', all)).toEqual(new Set());
  });

  it('writes one match pattern per domain, and the exact one for an IP address', () => {
    expect(
      hostPatterns(['example.com', 'sub.example.com', '192.168.1.1', 'localhost', 'bad_host.com']),
    ).toEqual(['*://*.example.com/*', '*://*.sub.example.com/*', '*://192.168.1.1/*']);
  });

  it('skips paused sites, also for frames inside them', () => {
    const paused = buildUserScripts(plan, { ...opts, paused: ['example.com'] });
    const sc = paused.scripts.find((s) => s.id.endsWith('-set-constant.js'))!;
    expect(sc.excludeMatches).toEqual(['*://*.example.com/*']);
    expect(runIn(sc, 'set-constant.js', 'https://other.org/', ['https://www.example.com'])).toEqual([]);
    expect(runIn(sc, 'set-constant.js', 'https://other.org/', ['https://elsewhere.net'])).toEqual([
      ['b', '2'],
    ]);
  });

  it('leaves scriptlets with entity exceptions, or all turned off, to commit time', () => {
    const p = buildUserScripts(
      { rules: plan.rules, exceptions: [except('["set-constant.js","a","1"]', ['google.*'])] },
      opts,
    );
    expect(p.scripts.some((s) => s.id.endsWith('-set-constant.js'))).toBe(false);
    const off = buildUserScripts({ rules: plan.rules, exceptions: [except('[]', ['example.com'])] }, opts);
    expect(
      runIn(
        off.scripts.find((s) => s.id.endsWith('-set-constant.js'))!,
        'set-constant.js',
        'https://example.com/',
      ),
    ).toEqual([]);
  });

  it('splits large tables so a page loads one shard', () => {
    const many = Array.from({ length: 3000 }, (_, n) => `site${n}.example${n % 7}.com`);
    const big = buildUserScripts(
      {
        rules: [
          rule(['set-constant.js', 'big', '1'], many),
          rule(['set-constant.js', 'one', '1'], ['site5.example5.com']),
        ],
        exceptions: [],
      },
      opts,
    );
    expect(big.scripts.length).toBeGreaterThan(1);
    for (const s of big.scripts) expect(s.js[1]!.code!.length).toBeLessThan(64 * 1024);
    const hits = big.scripts.filter((s) => s.matches.includes('*://*.site5.example5.com/*'));
    expect(hits).toHaveLength(1);
    expect(runIn(hits[0]!, 'set-constant.js', 'https://site5.example5.com/')).toEqual([
      ['big', '1'],
      ['one', '1'],
    ]);
  });
});
