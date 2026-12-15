import type { EventLike, ExtensionApi, ManifestLike, PermissionSet, StorageAreaLike } from './api.ts';

/** A fake event that records listeners and lets tests fire them. */
export function fakeEvent<F extends (...args: never[]) => unknown>(): EventLike<F> & { listeners: F[] } {
  const listeners: F[] = [];
  return {
    listeners,
    addListener: (cb) => void listeners.push(cb),
    removeListener: (cb) => {
      const i = listeners.indexOf(cb);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
}

function fakeStorageArea(): StorageAreaLike {
  const data: Record<string, unknown> = {};
  return {
    get(keys) {
      if (keys === null) return Promise.resolve(structuredClone(data));
      const list = typeof keys === 'string' ? [keys] : keys;
      const out: Record<string, unknown> = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return Promise.resolve(out);
    },
    set(items) {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
    remove(keys) {
      for (const k of typeof keys === 'string' ? [keys] : keys) delete data[k];
      return Promise.resolve();
    },
  };
}

export interface FakeApiOptions {
  id?: string;
  manifest?: Partial<ManifestLike>;
  granted?: PermissionSet;
  extra?: Partial<ExtensionApi>;
}

/** A minimal in-memory ExtensionApi for unit tests. */
export function createFakeApi(
  opts: FakeApiOptions = {},
): ExtensionApi & { granted: Required<PermissionSet> } {
  const id = opts.id ?? 'test-extension-id';
  const granted = {
    origins: [...(opts.granted?.origins ?? [])],
    permissions: [...(opts.granted?.permissions ?? [])],
  };
  const manifest: ManifestLike = { version: '0.0.0-test', ...opts.manifest };
  return {
    granted,
    runtime: {
      id,
      getURL: (path) => `chrome-extension://${id}/${path.replace(/^\//, '')}`,
      getManifest: () => manifest,
      sendMessage: () => Promise.resolve(undefined),
      onMessage: fakeEvent(),
      onInstalled: fakeEvent(),
    },
    permissions: {
      contains: (set) =>
        Promise.resolve(
          (set.origins ?? []).every((o) => granted.origins.includes(o)) &&
            (set.permissions ?? []).every((p) => granted.permissions.includes(p)),
        ),
      getAll: () => Promise.resolve(structuredClone(granted)),
      request: () => Promise.resolve(false),
    },
    storage: { local: fakeStorageArea(), session: fakeStorageArea() },
    tabs: { create: () => Promise.resolve({}) },
    ...opts.extra,
  };
}
