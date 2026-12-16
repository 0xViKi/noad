/**
 * Binary storage for large local data: compiled engine segments now, list
 * texts with the list manager. Backed by IndexedDB in the extension
 * (available to Firefox event pages and Chromium service workers); an
 * in-memory store serves tests and private-browsing fallbacks.
 */

export interface BlobStore {
  get(key: string): Promise<ArrayBuffer | undefined>;
  put(key: string, value: ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
}

export class MemoryBlobStore implements BlobStore {
  readonly #map = new Map<string, ArrayBuffer>();
  get(key: string): Promise<ArrayBuffer | undefined> {
    return Promise.resolve(this.#map.get(key));
  }
  put(key: string, value: ArrayBuffer): Promise<void> {
    this.#map.set(key, value);
    return Promise.resolve();
  }
  delete(key: string): Promise<void> {
    this.#map.delete(key);
    return Promise.resolve();
  }
  keys(prefix = ''): Promise<string[]> {
    return Promise.resolve([...this.#map.keys()].filter((k) => k.startsWith(prefix)));
  }
}

const DB_VERSION = 1;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

export class IdbBlobStore implements BlobStore {
  readonly #name: string;
  readonly #store: string;
  readonly #factory: IDBFactory;
  #db: Promise<IDBDatabase> | null = null;

  constructor(options: { name?: string; store?: string; factory?: IDBFactory } = {}) {
    this.#name = options.name ?? 'noad';
    this.#store = options.store ?? 'blobs';
    this.#factory = options.factory ?? indexedDB;
  }

  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = this.#factory.open(this.#name, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(this.#store)) req.result.createObjectStore(this.#store);
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another context upgraded or deleted the database: reopen next time.
        db.onversionchange = () => {
          db.close();
          this.#db = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB.'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another open connection.'));
    }).catch((err: unknown) => {
      this.#db = null;
      throw err;
    });
    return this.#db;
  }

  async #run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.#open();
    const tx = db.transaction(this.#store, mode);
    const result = request(fn(tx.objectStore(this.#store)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    });
    return result;
  }

  async get(key: string): Promise<ArrayBuffer | undefined> {
    const v: unknown = await this.#run('readonly', (s) => s.get(key));
    return v instanceof ArrayBuffer ? v : undefined;
  }

  async put(key: string, value: ArrayBuffer): Promise<void> {
    await this.#run('readwrite', (s) => s.put(value, key));
  }

  async delete(key: string): Promise<void> {
    await this.#run('readwrite', (s) => s.delete(key));
  }

  async keys(prefix = ''): Promise<string[]> {
    const range = prefix === '' ? undefined : IDBKeyRange.bound(prefix, `${prefix}￿`);
    const all = await this.#run('readonly', (s) => s.getAllKeys(range));
    return all.filter((k): k is string => typeof k === 'string');
  }
}
