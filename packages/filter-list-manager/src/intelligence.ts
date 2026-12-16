/**
 * List intelligence (ARCHITECTURE §8): what each list contributes, how lists
 * overlap, and warnings worth a look. Computed from the parsed rules, never
 * acted on automatically.
 *
 * Rules are compared after normalisation: two rules are "the same" when the
 * parser produces the same rule from them (option order, letter case of
 * options and similar spelling differences do not matter). Each normalised
 * rule is reduced to a 53-bit hash, so counts can be off by a handful of
 * collisions in a million rules.
 */
import type {
  ListInsight,
  ListIntelligence,
  ListOverlap,
  ListWarning,
  NetworkRule,
} from '@noad/shared-types';
import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';

export interface ListProfile {
  id: string;
  bytes: number;
  network: number;
  cosmetic: number;
  exceptions: number;
  dropped: number;
  /** Rules that repeat a rule earlier in the same list. */
  duplicatesWithin: number;
  /** Exceptions that allow (nearly) everything, everywhere. */
  broadExceptions: number;
  /** The list's `! Expires:` interval, if stated. */
  expiresMs: number | null;
  /** Sorted, distinct rule hashes. */
  keys: Float64Array;
}

export interface ListContext {
  id: string;
  title: string;
  /** Where updates come from; null for a file import. */
  url: string | null;
  source: 'bundled' | 'download' | 'file';
  /** When the version in use was fetched. */
  fetchedAt: number | null;
  /** The list's own `! Expires:` interval, if it states one. */
  expiresMs: number | null;
  /**
   * A catalogue list, reviewed when it was added. Unbreak lists are mostly
   * exceptions by design, so the exception heuristics apply to other lists only.
   */
  curated: boolean;
}

const DAY = 86_400_000;
/** A list this much older than its update interval (and at least a week old) is stale. */
const STALE_FACTOR = 3;
const DEFAULT_INTERVAL = 4 * DAY;
const OVERSIZED_RULES = 200_000;
const OVERSIZED_BYTES = 10 * 1024 * 1024;
const DUPLICATE_LIST_JACCARD = 0.9;
const OVERLAP_JACCARD = 0.3;
const MIN_OVERLAP_RULES = 100;

// ------------------------------------------------------------- hashing ----

/** Two FNV-1a variants combined into a 53-bit integer (exact in a double). */
function hash53(s: string): number {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return (a >>> 0) * 0x200000 + ((b >>> 0) & 0x1fffff);
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(canonical);
    return items.every((x) => typeof x === 'string') ? [...items].sort() : items;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) {
      if (k === 'origin' || k === 'raw') continue;
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = canonical(v);
    }
    return out;
  }
  return value;
}

/** The identity of a parsed rule, independent of how it was spelled and where it came from. */
export function ruleKey(kind: 'n' | 'c', rule: object): number {
  return hash53(kind + JSON.stringify(canonical(rule)));
}

