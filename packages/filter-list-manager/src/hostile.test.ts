/**
 * Hostile input: list servers and list files are untrusted (SECURITY.md).
 * Each case is something a compromised or malicious list source could send.
 */
import { CustomListSchema, ListIdSchema } from '@noad/shared-types';
import { MemoryBlobStore } from '@noad/storage';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { fetchList } from './fetch.ts';
import { analyzeList, checkGates } from './gates.ts';
import { includeUrl, resolveIncludes } from './includes.ts';
import { ListManager, ListManagerError, type ListSource, nextCheckDelay } from './manager.ts';
import { ListStore, sha256Hex } from './store.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BUNDLED = `! Title: Bundled\n${Array.from({ length: 200 }, (_, i) => `||ad${i}.example^`).join('\n')}\n`;

function manager(fetchImpl: (req: Request) => Response | Promise<Response>) {
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(fetchImpl(new Request(input, init))),
  );
  const activate = vi.fn(() => Promise.resolve());
  const m = new ListManager({
    store: new ListStore(new MemoryBlobStore()),
    fetch,
    loadBundled: () => Promise.resolve(BUNDLED),
    bundledSha: () => sha256Hex(BUNDLED),
    activate,
    now: () => 1_000_000,
  });
  return { m, fetch, activate };
}

const plain = (body: string) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } });

/** A response that claims to come from `url` (what fetch reports after redirects). */
function from(url: string, res: Response): Response {
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

describe('hostile list servers', () => {
  const source: ListSource = { id: 'easylist', url: 'https://l.example/f/list.txt', bundled: true };

  it('refuses a redirect to plain HTTP', async () => {
    const { m, activate } = manager(() => from('http://l.example/f/list.txt', plain(BUNDLED)));
    const r = await m.update(source, { force: true });
    expect(r.outcome).toBe('failed');
    expect(r.problems[0]?.code).toBe('insecure-url');
    expect(activate).not.toHaveBeenCalled();
  });

  it('never sends cookies or other credentials', async () => {
    const { m, fetch } = manager(() => plain(BUNDLED));
    await m.update(source, { force: true });
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.credentials).toBe('omit');
  });

  it('stops include loops and fetches each file once', async () => {
    const files: Record<string, string> = {
      'https://l.example/f/list.txt': `${BUNDLED}!#include a.txt\n`,
      'https://l.example/f/a.txt': '||a.example^\n!#include b.txt\n',
      'https://l.example/f/b.txt': '||b.example^\n!#include a.txt\n!#include list.txt\n',
    };
    const { m, fetch } = manager((req) => {
      const f = files[req.url];
      return f === undefined ? new Response('', { status: 404 }) : plain(f);
    });
    const r = await m.update(source, { force: true });
    expect(r.outcome).toBe('updated');
    expect(fetch.mock.calls.map((c) => new Request(c[0]).url)).toEqual([
      'https://l.example/f/list.txt',
      'https://l.example/f/a.txt',
      'https://l.example/f/b.txt',
    ]);
  });

  it('does not let includes escape the list directory, however the path is spelled', () => {
    const base = 'https://l.example/f/list.txt';
    for (const target of [
      '%2e%2e/x.txt',
      '..%2fx.txt',
      'sub/../../x.txt',
      '..\\x.txt',
      'sub\\..\\..\\x.txt',
      'https:x.txt',
      'vbscript:alert(1)',
      'file:///etc/passwd',
      '․․/x.txt',
      'a.txt?x=../../y',
      'a.txt#../../y',
    ]) {
      expect(includeUrl(base, target), target).toBeNull();
    }
  });

  it('cannot use includes to exceed the size cap', async () => {
    const big = 'x'.repeat(600);
    const load = vi.fn(() => Promise.resolve(`${big}\n!#include b.txt`));
    await expect(
      resolveIncludes('https://l.example/f/list.txt', '!#include a.txt\n', load, 1000),
    ).rejects.toThrow(RangeError);
  });

  it('caps a response whose length header lies', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(64 * 1024).fill(0x61));
      },
    });
    const fetch = () =>
      Promise.resolve(
        new Response(body, { headers: { 'content-type': 'text/plain', 'content-length': '10' } }),
      );
    await expect(
      fetchList('https://l.example/x.txt', {
        fetch,
        maxBytes: 1 << 20,
        timeoutMs: 5000,
      }),
    ).rejects.toMatchObject({ code: 'too-large' });
  });

  it('cannot schedule checks too often or never', () => {
    for (const [header, expected] of [
      ['! Expires: 1 hours', 12 * HOUR],
      ['! Expires: 0 hours', 4 * DAY],
      ['! Expires: -5 days', 4 * DAY],
      ['! Expires: 99999999 days', 14 * DAY],
      ['! Expires: 1e309 days', 4 * DAY],
      ['! Expires: soon', 4 * DAY],
    ] as const) {
      const ms = analyzeList('t', `${header}\n||a^`).metadata.expiresMs;
      expect(nextCheckDelay(ms ?? null, 0), header).toBe(expected);
    }
  });
});

