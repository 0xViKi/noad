import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { type BlobStore, IdbBlobStore, MemoryBlobStore } from './blob-store.ts';

beforeAll(() => {
  // IdbBlobStore reads IDBKeyRange from the global scope, as in a browser.
  (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange ??= IDBKeyRange;
});

const bytes = (...xs: number[]) => Uint8Array.from(xs).buffer;

describe.each([
  ['memory', () => new MemoryBlobStore()],
  ['IndexedDB', () => new IdbBlobStore({ factory: new IDBFactory() })],
] as [string, () => BlobStore][])('%s blob store', (_, make) => {
  it('stores, lists by prefix and deletes', async () => {
    const s = make();
    expect(await s.get('a')).toBeUndefined();
    await s.put('seg/a', bytes(1, 2, 3));
    await s.put('seg/b', bytes(4));
    await s.put('list/a', bytes(5));
    expect(new Uint8Array((await s.get('seg/a'))!)).toEqual(Uint8Array.of(1, 2, 3));
    expect((await s.keys('seg/')).sort()).toEqual(['seg/a', 'seg/b']);
    expect((await s.keys()).length).toBe(3);
    await s.delete('seg/a');
    expect(await s.get('seg/a')).toBeUndefined();
    await s.put('seg/b', bytes(9, 9));
    expect(new Uint8Array((await s.get('seg/b'))!)).toEqual(Uint8Array.of(9, 9));
  });
});

describe('IdbBlobStore', () => {
  it('persists across instances on the same database', async () => {
    const factory = new IDBFactory();
    await new IdbBlobStore({ factory }).put('k', bytes(7));
    expect(new Uint8Array((await new IdbBlobStore({ factory }).get('k'))!)).toEqual(Uint8Array.of(7));
  });
});
