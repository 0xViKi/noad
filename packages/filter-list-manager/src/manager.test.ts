import { MemoryBlobStore } from '@noad/storage';
import { describe, expect, it, vi } from 'vitest';
import { ListFetchError, fetchList, isAllowedListUrl } from './fetch.ts';
import { analyzeList, checkGates } from './gates.ts';
import { includeUrl, resolveIncludes } from './includes.ts';
import { ListManager, type ListSource, nextCheckDelay } from './manager.ts';
import { sniffListText } from './sniff.ts';
import { ListStore, sha256Hex } from './store.ts';

const HOUR = 3_600_000;

function list(n: number, extra = ''): string {
  const lines = ['! Title: Test list'];
  for (let i = 0; i < n; i++) lines.push(`||ad${i}.example^`);
  return `${lines.join('\n')}\n${extra}`;
}

type Route = (req: Request) => Response | Promise<Response>;

/** A fetch over a route table; records the requests it saw. */
function fakeFetch(routes: Record<string, Route>) {
  const seen: Request[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    seen.push(req);
    const route = routes[req.url];
    if (!route) return new Response('missing', { status: 404 });
    return route(req);
  });
  return { fetch: fn as unknown as typeof fetch, seen };
}

const text =
  (body: string, headers: Record<string, string> = {}) =>
  () =>
    new Response(body, { status: 200, headers: { 'content-type': 'text/plain', ...headers } });

describe('fetchList', () => {
  const opts = (f: typeof fetch) => ({ fetch: f, maxBytes: 1000, timeoutMs: 200 });

  it('accepts HTTPS and loopback HTTP only', () => {
    expect(isAllowedListUrl('https://lists.example/a.txt')).toBe(true);
    expect(isAllowedListUrl('http://127.0.0.1:8080/a.txt')).toBe(true);
    expect(isAllowedListUrl('http://localhost/a.txt')).toBe(true);
    expect(isAllowedListUrl('http://lists.example/a.txt')).toBe(false);
    expect(isAllowedListUrl('ftp://lists.example/a.txt')).toBe(false);
    expect(isAllowedListUrl('https://user:pw@lists.example/a.txt')).toBe(false);
    expect(isAllowedListUrl('data:text/plain,||a^')).toBe(false);
  });

  it('rejects insecure URLs before any request', async () => {
    const { fetch, seen } = fakeFetch({});
    await expect(fetchList('http://lists.example/a.txt', opts(fetch))).rejects.toMatchObject({
      code: 'insecure-url',
    });
    expect(seen).toHaveLength(0);
  });

  it('sends validators and reports 304', async () => {
    const { fetch, seen } = fakeFetch({
      'https://l.example/a.txt': () => new Response(null, { status: 304 }),
    });
    const r = await fetchList('https://l.example/a.txt', { ...opts(fetch), etag: '"v1"', lastModified: 'x' });
    expect(r.status).toBe('not-modified');
    expect(seen[0]?.headers.get('if-none-match')).toBe('"v1"');
    expect(seen[0]?.headers.get('if-modified-since')).toBe('x');
    expect(seen[0]?.credentials).toBe('omit');
  });

  it('enforces the size cap from the header and from the stream', async () => {
    const big = 'a'.repeat(1001);
    const { fetch } = fakeFetch({
      'https://l.example/declared': text('x', { 'content-length': '5000' }),
      'https://l.example/streamed': () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode(big));
              c.close();
            },
          }),
        ),
    });
    await expect(fetchList('https://l.example/declared', opts(fetch))).rejects.toMatchObject({
      code: 'too-large',
    });
    await expect(fetchList('https://l.example/streamed', opts(fetch))).rejects.toMatchObject({
      code: 'too-large',
    });
  });

  it('rejects HTML, bad status and invalid UTF-8', async () => {
    const { fetch } = fakeFetch({
      'https://l.example/html': text('<html>', { 'content-type': 'text/html; charset=utf-8' }),
      'https://l.example/gone': () => new Response('', { status: 410 }),
      'https://l.example/latin1': () => new Response(new Uint8Array([0x61, 0xff, 0xfe, 0x62])),
    });
    await expect(fetchList('https://l.example/html', opts(fetch))).rejects.toMatchObject({
      code: 'not-text',
    });
    await expect(fetchList('https://l.example/gone', opts(fetch))).rejects.toMatchObject({
      code: 'http-status',
    });
    await expect(fetchList('https://l.example/latin1', opts(fetch))).rejects.toMatchObject({
      code: 'bad-encoding',
    });
  });

  it('times out', async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    await expect(
      fetchList('https://l.example/a', { fetch: hang, maxBytes: 10, timeoutMs: 20 }),
    ).rejects.toMatchObject({
      code: 'timeout',
    });
  });
});

