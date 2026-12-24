/**
 * NoAd's own filter lists: small lists kept in this repository (`filters/`)
 * for domains the big lists miss. Every NoAd downloads them (`! Expires: 1
 * day`) and ships a copy, so they work before the first download.
 *
 * The format is plain adblock syntax with one rule: every entry starts with
 * a `! why` comment line (what the domain is, where it was seen, when), then
 * its rules. Newest entries first. The helpers here read, check and add
 * entries; the CLI (`noad extras`), the dashboard and the tests use them.
 *
 * No package imports (relative only): build scripts execute this file with Node.
 */

export const NOAD_LIST_KINDS = ['ads', 'privacy', 'malware', 'miners'] as const;
export type NoAdListKind = (typeof NOAD_LIST_KINDS)[number];

export interface NoAdListInfo {
  kind: NoAdListKind;
  /** Catalogue id, DNR ruleset id and snapshot name. */
  id: string;
  /** File name in `filters/`. */
  file: string;
  title: string;
  description: string;
  /** Catalogue category: decides the statistics bucket (security counts as Threats). */
  category: 'ads' | 'privacy' | 'security';
  /** What an entry blocks, in words (dashboard and README). */
  blocks: string;
}

export const NOAD_LISTS: Readonly<Record<NoAdListKind, NoAdListInfo>> = {
  ads: {
    kind: 'ads',
    id: 'noad-ads',
    file: 'noad-ads.txt',
    title: 'NoAd – ad domains',
    description: 'Ad domains the big lists miss. Blocked on every site, also as pop-ups.',
    category: 'ads',
    blocks: 'requests and pop-ups',
  },
  privacy: {
    kind: 'privacy',
    id: 'noad-privacy',
    file: 'noad-privacy.txt',
    title: 'NoAd – trackers',
    description: 'Tracking and analytics domains the big lists miss.',
    category: 'privacy',
    blocks: 'requests',
  },
  malware: {
    kind: 'malware',
    id: 'noad-malware',
    file: 'noad-malware.txt',
    title: 'NoAd – malware and scams',
    description: 'Malware, phishing and scam domains. Opening one shows the NoAd blocked page.',
    category: 'security',
    blocks: 'requests, and opening the site',
  },
  miners: {
    kind: 'miners',
    id: 'noad-miners',
    file: 'noad-miners.txt',
    title: 'NoAd – crypto miners',
    description: 'In-browser crypto mining scripts and pools.',
    category: 'security',
    blocks: 'requests',
  },
};

export const NOAD_LIST_IDS: readonly string[] = NOAD_LIST_KINDS.map((k) => NOAD_LISTS[k].id);

/** True for one of NoAd's own lists. */
export function isNoAdList(id: string): boolean {
  return NOAD_LIST_IDS.includes(id);
}

export function noAdListById(id: string): NoAdListInfo | undefined {
  return NOAD_LIST_KINDS.map((k) => NOAD_LISTS[k]).find((l) => l.id === id);
}

export const NOAD_REPO = 'https://github.com/0xViKi/noad';
export const NOAD_FILTERS_URL = 'https://raw.githubusercontent.com/0xViKi/noad/main/filters';
export const NOAD_FILTERS_PAGE = `${NOAD_REPO}/tree/main/filters`;
export const NOAD_LIST_LICENSE = 'GPL-3.0-or-later';

/** The rules an entry for `domain` gets in a list of this kind. */
export function noAdRules(domain: string, kind: NoAdListKind): string[] {
  if (kind === 'ads') return [`||${domain}^`, `||${domain}^$popup`];
  if (kind === 'malware') return [`||${domain}^$all`];
  return [`||${domain}^`];
}

/** A hostname (lower case, at least two labels, no wildcard). */
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

export function isValidDomain(domain: string): boolean {
  return DOMAIN.test(domain);
}

export interface NoAdEntry {
  domain: string;
  /** The `! why` text (lines joined with a space). */
  why: string;
  /** `YYYY-MM` or `YYYY-MM-DD` found in the why text, if any. */
  seen: string | null;
  rules: string[];
  /** 1-based line of the first why line. */
  line: number;
}

export interface NoAdHeader {
  title: string | null;
  description: string | null;
  homepage: string | null;
  license: string | null;
  expires: string | null;
  version: string | null;
}

const HEADER_KEYS = ['Title', 'Description', 'Homepage', 'License', 'Expires', 'Version', 'Format'];
const headerLine = (line: string) => new RegExp(`^!\\s*(${HEADER_KEYS.join('|')}):`, 'i').test(line);

