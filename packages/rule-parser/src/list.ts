/**
 * Whole-list parsing: format detection, metadata, preprocessor directives,
 * hosts files and plain domain lists. Never throws on bad input.
 */
import type { CosmeticRule, NetworkRule, RuleLayer, RuleOrigin } from '@noad/shared-types';
import { looksCosmetic, parseCosmeticFilter } from './cosmetic.ts';
import { normalizeHostname } from './hostname.ts';
import { hostnameRule, parseNetworkFilter } from './network.ts';
import { type Note, note } from './notes.ts';
import { type PreprocessorEnv, evaluateCondition } from './preprocessor.ts';

export type ListFormat = 'adblock' | 'hosts' | 'domains';

export interface ListMetadata {
  title?: string;
  homepage?: string;
  license?: string;
  version?: string;
  lastModified?: string;
  /** Update interval the list asks for, in milliseconds. */
  expiresMs?: number;
}

export interface LineDiagnostic extends Note {
  line: number;
}

export interface ParseStats {
  lines: number;
  comments: number;
  network: number;
  cosmetic: number;
  dropped: number;
  /** Lines inside `!#if` blocks that evaluated to false. */
  skipped: number;
}

export interface ParseListResult {
  format: ListFormat;
  metadata: ListMetadata;
  network: NetworkRule[];
  cosmetic: CosmeticRule[];
  /** Capped at `maxDiagnostics`; `stats.dropped` counts all dropped lines. */
  diagnostics: LineDiagnostic[];
  /**
   * `!#include` targets in active blocks, in order. Relative names in the
   * list's own directory only (as uBO enforces); the list manager fetches them.
   */
  includes: string[];
  stats: ParseStats;
}

export interface ParseListOptions {
  listId: string;
  layer: RuleLayer;
  env: PreprocessorEnv;
  /** Force a format instead of detecting it. */
  format?: ListFormat;
  maxDiagnostics?: number;
}

export const MAX_LINE_LENGTH = 64 * 1024;

const HOSTS_LINE = /^(?:0\.0\.0\.0|127\.0\.0\.1|0|::|::1|255\.255\.255\.255|fe80::1%lo0)\s+(.+)$/;
const IGNORED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  'ip6-localnet',
  'ip6-mcastprefix',
  'ip6-allnodes',
  'ip6-allrouters',
  'ip6-allhosts',
  '0.0.0.0',
]);
const BARE_HOSTNAME = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+\.?$/i;

function splitLines(text: string): string[] {
  return (text.startsWith('﻿') ? text.slice(1) : text).split(/\r\n|\r|\n/);
}

/**
 * Looks at up to 500 non-comment lines. A list is `hosts` or `domains` when
 * at least 90% of them have that shape; anything else is adblock syntax
 * (which also accepts hosts-style lines).
 */
export function detectFormat(text: string): ListFormat {
  let sampled = 0;
  let hosts = 0;
  let domains = 0;
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (
      line === '' ||
      line.startsWith('!') ||
      line.startsWith('# ') ||
      line === '#' ||
      line.startsWith('[')
    ) {
      continue;
    }
    if (line.startsWith('#') && !looksCosmetic(line)) continue;
    sampled++;
    if (HOSTS_LINE.test(line)) hosts++;
    else if (BARE_HOSTNAME.test(line)) domains++;
    if (sampled >= 500) break;
  }
  if (sampled === 0) return 'adblock';
  if (hosts / sampled >= 0.9) return 'hosts';
  if (domains / sampled >= 0.9) return 'domains';
  return 'adblock';
}

const META_KEYS: Readonly<Record<string, keyof ListMetadata>> = {
  title: 'title',
  homepage: 'homepage',
  license: 'license',
  licence: 'license',
  version: 'version',
  'last modified': 'lastModified',
  'last updated': 'lastModified',
  updated: 'lastModified',
  expires: 'expiresMs',
};

