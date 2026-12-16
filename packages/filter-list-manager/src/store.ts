/**
 * Downloaded list versions and per-list update state, kept in a BlobStore
 * (IndexedDB in the extension). Keys:
 *   list/<id>/meta        JSON state (validated on read; unreadable → fresh state)
 *   list/<id>/text/<seq>  UTF-8 list text of one version
 */
import type { BlobStore } from '@noad/storage';
import * as v from 'valibot';

/** Versions kept per list: the newest download and two before it (ARCHITECTURE §8). */
export const RETAINED_VERSIONS = 3;

const VersionSchema = v.object({
  seq: v.pipe(v.number(), v.integer(), v.minValue(1)),
  sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
  bytes: v.pipe(v.number(), v.minValue(0)),
  lines: v.pipe(v.number(), v.minValue(0)),
  rules: v.pipe(v.number(), v.minValue(0)),
  fetchedAt: v.number(),
  source: v.picklist(['download', 'file']),
  url: v.nullable(v.string()),
});

const FailureSchema = v.object({ code: v.string(), message: v.string() });

const StateSchema = v.object({
  id: v.string(),
  /** Seq of the version in use; null means the bundled snapshot (or nothing, for custom lists). */
  active: v.nullable(v.pipe(v.number(), v.integer())),
  versions: v.array(VersionSchema),
  /** A download that failed a sanity gate; kept until the next good one or until accepted. */
  held: v.nullable(v.object({ ...VersionSchema.entries, failures: v.array(FailureSchema) })),
  nextSeq: v.pipe(v.number(), v.integer(), v.minValue(1)),
  etag: v.nullable(v.string()),
  lastModified: v.nullable(v.string()),
  expiresMs: v.nullable(v.number()),
  lastCheckAt: v.nullable(v.number()),
  lastSuccessAt: v.nullable(v.number()),
  lastError: v.nullable(v.object({ code: v.string(), message: v.string(), at: v.number() })),
  failures: v.pipe(v.number(), v.integer(), v.minValue(0)),
  nextCheckAt: v.number(),
  /** A version the user rolled back from: not activated again when it is downloaded again. */
  skipSha: v.nullable(v.string()),
});

export type ListVersion = v.InferOutput<typeof VersionSchema>;
export type ListState = v.InferOutput<typeof StateSchema>;

export function freshState(id: string): ListState {
  return {
    id,
    active: null,
    versions: [],
    held: null,
    nextSeq: 1,
    etag: null,
    lastModified: null,
    expiresMs: null,
    lastCheckAt: null,
    lastSuccessAt: null,
    lastError: null,
    failures: 0,
    nextCheckAt: 0,
    skipSha: null,
  };
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBuffer(s: string): ArrayBuffer {
  const bytes = enc.encode(s);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export class ListStore {
  readonly #blobs: BlobStore;
  constructor(blobs: BlobStore) {
    this.#blobs = blobs;
  }

  async state(id: string): Promise<ListState> {
    const buf = await this.#blobs.get(`list/${id}/meta`).catch(() => undefined);
    if (!buf) return freshState(id);
    try {
      const parsed = v.safeParse(StateSchema, JSON.parse(dec.decode(buf)));
      if (parsed.success && parsed.output.id === id) return parsed.output;
    } catch {
      // fall through
    }
    return freshState(id);
  }

  saveState(state: ListState): Promise<void> {
    return this.#blobs.put(`list/${state.id}/meta`, toBuffer(JSON.stringify(state)));
  }

  putText(id: string, seq: number, text: string): Promise<void> {
    return this.#blobs.put(`list/${id}/text/${seq}`, toBuffer(text));
  }

  async text(id: string, seq: number): Promise<string | null> {
    const buf = await this.#blobs.get(`list/${id}/text/${seq}`);
    return buf ? dec.decode(buf) : null;
  }

  /** Deletes stored texts that no retained, active or held version refers to. */
  async prune(state: ListState): Promise<void> {
    const keep = new Set(state.versions.map((x) => x.seq));
    if (state.active !== null) keep.add(state.active);
    if (state.held) keep.add(state.held.seq);
    const prefix = `list/${state.id}/text/`;
    for (const key of await this.#blobs.keys(prefix)) {
      if (!keep.has(Number(key.slice(prefix.length)))) await this.#blobs.delete(key);
    }
  }

  async remove(id: string): Promise<void> {
    for (const key of await this.#blobs.keys(`list/${id}/`)) await this.#blobs.delete(key);
  }

  /** Ids with stored state. */
  async ids(): Promise<string[]> {
    const out = new Set<string>();
    for (const key of await this.#blobs.keys('list/')) {
      const id = key.split('/')[1];
      if (id) out.add(id);
    }
    return [...out];
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
