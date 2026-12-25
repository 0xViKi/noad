import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from './cli.ts';
import type { Io } from './io.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const LISTS = `${repo}apps/extension/lists`;

/** An in-memory file system over the real bundled lists (read-only). */
function memIo(
  files: Record<string, string> = {},
): Io & { stdout: string; stderr: string; files: Map<string, string> } {
  const map = new Map(Object.entries(files));
  const io = {
    stdout: '',
    stderr: '',
    files: map,
    readText: (p: string) => {
      const v = map.get(p);
      if (v !== undefined) return Promise.resolve(v);
      if (p.startsWith(`${LISTS}/`)) return Promise.resolve(readFileSync(p, 'utf8'));
      return Promise.reject(new Error('no such file'));
    },
    writeText: (p: string, t: string) => {
      map.set(p, t);
      return Promise.resolve();
    },
    exists: (p: string) => {
      if (map.has(p) || p === LISTS) return Promise.resolve(true);
      try {
        readFileSync(p);
        return Promise.resolve(p.startsWith(LISTS));
      } catch {
        return Promise.resolve(false);
      }
    },
    listDir: () => Promise.resolve([]),
    out: (t: string) => {
      io.stdout += t;
    },
    err: (t: string) => {
      io.stderr += t;
    },
    listsDir: LISTS,
    distDir: null,
    nodeVersion: 'v22.0.0',
    now: () => Date.UTC(2026, 11, 17),
  };
  return io;
}

const LIST = [
  '! Title: Test list',
  '||ads.test^',
  '@@||ads.test/ok/',
  '/banner[0-9]+/',
  '||x.test^$nonsense',
  'example.com##.ad',
].join('\n');