export function parseExpires(value: string): number | undefined {
  const m = /^(\d+)\s*(days?|d|hours?|h)\b/i.exec(value.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const hours = /^h/i.test(m[2] ?? '') ? n : n * 24;
  // Clamp to [1 hour, 14 days]; lists sometimes ask for silly values.
  return Math.min(Math.max(hours, 1), 14 * 24) * 3_600_000;
}

function readMetadata(comment: string, meta: ListMetadata): void {
  const m = /^[!#]\s*([A-Za-z ]{2,20}?)\s*:\s*(.+)$/.exec(comment);
  if (!m) return;
  const key = META_KEYS[(m[1] ?? '').toLowerCase()];
  const value = (m[2] ?? '').trim();
  if (key === undefined || value === '' || meta[key] !== undefined) return;
  if (key === 'expiresMs') {
    const ms = parseExpires(value);
    if (ms !== undefined) meta.expiresMs = ms;
  } else {
    meta[key] = value.slice(0, 256);
  }
}

export function parseList(text: string, options: ParseListOptions): ParseListResult {
  const format = options.format ?? detectFormat(text);
  const maxDiagnostics = options.maxDiagnostics ?? 1000;
  const result: ParseListResult = {
    format,
    metadata: {},
    network: [],
    cosmetic: [],
    diagnostics: [],
    includes: [],
    stats: { lines: 0, comments: 0, network: 0, cosmetic: 0, dropped: 0, skipped: 0 },
  };
  const { stats } = result;
  const report = (line: number, n: Note): void => {
    if (result.diagnostics.length < maxDiagnostics) result.diagnostics.push({ ...n, line });
  };
  const drop = (line: number, n: Note): void => {
    stats.dropped++;
    report(line, n);
  };

  // Stack of `!#if` frames: is this block active, and was its condition true?
  const frames: { active: boolean; cond: boolean; parentActive: boolean }[] = [];
  const active = (): boolean => frames.length === 0 || (frames[frames.length - 1]?.active ?? true);

  const lines = splitLines(text);
  stats.lines = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = (lines[i] ?? '').trim();
    if (line === '') continue;

    if (line.startsWith('!#')) {
      stats.comments++;
      const directive = /^!#(if|else|endif|include)\b\s*(.*)$/.exec(line);
      if (!directive) continue;
      const [, kind, arg = ''] = directive;
      if (kind === 'if') {
        const parentActive = active();
        const cond = evaluateCondition(arg, options.env);
        if (cond === null && parentActive) report(lineNo, note('NOAD-P008', line));
        frames.push({ active: parentActive && cond === true, cond: cond === true, parentActive });
      } else if (kind === 'else') {
        const top = frames[frames.length - 1];
        if (!top) report(lineNo, note('NOAD-P008', '!#else without !#if'));
        else top.active = top.parentActive && !top.cond;
      } else if (kind === 'endif') {
        if (frames.pop() === undefined) report(lineNo, note('NOAD-P008', '!#endif without !#if'));
      } else if (active()) {
        const target = arg.trim();
        if (/^[\w.-]+(?:\/[\w.-]+)*$/.test(target) && !target.split('/').includes('..')) {
          result.includes.push(target);
        } else {
          report(lineNo, note('NOAD-P007', target));
        }
      }
      continue;
    }

    if (!active()) {
      stats.skipped++;
      continue;
    }

    if (line.startsWith('!') || (line.startsWith('[') && line.endsWith(']'))) {
      stats.comments++;
      if (lineNo <= 100) readMetadata(line, result.metadata);
      continue;
    }

    if (line.length > MAX_LINE_LENGTH) {
      drop(lineNo, note('NOAD-P012', `${line.length} characters`));
      continue;
    }

    const origin: RuleOrigin = { listId: options.listId, line: lineNo, layer: options.layer };

    if (format !== 'adblock' && line.startsWith('#')) {
      stats.comments++;
      if (lineNo <= 100) readMetadata(line, result.metadata);
      continue;
    }

    const hostsMatch = HOSTS_LINE.exec(line);
    if (hostsMatch) {
      const entries = (hostsMatch[1] ?? '').split('#')[0]?.trim().split(/\s+/) ?? [];
      for (const entry of entries) {
        if (entry === '' || IGNORED_HOSTS.has(entry.toLowerCase())) continue;
        const host = normalizeHostname(entry);
        if (host === null) drop(lineNo, note('NOAD-P011', entry));
        else {
          result.network.push(hostnameRule(host, line, origin));
          stats.network++;
        }
      }
      continue;
    }

    if (format === 'domains' || (format === 'hosts' && BARE_HOSTNAME.test(line))) {
      const entry = line.split('#')[0]?.trim() ?? '';
      const host = normalizeHostname(entry);
      if (host !== null && !IGNORED_HOSTS.has(host)) {
        result.network.push(hostnameRule(host, line, origin));
        stats.network++;
        continue;
      }
      if (format === 'hosts') {
        drop(lineNo, note('NOAD-P011', entry));
        continue;
      }
      // Domain lists sometimes carry adblock-style lines; fall through.
    }
    if (format === 'hosts') {
      drop(lineNo, note('NOAD-P011', line));
      continue;
    }

    const cosmetic = parseCosmeticFilter(line, origin);
    if (cosmetic !== null) {
      if (cosmetic.rule) {
        result.cosmetic.push(cosmetic.rule);
        stats.cosmetic++;
      } else {
        stats.dropped++;
      }
      for (const n of cosmetic.notes) report(lineNo, n);
      continue;
    }
    if (line.startsWith('#')) {
      // `# comment` in adblock lists.
      stats.comments++;
      continue;
    }

    const parsed = parseNetworkFilter(line, origin);
    if (parsed.rule) {
      result.network.push(parsed.rule);
      stats.network++;
    } else {
      stats.dropped++;
    }
    for (const n of parsed.notes) report(lineNo, n);
  }
  return result;
}
