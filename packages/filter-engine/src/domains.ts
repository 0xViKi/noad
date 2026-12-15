/** Hostname helpers: registrable domain, party, and `$domain=`-style lists. */
import type { DomainList } from '@noad/shared-types';
import { getDomain, getPublicSuffix } from 'tldts';

const CACHE_LIMIT = 2048;
const domainCache = new Map<string, string>();
const suffixCache = new Map<string, string>();

function cached(cache: Map<string, string>, key: string, compute: () => string): string {
  let v = cache.get(key);
  if (v === undefined) {
    v = compute();
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** eTLD+1, private suffixes included (github.io sites are separate parties). IPs and single labels map to themselves. */
export function registrableDomain(hostname: string): string {
  return cached(domainCache, hostname, () => getDomain(hostname, { allowPrivateDomains: true }) ?? hostname);
}

export function publicSuffix(hostname: string): string {
  return cached(suffixCache, hostname, () => getPublicSuffix(hostname, { allowPrivateDomains: true }) ?? '');
}

export function isThirdParty(requestHost: string, contextHost: string): boolean {
  return registrableDomain(requestHost) !== registrableDomain(contextHost);
}

/** `a.b.example.com` → `a.b.example.com`, `b.example.com`, `example.com`, `com`. */
export function* hostnameSuffixes(hostname: string): Generator<string> {
  let h = hostname;
  for (;;) {
    yield h;
    const dot = h.indexOf('.');
    if (dot === -1) return;
    h = h.slice(dot + 1);
  }
}

/**
 * Keys a hostname can be listed under: itself, its parents, and entity forms
 * (`example.*` for `www.example.co.uk`). Most specific first.
 */
export function* domainKeys(hostname: string): Generator<string> {
  const ps = publicSuffix(hostname);
  for (const s of hostnameSuffixes(hostname)) {
    yield s;
    if (ps !== '' && s.length > ps.length + 1 && s.endsWith(`.${ps}`)) {
      yield `${s.slice(0, s.length - ps.length - 1)}.*`;
    }
  }
}

export interface CompiledDomainList {
  include: ReadonlySet<string>;
  exclude: ReadonlySet<string>;
}

export function compileDomainList(list: DomainList): CompiledDomainList {
  return { include: new Set(list.include), exclude: new Set(list.exclude) };
}

/** Materialised {@link domainKeys}, computed once per request. */
export function domainKeyList(hostname: string): string[] {
  return [...domainKeys(hostname)];
}

/**
 * The most specific listed entry decides; with no entry, the list matches only
 * if it has no includes. `keys` comes from {@link domainKeyList}.
 */
export function domainListMatches(list: CompiledDomainList, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (list.exclude.has(key)) return false;
    if (list.include.has(key)) return true;
  }
  return list.include.size === 0;
}

export function hostnameInSet(set: ReadonlySet<string>, suffixes: readonly string[]): boolean {
  for (const s of suffixes) if (set.has(s)) return true;
  return false;
}