/** Reads a NoAd list: its header and its entries, in file order. */
export function parseNoAdList(text: string): { header: NoAdHeader; entries: NoAdEntry[] } {
  const header: NoAdHeader = {
    title: null,
    description: null,
    homepage: null,
    license: null,
    expires: null,
    version: null,
  };
  const entries: NoAdEntry[] = [];
  let why: string[] = [];
  let whyLine = 0;
  let current: NoAdEntry | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === '') {
      why = [];
      return;
    }
    if (line.startsWith('!')) {
      const h = /^!\s*([A-Za-z]+):\s*(.*)$/.exec(line);
      if (h && headerLine(line)) {
        const key = h[1]!.toLowerCase() as keyof NoAdHeader;
        if (key in header) header[key] = h[2]!.trim() || null;
        return;
      }
      if (current) current = null;
      const body = line.replace(/^!\s?/, '').trim();
      if (body === '' || body.startsWith('(')) return; // decoration and "(empty …)" notes
      if (why.length === 0) whyLine = i + 1;
      why.push(body);
      return;
    }
    if (current === null) {
      const domain = /^\|\|([^/^$*|]+)\^/.exec(line)?.[1] ?? '';
      const text = why.join(' ');
      current = {
        domain,
        why: text,
        seen: /\b(\d{4}-\d{2}(?:-\d{2})?)\b/.exec(text)?.[1] ?? null,
        rules: [],
        line: why.length > 0 ? whyLine : i + 1,
      };
      entries.push(current);
      why = [];
    }
    current.rules.push(line);
  });
  return { header, entries };
}

/** What is wrong with a NoAd list file; empty when it is fine. */
export function lintNoAdList(kind: NoAdListKind, text: string): string[] {
  const info = NOAD_LISTS[kind];
  const out: string[] = [];
  const { header, entries } = parseNoAdList(text);
  if (header.title !== info.title)
    out.push(`Title must be "${info.title}" (found ${header.title ?? 'none'}).`);
  if (header.license !== NOAD_LIST_LICENSE) out.push(`License must be ${NOAD_LIST_LICENSE}.`);
  if (header.expires !== '1 day') out.push('Expires must be "1 day".');
  if (header.homepage !== NOAD_REPO) out.push(`Homepage must be ${NOAD_REPO}.`);
  if (!header.version || !/^\d{4}\.\d{1,2}\.\d{1,2}\.\d+$/.test(header.version))
    out.push('Version must be YYYY.M.D.N.');
  const seen = new Set<string>();
  for (const e of entries) {
    const at = `line ${e.line}`;
    if (e.why === '') out.push(`${at}: the entry has no "! why" line above its rules.`);
    if (!isValidDomain(e.domain)) out.push(`${at}: "${e.rules[0]}" does not start with ||domain^.`);
    else if (seen.has(e.domain)) out.push(`${at}: ${e.domain} is listed twice.`);
    seen.add(e.domain);
    for (const r of e.rules) {
      const d = /^\|\|([^/^$*|]+)\^/.exec(r)?.[1];
      if (d !== e.domain) out.push(`${at}: "${r}" is not a rule for ${e.domain}.`);
      else if (/[$,]redirect(-rule)?=/.test(r))
        out.push(`${at}: "${r}" uses a redirect; NoAd lists only block.`);
    }
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Adds an entry at the top (newest first) and raises the Version line
 * (`YYYY.M.D.N`: N counts the changes made that day). Throws if the domain
 * is invalid or already listed.
 */
export function addNoAdEntry(
  kind: NoAdListKind,
  text: string,
  entry: { domain: string; why: string },
  now: Date,
): string {
  const domain = entry.domain.trim().toLowerCase().replace(/\.$/, '');
  if (!isValidDomain(domain)) throw new Error(`"${entry.domain}" is not a domain name.`);
  const why = entry.why.replace(/\s+/g, ' ').trim();
  if (why === '') throw new Error('Say why the domain is listed (--why).');
  const { entries } = parseNoAdList(text);
  if (entries.some((e) => e.domain === domain))
    throw new Error(`${domain} is already in ${NOAD_LISTS[kind].file}.`);
  const date = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  const block = [`! ${domain} · ${why} Seen ${date}.`, ...noAdRules(domain, kind)].join('\n');

  const lines = text.replace(/\s+$/, '').split('\n');
  // The entry goes after the header and its trailing blank line, before any other line.
  let at = 0;
  while (at < lines.length && (lines[at]!.trim() === '' || headerLine(lines[at]!.trim()))) at++;
  // Drop the "(empty: …)" note of an empty list.
  const rest = lines.slice(at).filter((l) => !/^!\s*\(empty/.test(l.trim()));
  const head = lines.slice(0, at);
  while (head.length > 0 && head[head.length - 1]!.trim() === '') head.pop();

  const today = `${now.getUTCFullYear()}.${now.getUTCMonth() + 1}.${now.getUTCDate()}`;
  const bumped = head.map((l) => {
    const m = /^!\s*Version:\s*(\d{4}\.\d{1,2}\.\d{1,2})\.(\d+)\s*$/.exec(l.trim());
    if (!m) return l;
    return `! Version: ${today}.${m[1] === today ? Number(m[2]) + 1 : 1}`;
  });
  return `${[...bumped, '', block, ...(rest.length > 0 ? ['', ...rest] : [])].join('\n')}\n`;
}

/** The header every NoAd list file starts with. */
export function noAdListHeader(kind: NoAdListKind, version: string): string {
  const info = NOAD_LISTS[kind];
  return [
    `! Title: ${info.title}`,
    `! Description: ${info.description}`,
    `! Homepage: ${NOAD_REPO}`,
    `! License: ${NOAD_LIST_LICENSE}`,
    '! Expires: 1 day',
    `! Version: ${version}`,
    '! Format: one entry = a "! why" line, then its rules. Newest first.',
  ].join('\n');
}