describe('sniffListText', () => {
  it('tells lists from other documents', () => {
    expect(sniffListText('[Adblock Plus 2.0]\n||a^').ok).toBe(true);
    expect(sniffListText('0.0.0.0 ads.example').ok).toBe(true);
    expect(sniffListText('  \n<!DOCTYPE html><title>404').reason).toBe('html');
    expect(sniffListText('{"error":"rate limited"}').reason).toBe('json');
    expect(sniffListText('||a^\n\u0000\u0001').reason).toBe('binary');
    expect(sniffListText(' \n\n').reason).toBe('empty');
  });
});

describe('includes', () => {
  it('allows the same directory and below, on the same origin only', () => {
    const base = 'https://l.example/filters/main.txt';
    expect(includeUrl(base, 'part.txt')).toBe('https://l.example/filters/part.txt');
    expect(includeUrl(base, 'sub/part.txt')).toBe('https://l.example/filters/sub/part.txt');
    expect(includeUrl(base, '../secret.txt')).toBeNull();
    expect(includeUrl(base, '/abs.txt')).toBeNull();
    expect(includeUrl(base, 'https://evil.example/x.txt')).toBeNull();
    expect(includeUrl(base, '//evil.example/x.txt')).toBeNull();
    expect(includeUrl(base, './x.txt')).toBeNull();
  });

  it('inlines two levels deep and caps the total size', async () => {
    const files: Record<string, string> = {
      'https://l.example/f/a.txt': '||a^\n!#include b.txt',
      'https://l.example/f/b.txt': '||b^\n!#include c.txt',
      'https://l.example/f/c.txt': '||c^\n!#include d.txt',
    };
    const load = (u: string) => Promise.resolve(files[u] ?? '');
    const r = await resolveIncludes(
      'https://l.example/f/main.txt',
      '!#include a.txt\n!#include ../x.txt',
      load,
      1e6,
    );
    expect(r.urls).toEqual(['https://l.example/f/a.txt', 'https://l.example/f/b.txt']);
    expect(r.text).toContain('||b^');
    expect(r.text).toContain('!#include c.txt'); // third level left as is
    expect(r.text).toContain('!#include ../x.txt');
    await expect(
      resolveIncludes('https://l.example/f/main.txt', '!#include a.txt', load, 10),
    ).rejects.toThrow(RangeError);
  });
});

describe('gates', () => {
  it('flags empty, mostly invalid, shrinking and growing lists', () => {
    const codes = (t: string, prev: number | null) =>
      checkGates(analyzeList('t', t), prev === null ? null : { rules: prev }).map((f) => f.code);
    expect(codes(list(200), 200)).toEqual([]);
    expect(codes('! only comments\n', null)).toEqual(['no-rules']);
    expect(codes(`${list(5)}${'##\n'.repeat(5)}${'||a^$unknownoption\n'.repeat(40)}`, null)).toContain(
      'mostly-invalid',
    );
    expect(codes(list(90), 200)).toEqual(['shrank']);
    expect(codes(list(1000), 200)).toEqual(['grew']);
    expect(codes(list(10), 50)).toEqual([]); // too small a base to judge change
  });

  it('reads the update interval', () => {
    expect(analyzeList('t', '! Expires: 2 days\n||a^').metadata.expiresMs).toBe(2 * 24 * HOUR);
    expect(nextCheckDelay(HOUR, 0)).toBe(12 * HOUR); // clamped up
    expect(nextCheckDelay(null, 0)).toBe(4 * 24 * HOUR);
    expect(nextCheckDelay(null, 1)).toBe(HOUR);
    expect(nextCheckDelay(null, 3)).toBe(4 * HOUR);
    expect(nextCheckDelay(null, 20)).toBe(24 * HOUR);
  });
});