describe('hostile list content', () => {
  const source: ListSource = { id: 'custom-x', url: null, bundled: false };

  it('rejects binary, HTML and JSON files at import', async () => {
    const { m } = manager(() => plain(''));
    for (const [text, reason] of [
      ['||a^\n\u0000\u0000', 'binary'],
      ['<!DOCTYPE html><script>alert(1)</script>', 'html'],
      ['{"rules": []}', 'json'],
      ['   \n\n', 'empty'],
    ] as const) {
      await expect(m.importText(source, text)).rejects.toEqual(
        expect.objectContaining({ code: `not-a-list-${reason}` }),
      );
    }
    await expect(m.importText(source, '\u0000')).rejects.toBeInstanceOf(ListManagerError);
  });

  it('never fetches includes named in an imported file', async () => {
    const { m, fetch } = manager(() => plain('||evil^'));
    const r = await m.importText(
      source,
      '||a.example^\n!#include https://evil.example/x.txt\n!#include b.txt\n',
    );
    expect(r.outcome).toBe('updated');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('survives pathological lines quickly', () => {
    const lines = [
      `||${'a'.repeat(2_000_000)}^`,
      `/${'(a+)+'.repeat(1000)}$/`,
      `${'##'.repeat(10_000)}div`,
      `example.com##${'div > '.repeat(20_000)}span`,
      `||a^$${'domain=x.com|'.repeat(20_000)}`,
      '#'.repeat(1_000_000),
      '||a^$redirect=../../../../etc/passwd',
      '||a^$csp=script-src *',
      'example.com##+js(eval, alert(1))',
      'example.com#%#window.x=1',
    ];
    const start = performance.now();
    const a = analyzeList('t', `! Title: t\n${lines.join('\n')}\n`);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(a.lines).toBeGreaterThanOrEqual(lines.length);
  });

  it('flags a list padded with junk to slip under the shrink gate', () => {
    const junk = `${'||a^$unknownoption\n'.repeat(500)}||real.example^\n`;
    const codes = checkGates(analyzeList('t', junk), { rules: 200 }).map((f) => f.code);
    expect(codes).toContain('mostly-invalid');
  });
});

describe('hostile identifiers', () => {
  it('rejects list ids that could reach object prototypes or storage keys', () => {
    for (const id of ['__proto__', '../meta', 'a/b', 'A', '', 'x'.repeat(65), 'list\u0000']) {
      expect(v.safeParse(ListIdSchema, id).success, id).toBe(false);
    }
  });

  it('rejects list URLs with credentials, other schemes or remote plain HTTP', () => {
    for (const url of [
      'https://user:pass@l.example/x.txt',
      'http://l.example/x.txt',
      'http://127.0.0.1.evil.example/x.txt',
      'http://localhost.evil.example/x.txt',
      'ftp://l.example/x.txt',
      'file:///etc/hosts',
      'data:text/plain,||a^',
    ]) {
      const ok = v.safeParse(CustomListSchema, {
        id: 'custom-a',
        title: 't',
        url,
        enabled: true,
        addedAt: 1,
      }).success;
      expect(ok, url).toBe(false);
    }
  });
});
