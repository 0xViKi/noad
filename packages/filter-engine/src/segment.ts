/**
 * Compact, serialisable rule storage: one segment per filter list.
 *
 * A segment keeps its rules in typed arrays and one UTF-8 byte table instead
 * of one object per rule, so the engine's memory is a few dozen bytes per rule
 * plus the rule text. Segments serialise to a single ArrayBuffer and load back
 * without reparsing (`docs/ARCHITECTURE.md` §5.3), and an engine is assembled
 * from any set of segments, so switching mode or updating one list never
 * re-parses the others.
 *
 * Index keys are 31-bit FNV-1a hashes packed with a rule id into one float64
 * (`hash * 2^22 + id`), sorted, and searched by range. A hash collision only
 * adds a candidate: every candidate is fully verified when matched.
 */
import { networkRuleKey } from '@noad/rule-parser';
import type { DomainList, NetworkPattern, NetworkRule, RuleLayer } from '@noad/shared-types';
import { isBadToken, patternTokens } from './pattern.ts';

/** Bump when the binary layout or the meaning of any field changes. */
export const SEGMENT_FORMAT_VERSION = 3;
const MAGIC = 0x4e4f4144; // "NOAD"

/** Rule ids per engine; ids are packed into the low 22 bits of index keys. */
export const MAX_RULES = 1 << 22;
export const ID_SPACE = MAX_RULES;

// Record layout: STRIDE int32 per rule.
export const STRIDE = 9;
export const R_FLAGS = 0;
export const R_TYPES = 1;
export const R_LINE = 2;
export const R_RAW_OFF = 3;
export const R_RAW_LEN = 4;
export const R_PAT_OFF = 5;
export const R_PAT_LEN = 6;
export const R_OPT_OFF = 7;
export const R_OPT_LEN = 8;

// Flags.
export const F_EXCEPTION = 1;
export const F_IMPORTANT = 2;
export const F_MATCH_CASE = 4;
export const F_FIRST_PARTY = 8;
export const F_THIRD_PARTY = 16;
export const F_DOCUMENT = 32;
export const F_HAS_OPTS = 64;
export const KIND_SHIFT = 7; // 2 bits
export const KIND_ANY = 0;
export const KIND_HOSTNAME = 1;
const KIND_WILDCARD = 2;
export const KIND_REGEX = 3;
export const ANCHOR_SHIFT = 9; // 2 bits
const ANCHOR_NONE = 0;
export const ANCHOR_START = 1;
export const ANCHOR_HOSTNAME = 2;
export const F_ANCHOR_END = 1 << 11;
export const COSMETIC_SHIFT = 12; // 2 bits
export const COSMETIC_KINDS = [undefined, 'elemhide', 'generichide', 'specifichide'] as const;
/** Wildcard without `*` or `^` that is not hostname-anchored: a plain substring test. */
export const F_SIMPLE = 1 << 14;
export const F_BADFILTER = 1 << 15;

/** The four candidate indexes an engine keeps. */
export const INDEX_KINDS = ['plain', 'modifiers', 'documents', 'cosmetic'] as const;
export type IndexKind = (typeof INDEX_KINDS)[number];

export interface IndexData {
  /** Sorted `hash * 2^22 + id` keys. */
  host: Float64Array;
  token: Float64Array;
  context: Float64Array;
  /** Rules with no usable key. */
  generic: Uint32Array;
}

/** Options that most rules don't have, stored as JSON in the byte table. */
export interface RuleOptions {
  initiatorDomains?: DomainList;
  requestDomains?: DomainList;
  denyallow?: string[];
  methods?: DomainList;
  redirect?: { resource: string; onlyIfBlocked: boolean };
  removeparam?: true | string | { regex: string };
  csp?: string;
  urlskip?: string[];
}

