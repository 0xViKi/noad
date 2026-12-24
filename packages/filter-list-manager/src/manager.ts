/**
 * The safe update pipeline (ARCHITECTURE §8):
 *
 *   download (capped, HTTPS) → sniff → inline includes → hash → analyse →
 *   sanity gates → store version → flip the active pointer → activate
 *
 * A failure at any step leaves the version in use untouched. A list that fails
 * a gate is held, with reasons, for the user to accept or ignore. Activation
 * failures roll the pointer back automatically. Every list keeps its last
 * three versions; catalogue lists can always fall back to the bundled snapshot.
 *
 * Browser-independent: the caller supplies fetch, storage and activation.
 */
import { DEFAULT_GATES, type GateOptions, analyzeList, checkGates } from './gates.ts';
import { ListFetchError, fetchList } from './fetch.ts';
import { resolveIncludes } from './includes.ts';
import { sniffListText } from './sniff.ts';
import { type ListState, type ListStore, type ListVersion, RETAINED_VERSIONS, sha256Hex } from './store.ts';

export const LIST_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A list the manager looks after. */
export interface ListSource {
  id: string;
  /** Download address; null for lists imported from a file. */
  url: string | null;
  /** True when a snapshot ships with the extension (catalogue lists). */
  bundled: boolean;
  /** A list that may have no rules (NoAd's own lists start empty): skips the "no rules" gate. */
  mayBeEmpty?: boolean;
}

export type UpdateOutcome =
  'updated' | 'unchanged' | 'not-modified' | 'held' | 'skipped' | 'failed' | 'activation-failed';

export interface UpdateProblem {
  code: string;
  message: string;
}

export interface UpdateResult {
  id: string;
  outcome: UpdateOutcome;
  /** For `held`: the gates that failed. For `failed`: one entry with the error. */
  problems: UpdateProblem[];
  version: ListVersion | null;
}

export class ListManagerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ListManagerError';
    this.code = code;
  }
}

export interface ListManagerOptions {
  store: ListStore;
  fetch: typeof fetch;
  /** The bundled snapshot of a catalogue list, and its SHA-256. */
  loadBundled(id: string): Promise<string>;
  bundledSha(id: string): Promise<string>;
  /**
   * Makes enforcement use the lists' current active versions. Must throw if it
   * cannot; the manager then restores the previous version.
   */
  activate(ids: string[]): Promise<void>;
  now?: () => number;
  gates?: GateOptions;
  /** Download cap for a list with its includes (default 25 MiB). */
  maxBytes?: number;
  timeoutMs?: number;
}

export const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const HOUR = 3_600_000;
export const DEFAULT_INTERVAL_MS = 4 * 24 * HOUR;
export const MIN_INTERVAL_MS = 12 * HOUR;
export const MAX_INTERVAL_MS = 14 * 24 * HOUR;

/** When to check a list again: its `! Expires:` header (clamped), or after failures, a backoff. */
export function nextCheckDelay(expiresMs: number | null, failures: number): number {
  if (failures > 0) return Math.min(HOUR * 2 ** (failures - 1), 24 * HOUR);
  const want = expiresMs ?? DEFAULT_INTERVAL_MS;
  return Math.min(Math.max(want, MIN_INTERVAL_MS), MAX_INTERVAL_MS);
}

/** Trailing whitespace trimmed to one newline, as the bundled snapshots are. */
function normalizeText(text: string): string {
  return `${text.replace(/^\uFEFF/, '').replace(/\s+$/, '')}\n`;
}

