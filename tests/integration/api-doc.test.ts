/**
 * docs/API.md lists every message-API method with the senders allowed to
 * call it and its parameters. This keeps that table equal to rpc.ts.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { RPC_METHODS } from '../../packages/shared-types/src/rpc.ts';

const LETTER = { 'extension-page': 'E', 'content-script': 'C', 'embedded-page': 'F' } as const;

it('docs/API.md lists every RPC method with its senders and parameters', () => {
  const doc = readFileSync(new URL('../../docs/API.md', import.meta.url), 'utf8');
  const rows = new Map<string, [string, string]>();
  for (const m of doc.matchAll(/^\| `([a-zA-Z]+\.[a-zA-Z]+)` \| ([ECF]+) \| (.+?) \|$/gm)) {
    rows.set(m[1]!, [m[2]!, m[3]!]);
  }
  const expected = new Map<string, [string, string]>();
  for (const [method, spec] of Object.entries(RPC_METHODS)) {
    const senders = (spec.allowedFrom as readonly (keyof typeof LETTER)[]).map((k) => LETTER[k]).join('');
    const schema = spec.params as { type: string; entries?: Record<string, unknown> };
    const keys = schema.entries ? Object.keys(schema.entries).join(', ') : '';
    expected.set(method, [senders, keys === '' ? '—' : keys]);
  }
  expect(Object.fromEntries(rows)).toEqual(Object.fromEntries(expected));
});