describe('noad CLI', () => {
  it('help, version and usage errors', async () => {
    const io = memIo();
    expect(await run(['help'], io)).toBe(0);
    expect(io.stdout).toContain('test-url');
    expect(await run(['--version'], io)).toBe(0);
    expect(await run(['frobnicate'], io)).toBe(2);
    expect(io.stderr).toContain('Unknown command');
    expect(await run(['validate', '--bogus'], memIo())).toBe(2);
  });

  it('validate reports problems by line and what Chromium Standard leaves out', async () => {
    const io = memIo({ 'l.txt': LIST });
    expect(await run(['validate', 'l.txt', '--json'], io)).toBe(0);
    const r = JSON.parse(io.stdout) as {
      files: { network: number; problems: { line: number }[]; chromium: Record<string, number> }[];
    };
    expect(r.files[0]!.network).toBe(3);
    expect(r.files[0]!.problems.map((p) => p.line)).toContain(5);
    expect(Object.keys(r.files[0]!.chromium).length).toBeGreaterThan(0); // the regex is not checked
  });

  it('inspect counts rule kinds', async () => {
    const io = memIo({ 'l.txt': LIST });
    expect(await run(['inspect', 'l.txt', '--json'], io)).toBe(0);
    const r = JSON.parse(io.stdout) as {
      metadata: { title: string };
      network: Record<string, number>;
      cosmetic: { total: number };
    };
    expect(r.metadata.title).toBe('Test list');
    expect(r.network).toMatchObject({ total: 3, exception: 1, regex: 1 });
    expect(r.cosmetic.total).toBe(1);
  });

  it('compile writes rulesets with the build limits', async () => {
    const io = memIo({ 'l.txt': LIST });
    expect(await run(['compile', 'l.txt', '--out', 'out', '--json'], io)).toBe(0);
    const rules = JSON.parse(io.files.get('out/l.json')!) as { action: { type: string } }[];
    expect(rules.map((r) => r.action.type).sort()).toEqual(['allow', 'block']);
  });

  it('test-url explains the decision for each build, with draft rules', async () => {
    const io = memIo({ 'l.txt': LIST });
    expect(
      await run(
        ['test-url', 'https://ads.test/x.js', '--initiator', 'https://news.test/', '--list', 'l.txt'],
        io,
      ),
    ).toBe(0);
    expect(io.stdout).toContain('Firefox: BLOCK');
    expect(io.stdout).toContain('Chromium Standard: BLOCK');
    expect(io.stdout).toContain('decided by ||ads.test^');

    const d = memIo({ 'l.txt': LIST });
    await run(
      [
        'test-url',
        'https://ads.test/x.js',
        '--initiator',
        'https://news.test/',
        '--list',
        'l.txt',
        '--rule',
        '@@||ads.test^',
        '--json',
      ],
      d,
    );
    const r = JSON.parse(d.stdout) as {
      engine: { firefox: { action: string; rule: { tier: string } } };
      chromium: { action: string };
    };
    expect(r.engine.firefox).toMatchObject({ action: 'allow', rule: { tier: 'user-exception' } });
    expect(r.chromium.action).toBe('allow');
    expect(await run(['test-url', 'ftp://x'], memIo())).toBe(2);
  }, 30_000); // builds the engine for every target (about 4 s alone)

  it('test-url --corpus answers one JSON line per request', async () => {
    const corpus = [
      { url: 'https://ads.test/a', type: 'script', initiator: 'https://n.test/' },
      { url: 'https://ok.test/a', type: 'image', initiator: 'https://n.test/' },
    ];
    const io = memIo({ 'l.txt': LIST, 'c.jsonl': corpus.map((c) => JSON.stringify(c)).join('\n') });
    expect(await run(['test-url', '--corpus', 'c.jsonl', '--list', 'l.txt'], io)).toBe(0);
    const lines = io.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, { action: string }>);
    expect(lines.map((l) => l['firefox']!.action)).toEqual(['block', 'none']);
    expect(lines.map((l) => l['chromium-standard']!.action)).toEqual(['block', 'none']);
  });

  it('test-url uses the bundled lists of a mode by default', async () => {
    const io = memIo();
    expect(
      await run(
        [
          'test-url',
          'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
          '--initiator',
          'https://news.test/',
          '--target',
          'firefox',
          '--json',
        ],
        io,
      ),
    ).toBe(0);
    const r = JSON.parse(io.stdout) as { lists: string; engine: { firefox: { action: string } } };
    expect(r.lists).toBe('medium mode');
    expect(['block', 'redirect']).toContain(r.engine.firefox.action);
  }, 30_000);

  it('imports a uBlock Origin backup into a NoAd backup, then exports and re-imports it unchanged', async () => {
    const ubo = readFileSync(`${repo}tests/fixtures/backups/ublock-origin.json`, 'utf8');
    const io = memIo({ 'ubo.json': ubo });
    expect(await run(['import', 'ubo.json', '--out', 'noad.json'], io)).toBe(0);
    expect(io.stdout).toContain('uBlock Origin backup');
    const noad = io.files.get('noad.json')!;

    // The NoAd backup reads back; "everything" re-exported is the same file.
    const again = memIo({ 'noad.json': noad });
    expect(await run(['import', 'noad.json', '--json'], again)).toBe(0);
    const report = JSON.parse(again.stdout) as {
      kind: string;
      mode: string;
      pausedSites: number;
      missingText: string[];
    };
    expect(report).toMatchObject({ kind: 'noad-backup', mode: 'strong', pausedSites: 3, missingText: [] });
    const exp = memIo({ 'noad.json': noad });
    expect(await run(['export', 'noad.json', '--part', 'everything'], exp)).toBe(0);
    expect(JSON.parse(exp.stdout)).toEqual(JSON.parse(noad));

    // Parts.
    const allow = memIo({ 'noad.json': noad });
    await run(['export', 'noad.json', '--part', 'allowlist', '--format', 'text'], allow);
    expect(allow.stdout.split('\n').filter((l) => l && !l.startsWith('!'))).toEqual([
      'bank.example',
      'news.example',
      'shop.example',
    ]);
    const lists = memIo({ 'noad.json': noad });
    await run(['export', 'noad.json', '--part', 'lists', '--format', 'text'], lists);
    expect(lists.stdout).toContain('https://example.org/my-list.txt');
    expect(
      await run(
        ['export', 'noad.json', '--part', 'profiles', '--format', 'text'],
        memIo({ 'noad.json': noad }),
      ),
    ).toBe(2);
  });

  it('diagnose checks the lists and the DNR budgets', async () => {
    const io = memIo();
    const code = await run(['diagnose', '--json'], io);
    const r = JSON.parse(io.stdout) as {
      checks: { area: string; status: string }[];
      engine: { rules: number };
    };
    expect(r.engine.rules).toBeGreaterThan(50_000);
    expect(r.checks.some((c) => c.area === 'dnr')).toBe(true);
    expect(code).toBe(r.checks.some((c) => c.status === 'problem') ? 1 : 0);
  }, 60_000);

  it('extras: adds a domain to a NoAd list and its bundled copy, lists and checks the lists', async () => {
    const io = memIo();
    const filters = `${LISTS}/../../../filters`;
    expect(await run(['extras', 'check'], io)).toBe(0);
    expect(io.stdout).toContain('NoAd lists: no problems.');

    expect(
      await run(['extras', 'add', 'Pop.Example', '--kind', 'ads', '--why', 'Pop-under network.'], io),
    ).toBe(0);
    expect(io.stdout).toContain('Added pop.example to noad-ads.txt');
    const written = io.files.get(`${filters}/noad-ads.txt`)!;
    expect(written).toContain(
      '! pop.example · Pop-under network. Seen 2026-12-17.\n||pop.example^\n||pop.example^$popup',
    );
    expect(written).toContain('! Version: 2026.12.17.1');
    expect(written.indexOf('pop.example')).toBeLessThan(written.indexOf('clickadu.tech'));
    expect(io.files.get(`${LISTS}/noad-ads.txt`)).toBe(written);
    const lock = JSON.parse(io.files.get(`${LISTS}/lists.lock.json`)!) as { id: string; fetchedAt: string }[];
    expect(lock.find((l) => l.id === 'noad-ads')?.fetchedAt).toBe('2026-12-17T00:00:00.000Z');
    expect(await run(['extras', 'check'], io)).toBe(0);

    const listed = memIo();
    expect(await run(['extras', 'list', '--kind', 'ads', '--json'], listed)).toBe(0);
    const out = JSON.parse(listed.stdout) as { entries: { domain: string }[] }[];
    // The real list on disk: it has its own entries, not the one added in memory above.
    const domains = out[0]!.entries.map((e) => e.domain);
    expect(domains).toContain('clickadu.tech');
    expect(domains).not.toContain('pop.example');

    // Usage errors: a listed domain, no kind, no reason, a bad kind.
    expect(await run(['extras', 'add', 'pop.example', '--kind', 'ads', '--why', 'x'], io)).toBe(2);
    expect(io.stderr).toContain('already in noad-ads.txt');
    expect(await run(['extras', 'add', 'a.example', '--why', 'x'], io)).toBe(2);
    expect(await run(['extras', 'add', 'a.example', '--kind', 'ads'], io)).toBe(2);
    expect(await run(['extras', 'add', 'a.example', '--kind', 'popups', '--why', 'x'], io)).toBe(2);

    // A list that differs from its bundled copy fails the check.
    const drift = memIo({
      [`${filters}/noad-miners.txt`]: `${readFileSync(`${repo}filters/noad-miners.txt`, 'utf8')}\n! extra\n`,
    });
    expect(await run(['extras', 'check', '--kind', 'miners'], drift)).toBe(1);
    expect(drift.stdout).toContain('the bundled copy differs');
  });
});