function isBroadException(r: NetworkRule): boolean {
  if (!r.exception) return false;
  if ((r.initiatorDomains?.include.length ?? 0) > 0 || (r.requestDomains?.include.length ?? 0) > 0) {
    return false;
  }
  const p = r.pattern;
  if (p.kind === 'any') return true;
  if (p.kind === 'hostname') return !p.hostname.includes('.');
  if (p.kind === 'wildcard') {
    // What is left once separators, wildcards and a bare scheme are taken away.
    const core = p.value.replace(/[*^|]/g, '').replace(/^(?:https?|wss?)?:?\/*/i, '');
    return core.length < 4;
  }
  return false;
}

// ------------------------------------------------------------ profiles ----

/** Parses a list once and keeps only what the analysis needs. */
export function profileList(id: string, text: string): ListProfile {
  const parsed = parseList(text, {
    listId: id,
    layer: 'subscription',
    env: defaultPreprocessorEnv('chromium', 'dnr'),
    maxDiagnostics: 0,
  });
  const all = new Float64Array(parsed.network.length + parsed.cosmetic.length);
  let n = 0;
  let exceptions = 0;
  let broadExceptions = 0;
  for (const r of parsed.network) {
    all[n++] = ruleKey('n', r);
    if (r.exception) exceptions++;
    if (isBroadException(r)) broadExceptions++;
  }
  for (const r of parsed.cosmetic) {
    all[n++] = ruleKey('c', r);
    if (r.exception) exceptions++;
  }
  all.sort();
  let distinct = 0;
  for (let i = 0; i < all.length; i++) if (i === 0 || all[i] !== all[i - 1]) all[distinct++] = all[i]!;
  return {
    id,
    bytes: new TextEncoder().encode(text).length,
    network: parsed.network.length,
    cosmetic: parsed.cosmetic.length,
    exceptions,
    dropped: parsed.stats.dropped,
    duplicatesWithin: all.length - distinct,
    broadExceptions,
    expiresMs: parsed.metadata.expiresMs ?? null,
    keys: all.slice(0, distinct),
  };
}

/** Rules two sorted key arrays share. */
function intersectionSize(a: Float64Array, b: Float64Array): number {
  let i = 0;
  let j = 0;
  let n = 0;
  while (i < a.length && j < b.length) {
    const x = a[i]!;
    const y = b[j]!;
    if (x === y) {
      n++;
      i++;
      j++;
    } else if (x < y) i++;
    else j++;
  }
  return n;
}

// ------------------------------------------------------------- analysis ----

export function analyzeLists(
  profiles: readonly ListProfile[],
  context: readonly ListContext[],
  now: number,
): ListIntelligence {
  const ctx = new Map(context.map((c) => [c.id, c]));
  const title = (id: string) => ctx.get(id)?.title ?? id;

  // Every distinct rule across the lists, with how many lists have it.
  let total = 0;
  for (const p of profiles) total += p.keys.length;
  const merged = new Float64Array(total);
  let o = 0;
  for (const p of profiles) {
    merged.set(p.keys, o);
    o += p.keys.length;
  }
  merged.sort();
  const uniq: number[] = [];
  const counts: number[] = [];
  for (let i = 0; i < merged.length; i++) {
    if (i > 0 && merged[i] === merged[i - 1]) counts[counts.length - 1]!++;
    else {
      uniq.push(merged[i]!);
      counts.push(1);
    }
  }

  const lists: ListInsight[] = profiles.map((p) => {
    // Walk the list's keys against the global table.
    let shared = 0;
    let j = 0;
    for (let i = 0; i < p.keys.length; i++) {
      const k = p.keys[i]!;
      while (uniq[j]! < k) j++;
      if (counts[j]! > 1) shared++;
    }
    return {
      id: p.id,
      rules: p.network + p.cosmetic,
      network: p.network,
      cosmetic: p.cosmetic,
      exceptions: p.exceptions,
      dropped: p.dropped,
      duplicatesWithin: p.duplicatesWithin,
      sharedWithOthers: shared,
      unique: p.keys.length - shared,
      share: uniq.length === 0 ? 0 : p.keys.length / uniq.length,
    };
  });
  lists.sort((a, b) => b.rules - a.rules);

  const overlaps: ListOverlap[] = [];
  const warnings: ListWarning[] = [];
  for (let x = 0; x < profiles.length; x++) {
    for (let y = x + 1; y < profiles.length; y++) {
      const a = profiles[x]!;
      const b = profiles[y]!;
      const shared = intersectionSize(a.keys, b.keys);
      const union = a.keys.length + b.keys.length - shared;
      const jaccard = union === 0 ? 0 : shared / union;
      // The smaller list's share inside the bigger one: a subset is redundant even if small.
      const contained =
        Math.min(a.keys.length, b.keys.length) === 0 ? 0 : shared / Math.min(a.keys.length, b.keys.length);
      if (shared < MIN_OVERLAP_RULES || (jaccard < OVERLAP_JACCARD && contained < 0.8)) continue;
      overlaps.push({ a: a.id, b: b.id, shared, jaccard, contained });
      const pair = `${title(a.id)} and ${title(b.id)}`;
      if (jaccard >= DUPLICATE_LIST_JACCARD) {
        warnings.push({
          code: 'duplicate-list',
          severity: 'warning',
          listIds: [a.id, b.id],
          message: `${pair} are nearly the same list (${pct(jaccard)} of their rules in common). One of them is enough.`,
        });
      } else if (contained >= 0.8) {
        const small = a.keys.length <= b.keys.length ? a : b;
        const big = small === a ? b : a;
        warnings.push({
          code: 'overlap',
          severity: 'info',
          listIds: [small.id, big.id],
          message: `${pct(contained)} of ${title(small.id)} is already in ${title(big.id)}.`,
        });
      } else {
        warnings.push({
          code: 'overlap',
          severity: 'info',
          listIds: [a.id, b.id],
          message: `${pair} share ${pct(jaccard)} of their rules.`,
        });
      }
    }
  }
  overlaps.sort((p, q) => q.jaccard - p.jaccard);

  for (const p of profiles) {
    const c = ctx.get(p.id);
    const name = title(p.id);
    const rules = p.network + p.cosmetic;
    const content = rules + p.dropped;
    if (p.dropped >= 50 && p.dropped / content >= 0.1) {
      warnings.push({
        code: 'invalid-rules',
        severity: 'info',
        listIds: [p.id],
        message: `${name}: ${p.dropped.toLocaleString('en')} lines (${pct(p.dropped / content)}) are invalid or unsupported and are ignored.`,
      });
    }
    if (p.duplicatesWithin >= 50 && p.duplicatesWithin / Math.max(rules, 1) >= 0.05) {
      warnings.push({
        code: 'internal-duplicates',
        severity: 'info',
        listIds: [p.id],
        message: `${name} repeats ${p.duplicatesWithin.toLocaleString('en')} of its own rules.`,
      });
    }
    if (rules > OVERSIZED_RULES || p.bytes > OVERSIZED_BYTES) {
      warnings.push({
        code: 'oversized',
        severity: 'info',
        listIds: [p.id],
        message: `${name} is very large (${rules.toLocaleString('en')} rules, ${(p.bytes / 1048576).toFixed(1)} MiB): it costs memory and start-up time.`,
      });
    }
    if (c?.fetchedAt != null) {
      const interval = c.expiresMs ?? p.expiresMs ?? DEFAULT_INTERVAL;
      const age = now - c.fetchedAt;
      if (age > Math.max(7 * DAY, STALE_FACTOR * interval)) {
        warnings.push({
          code: 'stale',
          severity: c.source === 'file' ? 'info' : 'warning',
          listIds: [p.id],
          message:
            c.source === 'file'
              ? `${name} was imported from a file ${Math.floor(age / DAY)} days ago and does not update itself.`
              : `${name} is ${Math.floor(age / DAY)} days old; it expects an update every ${formatInterval(interval)}.`,
        });
      }
    }
    if (c?.url?.startsWith('http:')) {
      warnings.push({
        code: 'suspicious-source',
        severity: 'info',
        listIds: [p.id],
        message: `${name} is downloaded over plain HTTP from this computer (${new URL(c.url).host}).`,
      });
    }
    if (
      !c?.curated &&
      (p.broadExceptions >= 3 || (p.network >= 20 && p.exceptions / Math.max(rules, 1) >= 0.5))
    ) {
      warnings.push({
        code: 'suspicious-source',
        severity: 'warning',
        listIds: [p.id],
        message:
          p.broadExceptions >= 3
            ? `${name} has ${p.broadExceptions} exceptions that allow almost everything on every site. They can switch blocking off.`
            : `${name} is mostly exceptions (${pct(p.exceptions / rules)}): it unblocks more than it blocks.`,
      });
    }
  }
  return { computedAt: now, totalUnique: uniq.length, lists, overlaps, warnings, notAnalysed: [] };
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function formatInterval(ms: number): string {
  return ms >= DAY ? `${Math.round(ms / DAY)} days` : `${Math.round(ms / 3_600_000)} hours`;
}
