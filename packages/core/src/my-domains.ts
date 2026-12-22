/**
 * "My blocked domains" input: what a person types or imports, checked and
 * reduced to plain host names. Accepts a host name, a web address, a hosts
 * file line (`0.0.0.0 ads.example`) or a uBO domain rule (`||ads.example^`).
 */
import { publicSuffix } from '@noad/filter-engine';

export type DomainCheck = { ok: true; domain: string } | { ok: false; reason: string };

const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const HOSTS_ADDRESSES = new Set(['0.0.0.0', '127.0.0.1', '::', '::1', '::0']);

/** One entry to a host name, or why it is refused. */
export function normalizeDomain(input: string): DomainCheck {
  let s = input.trim().toLowerCase();
  if (s === '') return { ok: false, reason: 'Empty.' };
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) {
    try {
      s = new URL(s).hostname;
    } catch {
      return { ok: false, reason: 'Not a valid web address.' };
    }
  }
  s = s
    .replace(/^\|\|/, '')
    .replace(/\^.*$/, '')
    .replace(/^\*\./, '')
    .replace(/^\./, '')
    .replace(/[/:?#].*$/, '')
    .replace(/\.$/, '');
  if (s === '') return { ok: false, reason: 'Empty.' };
  // International names: the browser's form (punycode).
  if (/[^\x20-\x7e]/.test(s)) {
    try {
      s = new URL(`http://${s}`).hostname;
    } catch {
      return { ok: false, reason: 'Not a valid domain name.' };
    }
  }
  if (IPV4.test(s)) {
    return s.split('.').every((n) => Number(n) <= 255) && !HOSTS_ADDRESSES.has(s)
      ? { ok: true, domain: s }
      : { ok: false, reason: 'Not a usable IP address.' };
  }
  if (!HOST.test(s)) return { ok: false, reason: 'Not a valid domain name (example: ads.example.com).' };
  if (publicSuffix(s) === s) {
    return { ok: false, reason: `"${s}" is a public suffix: blocking it would block every site under it.` };
  }
  return { ok: true, domain: s };
}

/**
 * Domains in an imported text: one per line, hosts files and `||domain^`
 * rules included. Comments (`!`, `#`) and blank lines are skipped; lines that
 * are not a domain are counted as refused.
 */
export function parseDomainText(text: string, max: number): { domains: string[]; refused: string[] } {
  const domains = new Set<string>();
  const refused: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s#.*$/, '').trim();
    if (line === '' || line.startsWith('!') || line.startsWith('#') || line.startsWith('[')) continue;
    const parts = line.split(/\s+/);
    // hosts file: "0.0.0.0 a.example b.example"
    const names = parts.length > 1 && HOSTS_ADDRESSES.has(parts[0]!) ? parts.slice(1) : [line];
    for (const n of names) {
      const c = normalizeDomain(n);
      if (c.ok) domains.add(c.domain);
      else if (refused.length < 20) refused.push(n);
      if (domains.size >= max) return { domains: [...domains], refused };
    }
  }
  return { domains: [...domains], refused };
}

/** The domains in a "My blocked domains" list, from its rules. */
export function domainsOfRules(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split('\n')) {
    const m = /^\|\|([a-z0-9.-]+)\^/.exec(line.trim());
    if (m) out.add(m[1]!);
  }
  return [...out];
}