export interface Segment {
  listId: string;
  layer: RuleLayer;
  /** Number of rule records (badfilter rules included). */
  size: number;
  recs: Int32Array;
  /** Hash of each rule's behaviour key, to apply `$badfilter` across segments. */
  keyHash: Uint32Array;
  bytes: Uint8Array;
  /** Behaviour keys this segment's `$badfilter` rules cancel. */
  badfilterKeys: string[];
  indexes: Record<IndexKind, IndexData>;
}

// --- hashing --------------------------------------------------------------

/** FNV-1a over UTF-16 code units, reduced to 31 bits. */
export function hash31(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 1) & 0x7fffffff;
}

/** First index in `keys` at or after `hash`'s range. */
export function lowerBound(keys: Float64Array, value: number): number {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((keys[mid] as number) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// --- byte table ---------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class ByteTable {
  bytes = new Uint8Array(1 << 16);
  length = 0;
  readonly #dedupe = new Map<string, number>();

  /** Appends a string; returns its offset. `dedupe` shares identical strings. */
  add(s: string, dedupe = false): [number, number] {
    if (dedupe) {
      const off = this.#dedupe.get(s);
      if (off !== undefined) return [off, utf8Length(s)];
    }
    const max = s.length * 3;
    if (this.length + max > this.bytes.length) {
      let size = this.bytes.length * 2;
      while (this.length + max > size) size *= 2;
      const next = new Uint8Array(size);
      next.set(this.bytes.subarray(0, this.length));
      this.bytes = next;
    }
    const { written } = encoder.encodeInto(s, this.bytes.subarray(this.length));
    const off = this.length;
    this.length += written;
    if (dedupe) this.#dedupe.set(s, off);
    return [off, written];
  }

  finish(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

export function readString(bytes: Uint8Array, off: number, len: number): string {
  // Short ASCII strings decode faster by hand than through TextDecoder.
  if (len <= 64) {
    let s = '';
    for (let i = off; i < off + len; i++) {
      const c = bytes[i] as number;
      if (c >= 0x80) return decoder.decode(bytes.subarray(off, off + len));
      s += String.fromCharCode(c);
    }
    return s;
  }
  return decoder.decode(bytes.subarray(off, off + len));
}

/** `bytes[off, off+len)` equals the ASCII string `s`. */
export function bytesEqual(bytes: Uint8Array, off: number, len: number, s: string): boolean {
  if (len !== s.length) return false;
  for (let i = 0; i < len; i++) if (bytes[off + i] !== s.charCodeAt(i)) return false;
  return true;
}

// --- compile -----------------------------------------------------------------

function patternText(p: NetworkPattern): string {
  if (p.kind === 'hostname') return p.hostname;
  if (p.kind === 'wildcard') return p.value;
  if (p.kind === 'regex') return p.source;
  return '';
}

function flagsOf(rule: NetworkRule, hasOpts: boolean): number {
  const p = rule.pattern;
  let f = 0;
  if (rule.exception) f |= F_EXCEPTION;
  if (rule.important) f |= F_IMPORTANT;
  if (rule.matchCase) f |= F_MATCH_CASE;
  if (rule.party === 'first') f |= F_FIRST_PARTY;
  if (rule.party === 'third') f |= F_THIRD_PARTY;
  if (rule.document) f |= F_DOCUMENT;
  if (rule.badfilter) f |= F_BADFILTER;
  if (hasOpts) f |= F_HAS_OPTS;
  const kind =
    p.kind === 'hostname'
      ? KIND_HOSTNAME
      : p.kind === 'wildcard'
        ? KIND_WILDCARD
        : p.kind === 'regex'
          ? KIND_REGEX
          : KIND_ANY;
  f |= kind << KIND_SHIFT;
  if (p.kind === 'wildcard') {
    f |=
      (p.anchor === 'start' ? ANCHOR_START : p.anchor === 'hostname' ? ANCHOR_HOSTNAME : ANCHOR_NONE) <<
      ANCHOR_SHIFT;
    if (p.anchorEnd) f |= F_ANCHOR_END;
    if (p.anchor !== 'hostname' && !/[*^]/.test(p.value)) f |= F_SIMPLE;
  }
  f |= COSMETIC_KINDS.indexOf(rule.cosmeticExemption) << COSMETIC_SHIFT;
  return f;
}

function optionsOf(rule: NetworkRule): RuleOptions | null {
  const o: RuleOptions = {};
  if (rule.initiatorDomains) o.initiatorDomains = rule.initiatorDomains;
  if (rule.requestDomains) o.requestDomains = rule.requestDomains;
  if (rule.denyallow) o.denyallow = rule.denyallow;
  if (rule.methods) o.methods = rule.methods;
  if (rule.redirect) o.redirect = rule.redirect;
  if (rule.removeparam !== undefined) o.removeparam = rule.removeparam;
  if (rule.csp !== undefined) o.csp = rule.csp;
  if (rule.urlskip !== undefined) o.urlskip = rule.urlskip;
  return Object.keys(o).length > 0 ? o : null;
}

/** Which indexes a rule goes into. */
function indexKindsOf(rule: NetworkRule): IndexKind[] {
  if (rule.badfilter) return [];
  if (rule.cosmeticExemption) return ['cosmetic'];
  // `@@...$document` allows the page itself (plain) and everything it loads (documents).
  if (rule.document) return ['plain', 'documents'];
  const isModifier =
    rule.removeparam !== undefined ||
    rule.csp !== undefined ||
    rule.urlskip !== undefined ||
    (rule.redirect !== undefined && (rule.exception || rule.redirect.onlyIfBlocked));
  if (isModifier) return ['modifiers'];
  // A `$redirect=` block rule both blocks and supplies a redirect.
  if (rule.redirect && !rule.exception) return ['plain', 'modifiers'];
  return ['plain'];
}

/** Rules sharing a token beyond this go to the context index when they can. */
const CROWDED_TOKEN = 32;

class IndexBuilder {
  readonly host: number[] = [];
  readonly token: number[] = [];
  readonly context: number[] = [];
  readonly generic: number[] = [];

  add(id: number, rule: NetworkRule, tokenFrequency: ReadonlyMap<string, number>): void {
    const p = rule.pattern;
    if (p.kind === 'hostname') {
      this.host.push(hash31(p.hostname) * ID_SPACE + id);
      return;
    }
    let best: string | undefined;
    let bestScore = Infinity;
    for (const t of patternTokens(p)) {
      const score = (tokenFrequency.get(t) ?? 0) + (isBadToken(t) ? 1e6 : 0) - t.length / 100;
      if (score < bestScore) {
        best = t;
        bestScore = score;
      }
    }
    const ctx = rule.initiatorDomains;
    const hasContext = ctx !== undefined && ctx.include.length > 0;
    // A common token (`com`, or `ima3` shared by hundreds of per-site exceptions)
    // is a poor key: the rule's include-domain list is a better one.
    const crowded =
      best !== undefined && (isBadToken(best) || (tokenFrequency.get(best) ?? 0) > CROWDED_TOKEN);
    if (best !== undefined && !(crowded && hasContext)) {
      this.token.push(hash31(best) * ID_SPACE + id);
      return;
    }
    if (ctx && hasContext) {
      for (const d of new Set(ctx.include)) this.context.push(hash31(d) * ID_SPACE + id);
      return;
    }
    this.generic.push(id);
  }

  finish(): IndexData {
    const sorted = (a: number[]) => Float64Array.from(a).sort();
    return {
      host: sorted(this.host),
      token: sorted(this.token),
      context: sorted(this.context),
      generic: Uint32Array.from(this.generic),
    };
  }
}

/**
 * Compiles one list's rules. All rules must share `listId` and `layer`.
 * `$badfilter` rules are kept as records (for explanations) but not indexed;
 * their cancellation is applied when an engine is assembled.
 */
export function compileSegment(listId: string, layer: RuleLayer, rules: readonly NetworkRule[]): Segment {
  if (rules.length >= MAX_RULES) throw new Error(`List "${listId}" has too many rules (${rules.length}).`);
  const recs = new Int32Array(rules.length * STRIDE);
  const keyHash = new Uint32Array(rules.length);
  const table = new ByteTable();
  const badfilterKeys: string[] = [];
  const freq = new Map<string, number>();
  for (const r of rules) {
    if (r.badfilter || r.cosmeticExemption) continue;
    for (const t of new Set(patternTokens(r.pattern))) freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  const builders = Object.fromEntries(INDEX_KINDS.map((k) => [k, new IndexBuilder()])) as Record<
    IndexKind,
    IndexBuilder
  >;
  rules.forEach((rule, id) => {
    const opts = optionsOf(rule);
    const base = id * STRIDE;
    recs[base + R_FLAGS] = flagsOf(rule, opts !== null);
    recs[base + R_TYPES] = rule.types;
    recs[base + R_LINE] = rule.origin.line;
    const [rawOff, rawLen] = table.add(rule.raw);
    recs[base + R_RAW_OFF] = rawOff;
    recs[base + R_RAW_LEN] = rawLen;
    const pat = patternText(rule.pattern);
    // Most patterns are a substring of the raw text: point into it instead of storing a copy.
    const at = pat === '' ? -1 : rule.raw.indexOf(pat);
    if (at >= 0 && rawLen === rule.raw.length) {
      recs[base + R_PAT_OFF] = rawOff + at;
      recs[base + R_PAT_LEN] = pat.length;
    } else {
      const [o, l] = table.add(pat, true);
      recs[base + R_PAT_OFF] = o;
      recs[base + R_PAT_LEN] = l;
    }
    if (opts) {
      const [o, l] = table.add(JSON.stringify(opts), true);
      recs[base + R_OPT_OFF] = o;
      recs[base + R_OPT_LEN] = l;
    }
    const key = networkRuleKey(rule);
    keyHash[id] = hash31(key);
    if (rule.badfilter) badfilterKeys.push(key);
    for (const kind of indexKindsOf(rule)) builders[kind].add(id, rule, freq);
  });
  return {
    listId,
    layer,
    size: rules.length,
    recs,
    keyHash,
    bytes: table.finish(),
    badfilterKeys,
    indexes: Object.fromEntries(INDEX_KINDS.map((k) => [k, builders[k].finish()])) as Record<
      IndexKind,
      IndexData
    >,
  };
}

/** Splits rules by list (and layer) and compiles a segment for each, in first-seen order. */
export function compileSegments(rules: readonly NetworkRule[]): Segment[] {
  const groups = new Map<string, NetworkRule[]>();
  for (const r of rules) {
    const k = `${r.origin.layer}\u0000${r.origin.listId}`;
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  return [...groups.values()].map((g) => compileSegment(g[0]!.origin.listId, g[0]!.origin.layer, g));
}

// --- serialisation -------------------------------------------------------------

type SectionType = 'i32' | 'u32' | 'u8' | 'f64';
interface SectionInfo {
  name: string;
  type: SectionType;
  offset: number;
  length: number;
}
interface Header {
  listId: string;
  layer: RuleLayer;
  size: number;
  badfilterKeys: string[];
  sections: SectionInfo[];
}

const CTORS = { i32: Int32Array, u32: Uint32Array, u8: Uint8Array, f64: Float64Array } as const;
const align8 = (n: number) => (n + 7) & ~7;

function sectionsOf(s: Segment): [string, SectionType, ArrayBufferView & { length: number }][] {
  const out: [string, SectionType, ArrayBufferView & { length: number }][] = [
    ['recs', 'i32', s.recs],
    ['keyHash', 'u32', s.keyHash],
    ['bytes', 'u8', s.bytes],
  ];
  for (const k of INDEX_KINDS) {
    const ix = s.indexes[k];
    out.push([`${k}.host`, 'f64', ix.host], [`${k}.token`, 'f64', ix.token]);
    out.push([`${k}.context`, 'f64', ix.context], [`${k}.generic`, 'u32', ix.generic]);
  }
  return out;
}

/** One ArrayBuffer: magic, version, header length, JSON header, then 8-aligned sections. */
export function serializeSegment(s: Segment): ArrayBuffer {
  const parts = sectionsOf(s);
  const infos: SectionInfo[] = [];
  let offset = 0;
  for (const [name, type, view] of parts) {
    infos.push({ name, type, offset, length: view.length });
    offset = align8(offset + view.byteLength);
  }
  const header: Header = {
    listId: s.listId,
    layer: s.layer,
    size: s.size,
    badfilterKeys: s.badfilterKeys,
    sections: infos,
  };
  const headerBytes = encoder.encode(JSON.stringify(header));
  const dataStart = align8(12 + headerBytes.length);
  const buf = new ArrayBuffer(dataStart + offset);
  const dv = new DataView(buf);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, SEGMENT_FORMAT_VERSION, true);
  dv.setUint32(8, headerBytes.length, true);
  new Uint8Array(buf, 12, headerBytes.length).set(headerBytes);
  parts.forEach(([, , view], i) => {
    const info = infos[i]!;
    new Uint8Array(buf, dataStart + info.offset, view.byteLength).set(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
    );
  });
  return buf;
}

/**
 * Reads a serialised segment without copying its arrays. Throws on a foreign,
 * outdated or truncated buffer; callers then rebuild the segment from its list.
 */
export function deserializeSegment(buf: ArrayBuffer): Segment {
  if (buf.byteLength < 12) throw new Error('Segment is truncated.');
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('Not a NoAd segment.');
  const version = dv.getUint32(4, true);
  if (version !== SEGMENT_FORMAT_VERSION) throw new Error(`Segment format ${version} is not supported.`);
  const headerLen = dv.getUint32(8, true);
  if (12 + headerLen > buf.byteLength) throw new Error('Segment header is truncated.');
  const header = JSON.parse(decoder.decode(new Uint8Array(buf, 12, headerLen))) as Header;
  const dataStart = align8(12 + headerLen);
  const views = new Map<string, ArrayBufferView>();
  for (const s of header.sections) {
    const Ctor = CTORS[s.type];
    if (!Ctor || s.offset % 8 !== 0) throw new Error(`Bad section ${s.name}.`);
    const start = dataStart + s.offset;
    if (start + s.length * Ctor.BYTES_PER_ELEMENT > buf.byteLength)
      throw new Error(`Section ${s.name} is truncated.`);
    views.set(s.name, new Ctor(buf, start, s.length));
  }
  const get = <T>(name: string): T => {
    const v = views.get(name);
    if (!v) throw new Error(`Segment section ${name} is missing.`);
    return v as T;
  };
  const seg: Segment = {
    listId: header.listId,
    layer: header.layer,
    size: header.size,
    recs: get<Int32Array>('recs'),
    keyHash: get<Uint32Array>('keyHash'),
    bytes: get<Uint8Array>('bytes'),
    badfilterKeys: header.badfilterKeys,
    indexes: Object.fromEntries(
      INDEX_KINDS.map((k) => [
        k,
        {
          host: get<Float64Array>(`${k}.host`),
          token: get<Float64Array>(`${k}.token`),
          context: get<Float64Array>(`${k}.context`),
          generic: get<Uint32Array>(`${k}.generic`),
        },
      ]),
    ) as Record<IndexKind, IndexData>,
  };
  if (seg.recs.length !== seg.size * STRIDE || seg.keyHash.length !== seg.size) {
    throw new Error('Segment record count does not match its header.');
  }
  return seg;
}
