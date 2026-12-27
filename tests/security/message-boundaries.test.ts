/**
 * Security: message-passing boundaries (brief §26.5).
 *
 * Every RPC method is checked against every kind of sender. A content script
 * runs inside a web page and is treated as possibly compromised; another
 * extension and a web page are never trusted. The lists of methods open to
 * content scripts and to framed extension pages are pinned here, so a change
 * that widens them fails this test and must be reviewed.
 */
import { describe, expect, it } from 'vitest';
import { dispatchRpc, type RpcHandlers } from '../../packages/browser-adapters/src/messaging.ts';
import { createFakeApi } from '../../packages/browser-adapters/src/testing.ts';
import type { MessageSender } from '../../packages/browser-adapters/src/api.ts';
import { RPC_METHODS, type RpcMethod } from '../../packages/shared-types/src/rpc.ts';

const api = createFakeApi({ id: 'noad-id' });
const ORIGIN = api.runtime.getURL('');

const SENDERS: Record<string, MessageSender> = {
  'extension page': { id: 'noad-id', url: `${ORIGIN}dashboard.html` },
  'content script (top frame)': {
    id: 'noad-id',
    url: 'https://evil.example/',
    tab: { id: 3, url: 'https://evil.example/' },
    frameId: 0,
  },
  'content script (sub-frame)': {
    id: 'noad-id',
    url: 'https://ads.example/frame',
    tab: { id: 3, url: 'https://evil.example/' },
    frameId: 5,
  },
  'extension page framed by a web page': {
    id: 'noad-id',
    url: `${ORIGIN}picker.html`,
    tab: { id: 3, url: 'https://evil.example/' },
    frameId: 5,
  },
  'another extension': { id: 'other-extension', url: 'chrome-extension://other-extension/page.html' },
  'another extension posing with our page URL': { id: 'other-extension', url: `${ORIGIN}dashboard.html` },
  'no id (web page via externally_connectable)': { url: 'https://evil.example/' },
  'our id, no tab, web URL': { id: 'noad-id', url: 'https://evil.example/' },
};

/** Methods each sender kind may call. Widening these needs a security review. */
const CONTENT_SCRIPT = [
  'cosmetic.generic',
  'cosmetic.page',
  'messages.notice',
  'page.recorders',
  'page.report',
  'password.check',
  'password.notice',
  'password.used',
  'picker.save',
  'picker.undo',
  'popups.notice',
  'reader.fonts',
  'reader.savePrefs',
  'system.ping',
  'zapper.undo',
  'zapper.zap',
];
/** NoAd frames none of its pages into web pages: a framed extension page gets nothing. */
const EMBEDDED_PAGE: string[] = [];

const methods = Object.keys(RPC_METHODS) as RpcMethod[];

/** Handlers that record calls and never succeed by accident. */
function recordingHandlers(calls: string[]): RpcHandlers {
  return new Proxy({} as RpcHandlers, {
    get: (_t, method: string) => () => {
      calls.push(method);
      return { ok: method };
    },
  });
}

const allowedFor = (ctx: string) =>
  methods.filter((m) => (RPC_METHODS[m].allowedFrom as readonly string[]).includes(ctx)).sort();

describe('RPC sender boundaries', () => {
  it('pins the methods open to content scripts and framed extension pages', () => {
    expect(allowedFor('content-script')).toEqual(CONTENT_SCRIPT);
    expect(allowedFor('embedded-page')).toEqual(EMBEDDED_PAGE);
    // Every method declares at least one sender kind.
    for (const m of methods) expect(RPC_METHODS[m].allowedFrom.length, m).toBeGreaterThan(0);
  });

  const cases: [string, readonly string[]][] = [
    ['content script (top frame)', CONTENT_SCRIPT],
    ['content script (sub-frame)', CONTENT_SCRIPT],
    ['extension page framed by a web page', EMBEDDED_PAGE],
    ['another extension', []],
    ['another extension posing with our page URL', []],
    ['no id (web page via externally_connectable)', []],
    ['our id, no tab, web URL', []],
  ];
  for (const [name, allowed] of cases) {
    it(`${name}: every other method is refused before its handler runs`, async () => {
      const calls: string[] = [];
      const handlers = recordingHandlers(calls);
      for (const method of methods) {
        if (allowed.includes(method)) continue;
        const res = await dispatchRpc(api, handlers, { noad: 1, method, params: undefined }, SENDERS[name]!);
        expect(res, `${name} → ${method}`).toMatchObject({ ok: false, error: { code: 'NOAD-R003' } });
      }
      expect(calls).toEqual([]);
    });
  }

  it('an extension page reaches the methods meant for it', async () => {
    const calls: string[] = [];
    const res = await dispatchRpc(
      api,
      recordingHandlers(calls),
      { noad: 1, method: 'config.get' },
      SENDERS['extension page']!,
    );
    expect(res).toEqual({ ok: true, result: { ok: 'config.get' } });
  });
});

describe('RPC envelopes and parameters', () => {
  const ext = SENDERS['extension page']!;
  it('refuses malformed envelopes and unknown or inherited method names', async () => {
    const calls: string[] = [];
    const handlers = recordingHandlers(calls);
    const bad: unknown[] = [
      null,
      'config.get',
      42,
      [],
      { method: 'config.get' },
      { noad: 2, method: 'config.get' },
      { noad: 1 },
      { noad: 1, method: 7 },
      { noad: 1, method: 'x'.repeat(10_000) },
      { noad: 1, method: '__proto__' },
      { noad: 1, method: 'constructor' },
      { noad: 1, method: 'toString' },
      { noad: 1, method: 'hasOwnProperty' },
      JSON.parse('{"noad":1,"method":"config.get","__proto__":{"polluted":1}}'),
    ];
    for (const raw of bad.slice(0, -1)) {
      const res = await dispatchRpc(api, handlers, raw, ext);
      expect(res, JSON.stringify(raw)?.slice(0, 60)).toMatchObject({ ok: false });
      expect(['NOAD-R001', 'NOAD-R002']).toContain((res as { error: { code: string } }).error.code);
    }
    expect(calls).toEqual([]);
    // A `__proto__` key in the JSON body does not reach Object.prototype.
    await dispatchRpc(api, handlers, bad.at(-1), ext);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('refuses extra or mistyped parameters for every method (strict schemas)', async () => {
    const calls: string[] = [];
    const handlers = recordingHandlers(calls);
    const owners: Record<string, MessageSender> = {
      'extension-page': ext,
      'content-script': SENDERS['content script (top frame)']!,
      'embedded-page': SENDERS['extension page framed by a web page']!,
    };
    for (const method of methods) {
      const sender = owners[RPC_METHODS[method].allowedFrom[0]]!;
      for (const params of [{ unexpected: true, __noad_injected: '<script>' }, 'string', 12, [1, 2]]) {
        const res = await dispatchRpc(api, handlers, { noad: 1, method, params }, sender);
        expect(res, `${method} ${JSON.stringify(params)}`).toMatchObject({
          ok: false,
          error: { code: 'NOAD-R002' },
        });
      }
    }
    expect(calls).toEqual([]);
  });

  it('returns only the error message from a failing handler, never a stack', async () => {
    const handlers = new Proxy({} as RpcHandlers, {
      get: () => () => {
        throw new Error('boom');
      },
    });
    const res = await dispatchRpc(api, handlers, { noad: 1, method: 'config.get' }, ext);
    expect(res).toEqual({ ok: false, error: { code: 'NOAD-R004', message: 'boom' } });
  });
});
