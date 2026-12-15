import type { StorageAreaLike } from './api.ts';

/** A minimal key/value store. Values must be structured-cloneable JSON-like data. */
export interface KeyValueArea {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
  /** Bytes used, or null if the browser can't report it (e.g. some Firefox areas). */
  bytesInUse(): Promise<number | null>;
}

export function browserStorageArea(area: StorageAreaLike): KeyValueArea {
  return {
    async get<T>(key: string) {
      const items = await area.get(key);
      return items[key] as T | undefined;
    },
    set: (key, value) => area.set({ [key]: value }),
    remove: (key) => area.remove(key),
    async keys() {
      return Object.keys(await area.get(null));
    },
    async bytesInUse() {
      if (typeof area.getBytesInUse !== 'function') return null;
      try {
        return await area.getBytesInUse(null);
      } catch {
        return null;
      }
    },
  };
}

/** In-memory area for tests and the CLI. Values are deep-copied like real browser storage. */
export function memoryStorageArea(initial: Record<string, unknown> = {}): KeyValueArea & {
  dump(): Record<string, unknown>;
} {
  const data = new Map<string, unknown>(Object.entries(structuredClone(initial)));
  return {
    get<T>(key: string) {
      return Promise.resolve(data.has(key) ? (structuredClone(data.get(key)) as T) : undefined);
    },
    set(key, value) {
      data.set(key, structuredClone(value));
      return Promise.resolve();
    },
    remove(key) {
      data.delete(key);
      return Promise.resolve();
    },
    keys() {
      return Promise.resolve([...data.keys()]);
    },
    bytesInUse() {
      let total = 0;
      for (const [k, val] of data) total += k.length + JSON.stringify(val).length;
      return Promise.resolve(total);
    },
    dump() {
      return structuredClone(Object.fromEntries(data));
    },
  };
}