export class ListManager {
  readonly #o: ListManagerOptions;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(opts: ListManagerOptions) {
    this.#o = opts;
  }

  #now(): number {
    return (this.#o.now ?? Date.now)();
  }

  /** Runs one operation at a time: updates, rollbacks and imports never interleave. */
  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  state(id: string): Promise<ListState> {
    return this.#o.store.state(id);
  }

  /** The text enforcement should use for a list. */
  async activeText(source: ListSource): Promise<string> {
    const st = await this.#o.store.state(source.id);
    if (st.active !== null) {
      const text = await this.#o.store.text(source.id, st.active);
      if (text !== null) return text;
    }
    if (source.bundled) return this.#o.loadBundled(source.id);
    throw new ListManagerError('no-version', `List "${source.id}" has not been downloaded yet.`);
  }

  /** SHA-256 of the text `activeText` returns (engine cache key). */
  async activeSha(source: ListSource): Promise<string> {
    const st = await this.#o.store.state(source.id);
    const v = st.active === null ? undefined : st.versions.find((x) => x.seq === st.active);
    if (v) return v.sha256;
    if (source.bundled) return this.#o.bundledSha(source.id);
    throw new ListManagerError('no-version', `List "${source.id}" has not been downloaded yet.`);
  }

  /** Checks a list for an update now. */
  update(source: ListSource, opts: { force?: boolean } = {}): Promise<UpdateResult> {
    return this.#serial(() => this.#update(source, opts.force ?? false));
  }

  /** Checks every list whose time has come, one after another. */
  updateDue(sources: readonly ListSource[]): Promise<UpdateResult[]> {
    return this.#serial(async () => {
      const out: UpdateResult[] = [];
      for (const s of sources) {
        if (s.url === null) continue;
        const st = await this.#o.store.state(s.id);
        if (st.nextCheckAt <= this.#now()) out.push(await this.#update(s, false));
      }
      return out;
    });
  }

  /** Adds a version from text the user supplied (a local file). */
  importText(source: ListSource, text: string): Promise<UpdateResult> {
    return this.#serial(async () => {
      const sniff = sniffListText(text);
      if (!sniff.ok) throw new ListManagerError(`not-a-list-${sniff.reason ?? ''}`, sniff.detail ?? '');
      const st = await this.#o.store.state(source.id);
      return this.#ingest(source, st, normalizeText(text), 'file', null);
    });
  }

  /** Goes back to the version before the active one (the bundled snapshot last). */
  rollback(source: ListSource): Promise<ListState> {
    return this.#serial(async () => {
      const st = await this.#o.store.state(source.id);
      if (st.active === null) {
        throw new ListManagerError('no-older-version', 'There is no older version to go back to.');
      }
      const idx = st.versions.findIndex((x) => x.seq === st.active);
      const older = idx >= 0 ? st.versions[idx + 1] : undefined;
      if (!older && !source.bundled) {
        throw new ListManagerError('no-older-version', 'There is no older version to go back to.');
      }
      const from = st.versions[idx];
      const previous = st.active;
      st.active = older ? older.seq : null;
      st.skipSha = from?.sha256 ?? null;
      await this.#o.store.saveState(st);
      try {
        await this.#o.activate([source.id]);
      } catch (err) {
        st.active = previous;
        await this.#o.store.saveState(st);
        await this.#o.activate([source.id]).catch(() => undefined);
        throw new ListManagerError('activation-failed', `Could not switch versions: ${String(err)}`);
      }
      return st;
    });
  }

  /** Activates a held version despite its failed gates (the user decided). */
  acceptHeld(source: ListSource): Promise<UpdateResult> {
    return this.#serial(async () => {
      const st = await this.#o.store.state(source.id);
      if (!st.held) throw new ListManagerError('nothing-held', 'No held version to accept.');
      const { failures: _failures, ...version } = st.held;
      st.held = null;
      return this.#activateVersion(source, st, version);
    });
  }

  /** Discards a held version. */
  discardHeld(id: string): Promise<void> {
    return this.#serial(async () => {
      const st = await this.#o.store.state(id);
      if (!st.held) return;
      st.held = null;
      await this.#o.store.saveState(st);
      await this.#o.store.prune(st);
    });
  }

  /** Forgets a list's versions and state (custom list removed). */
  remove(id: string): Promise<void> {
    return this.#serial(() => this.#o.store.remove(id));
  }

  async #update(source: ListSource, force: boolean): Promise<UpdateResult> {
    const st = await this.#o.store.state(source.id);
    const now = this.#now();
    st.lastCheckAt = now;
    if (source.url === null) {
      throw new ListManagerError(
        'no-url',
        `List "${source.id}" was imported from a file and has no address.`,
      );
    }
    const maxBytes = this.#o.maxBytes ?? DEFAULT_MAX_BYTES;
    const timeoutMs = this.#o.timeoutMs ?? 60_000;
    try {
      const res = await fetchList(source.url, {
        fetch: this.#o.fetch,
        etag: force ? null : st.etag,
        lastModified: force ? null : st.lastModified,
        maxBytes,
        timeoutMs,
      });
      if (res.status === 'not-modified') {
        this.#succeeded(st, now);
        await this.#o.store.saveState(st);
        return { id: source.id, outcome: 'not-modified', problems: [], version: null };
      }
      const sniff = sniffListText(res.text);
      if (!sniff.ok) throw new ListManagerError(`not-a-list-${sniff.reason ?? ''}`, sniff.detail ?? '');
      let resolved;
      try {
        resolved = await resolveIncludes(
          res.url,
          res.text,
          async (u) => {
            const child = await fetchList(u, { fetch: this.#o.fetch, maxBytes, timeoutMs });
            if (child.status !== 'ok') throw new ListFetchError('http-status', `Unexpected 304: ${u}`);
            return child.text;
          },
          maxBytes,
        );
      } catch (err) {
        if (err instanceof RangeError) throw new ListFetchError('too-large', err.message);
        throw err;
      }
      st.etag = res.etag;
      st.lastModified = res.lastModified;
      return await this.#ingest(source, st, normalizeText(resolved.text), 'download', source.url);
    } catch (err) {
      const code = err instanceof ListFetchError || err instanceof ListManagerError ? err.code : 'error';
      const message = err instanceof Error ? err.message : String(err);
      st.failures += 1;
      st.lastError = { code, message, at: now };
      st.nextCheckAt = now + nextCheckDelay(st.expiresMs, st.failures);
      await this.#o.store.saveState(st);
      return { id: source.id, outcome: 'failed', problems: [{ code, message }], version: null };
    }
  }

  #succeeded(st: ListState, now: number): void {
    st.failures = 0;
    st.lastError = null;
    st.lastSuccessAt = now;
    st.nextCheckAt = now + nextCheckDelay(st.expiresMs, 0);
  }

  async #ingest(
    source: ListSource,
    st: ListState,
    text: string,
    kind: ListVersion['source'],
    url: string | null,
  ): Promise<UpdateResult> {
    const now = this.#now();
    const sniff = sniffListText(text);
    if (!sniff.ok) throw new ListManagerError(`not-a-list-${sniff.reason ?? ''}`, sniff.detail ?? '');
    const sha = await sha256Hex(text);
    const activeSha = await this.activeSha(source).catch(() => null);
    if (sha === activeSha || sha === st.skipSha) {
      this.#succeeded(st, now);
      await this.#o.store.saveState(st);
      return {
        id: source.id,
        outcome: sha === activeSha ? 'unchanged' : 'skipped',
        problems: [],
        version: null,
      };
    }
    const analysis = analyzeList(source.id, text);
    st.expiresMs = analysis.metadata.expiresMs ?? null;
    const previous = await this.#previousRules(source, st);
    const failures = checkGates(
      analysis,
      previous === null ? null : { rules: previous },
      this.#o.gates ?? DEFAULT_GATES,
    ).filter((f) => !(source.mayBeEmpty && f.code === 'no-rules'));
    const version: ListVersion = {
      seq: st.nextSeq,
      sha256: sha,
      bytes: new TextEncoder().encode(text).byteLength,
      lines: analysis.lines,
      rules: analysis.rules,
      fetchedAt: now,
      source: kind,
      url,
    };
    st.nextSeq += 1;
    await this.#o.store.putText(source.id, version.seq, text);
    if (failures.length > 0) {
      st.held = { ...version, failures };
      // The download itself worked: check again on the normal schedule.
      this.#succeeded(st, now);
      st.lastError = { code: 'held', message: failures.map((f) => f.message).join(' '), at: now };
      await this.#o.store.saveState(st);
      await this.#o.store.prune(st);
      return { id: source.id, outcome: 'held', problems: failures, version };
    }
    st.held = null;
    this.#succeeded(st, now);
    return this.#activateVersion(source, st, version);
  }

  /** Rule count of the version in use, for the change gates. */
  async #previousRules(source: ListSource, st: ListState): Promise<number | null> {
    const v = st.active === null ? undefined : st.versions.find((x) => x.seq === st.active);
    if (v) return v.rules;
    if (!source.bundled) return null;
    try {
      return analyzeList(source.id, await this.#o.loadBundled(source.id)).rules;
    } catch {
      return null;
    }
  }

  async #activateVersion(source: ListSource, st: ListState, version: ListVersion): Promise<UpdateResult> {
    const before = { active: st.active, versions: st.versions, skipSha: st.skipSha };
    st.versions = [version, ...st.versions.filter((x) => x.seq !== version.seq)].slice(0, RETAINED_VERSIONS);
    st.active = version.seq;
    st.skipSha = null;
    await this.#o.store.saveState(st);
    try {
      await this.#o.activate([source.id]);
    } catch (err) {
      // Automatic rollback: the previous version stays in use.
      st.active = before.active;
      st.versions = before.versions;
      st.skipSha = before.skipSha;
      const message = `The new version could not be enforced: ${err instanceof Error ? err.message : String(err)}`;
      st.lastError = { code: 'activation-failed', message, at: this.#now() };
      await this.#o.store.saveState(st);
      await this.#o.activate([source.id]).catch(() => undefined);
      await this.#o.store.prune(st);
      return {
        id: source.id,
        outcome: 'activation-failed',
        problems: [{ code: 'activation-failed', message }],
        version,
      };
    }
    await this.#o.store.prune(st);
    return { id: source.id, outcome: 'updated', problems: [], version };
  }
}
