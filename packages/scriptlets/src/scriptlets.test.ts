import { readFile } from 'node:fs/promises';
import { Script, createContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { REDIRECTS, SCRIPTLETS, UBO_VERSION } from './catalog.generated.ts';
import {
  parseScriptlet,
  redirectPaths,
  resolveRedirect,
  resolveScriptlet,
  splitScriptletArgs,
} from './catalog.ts';
import { generate, verifyVendor, wrapScriptlet } from './generate.ts';
import { runScriptlets } from './run.ts';

describe('vendored uBlock Origin resources', () => {
  it('match the lock, and the checked-in catalogue matches them', async () => {
    const lock = await verifyVendor();
    expect(lock.tag).toBe(UBO_VERSION);
    const g = await generate('k');
    expect(g.scriptlets).toEqual(SCRIPTLETS);
    expect(g.redirects).toEqual(REDIRECTS);
    expect(SCRIPTLETS.length).toBeGreaterThan(90);
    // Every generated file is valid JavaScript.
    for (const [path, code] of g.files) expect(() => new Script(code, { filename: path })).not.toThrow();
  });

  it('lists the licence and the release in the notices', async () => {
    const notices = await readFile(new URL('../../../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8');
    expect(notices).toContain(`uBlock Origin ${UBO_VERSION}`);
  });
});

describe('scriptlet calls', () => {
  it('splits arguments like uBlock Origin', () => {
    expect(splitScriptletArgs('set-constant, a.b, true')).toEqual(['set-constant', 'a.b', 'true']);
    expect(splitScriptletArgs(`acs, document.write, "a, b"`)).toEqual(['acs', 'document.write', 'a, b']);
    expect(splitScriptletArgs(`x, 'it\\'s', \`b\``)).toEqual(['x', "it's", 'b']);
    expect(splitScriptletArgs('x, /a\\,b/, ')).toEqual(['x', '/a,b/', '']);
    expect(splitScriptletArgs('x, "unclosed')).toEqual(['x', '"unclosed']);
  });

  it('resolves names and aliases, uBO and AdGuard forms', () => {
    expect(parseScriptlet('+js(set, a, 1)', false)).toMatchObject({
      ok: true,
      args: ['set-constant.js', 'a', '1'],
    });
    expect(parseScriptlet("//scriptlet('ubo-aopr.js', 'x')", false)).toMatchObject({
      ok: true,
      args: ['abort-on-property-read.js', 'x'],
    });
    expect(parseScriptlet('+js(nofab)', false)).toMatchObject({ ok: true, args: ['nofab.js'] });
    expect(parseScriptlet('+js()', false)).toEqual({ ok: true, args: [], target: null });
    expect(parseScriptlet('+js(no-such-thing)', false)).toMatchObject({ ok: false });
  });

  it('reserves trusted scriptlets for trusted lists', () => {
    const trusted = SCRIPTLETS.find((s) => s.trusted)!;
    expect(parseScriptlet(`+js(${trusted.name}, a)`, false)).toMatchObject({ ok: false });
    expect(parseScriptlet(`+js(${trusted.name}, a)`, true)).toMatchObject({ ok: true });
  });

  it('maps redirect resources and their aliases', () => {
    expect(resolveRedirect('noopjs')?.name).toBe('noop.js');
    expect(resolveRedirect('1x1-transparent.gif')?.mime).toBe('image/gif');
    expect(resolveScriptlet('noopjs')?.kind).toBe('resource');
    expect(redirectPaths(false).get('noop.js')).toBe('/war/noop.js');
    expect(redirectPaths(false).has('google-ima-dai.js')).toBe(false); // trusted only
    expect(redirectPaths(true).has('google-ima-dai.js')).toBe(true);
  });
});

describe('injection protocol', () => {
  /** A page global with a scriptlet file and the run call applied in either order. */
  function inject(order: 'files-first' | 'calls-first') {
    // The real wrapper around a stand-in scriptlet (uBO's need a browser).
    const file = wrapScriptlet(
      '__noad_test',
      'probe.js',
      'probe',
      [
        'function probe(n, v) { scriptletGlobals.seen = (scriptletGlobals.seen ?? 0) + 1; self[n] = Number(v) + scriptletGlobals.add; }',
      ],
      'test',
    );
    const ctx = createContext({});
    ctx['self'] = ctx;
    const runFile = () => {
      new Script(file).runInContext(ctx);
    };
    const runCalls = () => {
      new Script(
        `(${runScriptlets.toString()})("__noad_test", { add: 1 }, [["probe.js", "a", "41"], ["probe.js", "b", "1"]])`,
      ).runInContext(ctx);
    };
    if (order === 'files-first') {
      runFile();
      runCalls();
    } else {
      runCalls();
      runFile();
    }
    return ctx;
  }

  it.each(['files-first', 'calls-first'] as const)(
    'runs each call once (%s), then removes its key',
    (order) => {
      const ctx = inject(order);
      expect(ctx['a']).toBe(42);
      expect(ctx['b']).toBe(2);
      expect(Object.getOwnPropertyNames(ctx).filter((k) => k.startsWith('__noad_test'))).toEqual([]);
      expect((ctx['seen'] as number | undefined) ?? 0).toBe(0); // globals stay in the registry
    },
  );

  it('does nothing when the page defined the key first', () => {
    const ctx = createContext({});
    ctx['self'] = ctx;
    new Script(
      'Object.defineProperty(self, "__noad_test:set-constant.js", { get() { return { fn: null, calls: null, done: new Set(), globals: {} }; } })',
    ).runInContext(ctx);
    expect(() => {
      new Script(
        `(${runScriptlets.toString()})("__noad_test", {}, [["set-constant.js", "x", "1"]])`,
      ).runInContext(ctx);
    }).not.toThrow();
    expect(ctx['x']).toBeUndefined();
  });
});
