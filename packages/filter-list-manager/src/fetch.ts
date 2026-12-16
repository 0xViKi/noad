/**
 * Downloading a filter list: HTTPS only (plain HTTP for loopback hosts, which
 * tests and local list servers use), a streamed size cap, a timeout,
 * conditional requests, and strict UTF-8 decoding. Everything that comes back
 * is untrusted text; nothing here interprets it.
 */

export type FetchFailureCode =
  | 'bad-url'
  | 'insecure-url'
  | 'network'
  | 'timeout'
  | 'http-status'
  | 'too-large'
  | 'not-text'
  | 'bad-encoding';

export class ListFetchError extends Error {
  readonly code: FetchFailureCode;
  constructor(code: FetchFailureCode, message: string) {
    super(message);
    this.name = 'ListFetchError';
    this.code = code;
  }
}

export interface FetchListOptions {
  fetch: typeof fetch;
  /** Validators from the previous successful download. */
  etag?: string | null;
  lastModified?: string | null;
  maxBytes: number;
  timeoutMs: number;
}

export type FetchListResult =
  | { status: 'not-modified' }
  | {
      status: 'ok';
      text: string;
      /** Final URL after redirects. */
      url: string;
      etag: string | null;
      lastModified: string | null;
      bytes: number;
    };

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True for URLs NoAd may download lists from. */
export function isAllowedListUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.username !== '' || u.password !== '') return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && LOOPBACK.has(u.hostname);
}

/** Content types that cannot be a filter list. Absent or generic types are sniffed instead. */
const REJECTED_TYPES =
  /^(?:text\/html|application\/xhtml|image\/|audio\/|video\/|font\/|application\/(?:pdf|zip|gzip|x-gzip|wasm|javascript|json))/i;

export async function fetchList(url: string, opts: FetchListOptions): Promise<FetchListResult> {
  if (!URL.canParse(url)) throw new ListFetchError('bad-url', `Not a valid URL: ${url}`);
  if (!isAllowedListUrl(url)) {
    throw new ListFetchError('insecure-url', `Lists are downloaded over HTTPS only: ${url}`);
  }
  const headers: Record<string, string> = {};
  if (opts.etag) headers['If-None-Match'] = opts.etag;
  if (opts.lastModified) headers['If-Modified-Since'] = opts.lastModified;

  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs);
  try {
    let res: Response;
    try {
      res = await opts.fetch(url, {
        headers,
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-cache',
        signal: ctrl.signal,
      });
    } catch (err) {
      if (timedOut) throw new ListFetchError('timeout', `No response within ${opts.timeoutMs} ms: ${url}`);
      throw new ListFetchError('network', `Download failed: ${url} (${String(err)})`);
    }
    const finalUrl = res.url || url;
    if (!isAllowedListUrl(finalUrl)) {
      throw new ListFetchError('insecure-url', `Redirected to a non-HTTPS address: ${finalUrl}`);
    }
    if (res.status === 304) return { status: 'not-modified' };
    if (!res.ok) throw new ListFetchError('http-status', `HTTP ${res.status}: ${url}`);
    const type = res.headers.get('content-type') ?? '';
    if (REJECTED_TYPES.test(type)) {
      throw new ListFetchError('not-text', `Served as ${type.split(';')[0]}, not a filter list: ${url}`);
    }
    const declared = Number(res.headers.get('content-length') ?? NaN);
    if (Number.isFinite(declared) && declared > opts.maxBytes) {
      throw new ListFetchError(
        'too-large',
        `${declared} bytes is over the ${opts.maxBytes}-byte limit: ${url}`,
      );
    }
    const bytes = await readCapped(res, opts.maxBytes, url, () => timedOut);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
    } catch {
      throw new ListFetchError('bad-encoding', `Not valid UTF-8: ${url}`);
    }
    return {
      status: 'ok',
      text,
      url: finalUrl,
      etag: res.headers.get('etag'),
      lastModified: res.headers.get('last-modified'),
      bytes: bytes.byteLength,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Reads the body, aborting as soon as it passes `max` bytes (the server may lie about its length). */
async function readCapped(
  res: Response,
  max: number,
  url: string,
  timedOut: () => boolean,
): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        throw new ListFetchError('too-large', `Over the ${max}-byte limit: ${url}`);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof ListFetchError) throw err;
    if (timedOut()) throw new ListFetchError('timeout', `Download did not finish in time: ${url}`);
    throw new ListFetchError('network', `Download interrupted: ${url}`);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}