describe('ListManager', () => {
  const URL_A = 'https://l.example/a.txt';
  const source: ListSource = { id: 'easylist', url: URL_A, bundled: true };
  const BUNDLED = list(200);

  function setup(
    routes: Record<string, Route>,
    activate: ReturnType<typeof vi.fn<(ids: string[]) => Promise<void>>> = vi.fn(() => Promise.resolve()),
  ) {
    let now = 1_000_000;
    const blobs = new MemoryBlobStore();
    const store = new ListStore(blobs);
    const { fetch, seen } = fakeFetch(routes);
    const m = new ListManager({
      store,
      fetch,
      loadBundled: () => Promise.resolve(BUNDLED),
      bundledSha: () => sha256Hex(BUNDLED),
      activate,
      now: () => now,
    });
    return { m, store, blobs, seen, activate, tick: (ms: number) => (now += ms), now: () => now };
  }

  it('uses the bundled snapshot until a download is activated', async () => {
    let body = list(210);
    const s = setup({ [URL_A]: () => text(body, { etag: '"e1"' })() });
    expect(await s.m.activeText(source)).toBe(BUNDLED);
    const r = await s.m.update(source);
    expect(r.outcome).toBe('updated');
    expect(s.activate).toHaveBeenCalledWith(['easylist']);
    expect(await s.m.activeText(source)).toBe(body);
    expect(await s.m.activeSha(source)).toBe(await sha256Hex(body));
    const st = await s.m.state('easylist');
    expect(st.etag).toBe('"e1"');
    expect(st.nextCheckAt).toBe(s.now() + 4 * 24 * HOUR);

    // Same content again: nothing to activate.
    expect((await s.m.update(source)).outcome).toBe('unchanged');
    expect(s.activate).toHaveBeenCalledTimes(1);
    body = list(211);
    expect((await s.m.update(source)).outcome).toBe('updated');
  });

  it('keeps the version in use when a download fails, with backoff', async () => {
    const s = setup({ [URL_A]: () => new Response('', { status: 503 }) });
    const r = await s.m.update(source);
    expect(r.outcome).toBe('failed');
    expect(r.problems[0]?.code).toBe('http-status');
    let st = await s.m.state('easylist');
    expect(st.failures).toBe(1);
    expect(st.nextCheckAt).toBe(s.now() + HOUR);
    await s.m.update(source);
    st = await s.m.state('easylist');
    expect(st.nextCheckAt).toBe(s.now() + 2 * HOUR);
    expect(await s.m.activeText(source)).toBe(BUNDLED);
    expect(s.activate).not.toHaveBeenCalled();
  });

  it('rejects a web page served instead of the list', async () => {
    const s = setup({ [URL_A]: text('<!doctype html><p>Rate limited') });
    const r = await s.m.update(source);
    expect(r.outcome).toBe('failed');
    expect(r.problems[0]?.code).toBe('not-a-list-html');
    expect(await s.m.activeText(source)).toBe(BUNDLED);
  });

  it('holds a list that fails a gate until the user accepts it', async () => {
    const s = setup({ [URL_A]: text(list(20)) });
    const r = await s.m.update(source);
    expect(r.outcome).toBe('held');
    expect(r.problems.map((p) => p.code)).toEqual(['shrank']);
    expect(await s.m.activeText(source)).toBe(BUNDLED);
    expect((await s.m.state('easylist')).held?.rules).toBe(20);
    const accepted = await s.m.acceptHeld(source);
    expect(accepted.outcome).toBe('updated');
    expect(await s.m.activeText(source)).toBe(list(20));
    expect((await s.m.state('easylist')).held).toBeNull();
  });

  it('rolls back automatically when activation fails', async () => {
    const activate = vi.fn<(ids: string[]) => Promise<void>>(() => Promise.resolve());
    const s = setup({ [URL_A]: text(list(220)) }, activate);
    activate.mockRejectedValueOnce(new Error('engine build failed'));
    const r = await s.m.update(source);
    expect(r.outcome).toBe('activation-failed');
    expect(activate).toHaveBeenCalledTimes(2); // new version, then the old one again
    expect(await s.m.activeText(source)).toBe(BUNDLED);
    expect((await s.m.state('easylist')).lastError?.code).toBe('activation-failed');
  });

  it('rolls back on request and does not reactivate the version it left', async () => {
    let body = list(205);
    const s = setup({ [URL_A]: () => text(body)() });
    await s.m.update(source);
    body = list(206);
    await s.m.update(source);
    expect(await s.m.activeText(source)).toBe(list(206));

    await s.m.rollback(source);
    expect(await s.m.activeText(source)).toBe(list(205));
    expect((await s.m.update(source)).outcome).toBe('skipped'); // 206 is served again
    expect(await s.m.activeText(source)).toBe(list(205));

    await s.m.rollback(source);
    expect(await s.m.activeText(source)).toBe(BUNDLED);
    await expect(s.m.rollback(source)).rejects.toMatchObject({ code: 'no-older-version' });

    body = list(207); // a new upstream version is used again
    expect((await s.m.update(source)).outcome).toBe('updated');
  });

  it('keeps three versions and deletes older texts', async () => {
    let n = 200;
    const s = setup({ [URL_A]: () => text(list(n))() });
    for (let i = 0; i < 5; i++) {
      n += 1;
      await s.m.update(source);
    }
    const st = await s.m.state('easylist');
    expect(st.versions.map((x) => x.rules)).toEqual([205, 204, 203]);
    expect((await s.blobs.keys('list/easylist/text/')).length).toBe(3);
  });

  it('imports a local file as a custom list', async () => {
    const s = setup({});
    const custom: ListSource = { id: 'custom-1', url: null, bundled: false };
    await expect(s.m.activeText(custom)).rejects.toMatchObject({ code: 'no-version' });
    const r = await s.m.importText(custom, '\uFEFF||tracker.example^\r\n||ads.example^   \n\n');
    expect(r.outcome).toBe('updated');
    expect(await s.m.activeText(custom)).toBe('||tracker.example^\r\n||ads.example^\n');
    await expect(s.m.update(custom)).rejects.toMatchObject({ code: 'no-url' });
    await expect(s.m.rollback(custom)).rejects.toMatchObject({ code: 'no-older-version' });
    await s.m.remove('custom-1');
    expect(await s.blobs.keys('list/custom-1/')).toEqual([]);
  });

  it('checks only lists that are due, following their Expires header', async () => {
    const URL_B = 'https://l.example/b.txt';
    const s = setup({
      [URL_A]: text(`! Expires: 1 days\n${list(201)}`),
      [URL_B]: text(list(201)),
    });
    const b: ListSource = { id: 'easyprivacy', url: URL_B, bundled: true };
    expect((await s.m.updateDue([source, b])).map((r) => r.outcome)).toEqual(['updated', 'updated']);
    expect(await s.m.updateDue([source, b])).toEqual([]);
    s.tick(25 * HOUR);
    expect((await s.m.updateDue([source, b])).map((r) => r.id)).toEqual(['easylist']);
  });

  it('treats unreadable state as a fresh start', async () => {
    const s = setup({});
    await s.blobs.put(
      'list/easylist/meta',
      new TextEncoder().encode('{"id":"easylist","active":"x"}').buffer,
    );
    expect((await s.m.state('easylist')).active).toBeNull();
    expect(await s.m.activeText(source)).toBe(BUNDLED);
  });

  it('runs operations one at a time', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const activate = vi.fn<(ids: string[]) => Promise<void>>(() => gate);
    const s = setup({ [URL_A]: text(list(230)) }, activate);
    const first = s.m.update(source);
    const second = s.m.update(source);
    await new Promise((r) => setTimeout(r, 10));
    expect(activate).toHaveBeenCalledTimes(1);
    release();
    expect((await first).outcome).toBe('updated');
    expect((await second).outcome).toBe('unchanged');
  });
});

describe('ListFetchError', () => {
  it('carries a code', () => {
    expect(new ListFetchError('timeout', 'x').code).toBe('timeout');
  });
});
