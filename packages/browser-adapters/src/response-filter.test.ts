import { describe, expect, it } from 'vitest';
import { type StreamFilter, parseContentType, planHtmlFilter } from './response-filter.ts';

function fakeFilter() {
  const written: Uint8Array[] = [];
  const f: StreamFilter & { closed: boolean; text(): string; bytes(): number[] } = {
    ondata: null,
    onstop: null,
    onerror: null,
    closed: false,
    write: (d) => void written.push(d instanceof Uint8Array ? d : new Uint8Array(d)),
    close: () => void (f.closed = true),
    disconnect: () => undefined,
    text: () => new TextDecoder().decode(Uint8Array.from(written.flatMap((w) => [...w]))),
    bytes: () => written.flatMap((w) => [...w]),
  };
  return f;
}
const send = (f: StreamFilter, ...parts: Uint8Array[]) => {
  for (const p of parts) f.ondata!({ data: p.slice().buffer });
  f.onstop!();
};
const enc = (s: string) => new TextEncoder().encode(s);
const html = (charset?: string) => [
  { name: 'Content-Type', value: `text/html${charset ? `; charset=${charset}` : ''}` },
];
const drop = (h: string) => (h.includes('AD') ? h.replace('AD', '') : null);

describe('planHtmlFilter', () => {
  it('reads Content-Type', () => {
    expect(parseContentType('Text/HTML; Charset="UTF-8"')).toEqual({ mime: 'text/html', charset: 'utf-8' });
    expect(parseContentType(undefined)).toEqual({ mime: '', charset: null });
  });

  it('filters UTF-8 across chunks, and keeps the bytes when nothing changes', () => {
    const p = planHtmlFilter(html('utf-8'), drop)!;
    expect(p.headers).toBeNull();
    const f = fakeFilter();
    p.attach(f);
    const b = enc('<p>é AD</p>');
    send(f, b.slice(0, 4), b.slice(4)); // é split across chunks
    expect(f.text()).toBe('<p>é </p>');
    expect(f.closed).toBe(true);

    const g = fakeFilter();
    planHtmlFilter(html(), drop)!.attach(g);
    send(g, enc('<p>fine</p>'));
    expect(g.text()).toBe('<p>fine</p>');
  });

  it('passes undeclared bytes that are not UTF-8 through untouched', () => {
    const f = fakeFilter();
    planHtmlFilter(html(), drop)!.attach(f);
    send(f, Uint8Array.from([0x41, 0x44, 0xe9])); // "ADé" in windows-1252
    expect(f.bytes()).toEqual([0x41, 0x44, 0xe9]);
  });

  it('decodes a declared legacy charset and writes UTF-8 with a new header', () => {
    const p = planHtmlFilter(html('windows-1252'), drop)!;
    expect(p.headers).toEqual([{ name: 'Content-Type', value: 'text/html; charset=utf-8' }]);
    const f = fakeFilter();
    p.attach(f);
    send(f, Uint8Array.from([0x41, 0x44, 0xe9]));
    expect(f.text()).toBe('é');
  });

  it('skips other types and unknown charsets; passes large documents and failing transforms through', () => {
    expect(planHtmlFilter([{ name: 'content-type', value: 'application/json' }], drop)).toBeNull();
    expect(planHtmlFilter(html('x-unknown-9'), drop)).toBeNull();

    const big = fakeFilter();
    planHtmlFilter(html('utf-8'), drop, undefined, 4)!.attach(big);
    send(big, enc('AD-'), enc('more'));
    expect(big.text()).toBe('AD-more');

    const errors: unknown[] = [];
    const bad = fakeFilter();
    planHtmlFilter(
      html('utf-8'),
      () => {
        throw new Error('x');
      },
      (e) => errors.push(e),
    )!.attach(bad);
    send(bad, enc('AD'));
    expect(bad.text()).toBe('AD');
    expect(errors).toHaveLength(1);
  });
});
