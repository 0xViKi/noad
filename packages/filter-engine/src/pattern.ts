/** Pattern compilation and tokenisation. */
import type { NetworkPattern } from '@noad/shared-types';

/** Characters that form URL tokens. Separators (`^`) never match these. */
const TOKEN_CHAR = /[a-z0-9%]/;
const URL_TOKEN = /[a-z0-9%]{2,}/g;

/** Tokens too common in URLs to be useful as an index key (as in uBO). */
const BAD_TOKENS = new Set([
  'com',
  'http',
  'https',
  'icon',
  'images',
  'img',
  'js',
  'net',
  'news',
  'www',
  'org',
]);

/** Distinct tokens of a lowercased URL. */
export function urlTokens(lowerUrl: string): string[] {
  return [...new Set(lowerUrl.match(URL_TOKEN) ?? [])];
}

/**
 * Tokens a URL matching this pattern must contain as whole tokens. A run of
 * token characters qualifies only if both ends are fixed boundaries, so the
 * URL cannot extend it (e.g. `ads` in `/ads/` but not in `*ads*`).
 */
export function patternTokens(pattern: NetworkPattern): string[] {
  if (pattern.kind !== 'wildcard') return [];
  const v = pattern.value.toLowerCase();
  const out: string[] = [];
  let i = 0;
  while (i < v.length) {
    if (!TOKEN_CHAR.test(v[i] ?? '')) {
      i++;
      continue;
    }
    let j = i;
    while (j < v.length && TOKEN_CHAR.test(v[j] ?? '')) j++;
    const leftOk = i > 0 ? v[i - 1] !== '*' : pattern.anchor !== 'none';
    const rightOk = j < v.length ? v[j] !== '*' : pattern.anchorEnd;
    if (leftOk && rightOk && j - i >= 2) out.push(v.slice(i, j));
    i = j;
  }
  return out;
}

export function isBadToken(token: string): boolean {
  return BAD_TOKENS.has(token);
}

const SEPARATOR = '(?:[^\\w.%-]|$)';
const HOSTNAME_ANCHOR = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^\\/?#]*\\.)?';

function escape(ch: string): string {
  return /[.*+?^${}()|[\]\\/]/.test(ch) ? `\\${ch}` : ch;
}

/** RegExp for a wildcard or regex pattern. Wildcards are tested against the lowercased URL unless match-case. */
export function compilePattern(pattern: NetworkPattern, matchCase: boolean): RegExp | null {
  if (pattern.kind === 'regex') return new RegExp(pattern.source, matchCase ? '' : 'i');
  if (pattern.kind !== 'wildcard') return null;
  let src = pattern.anchor === 'hostname' ? HOSTNAME_ANCHOR : pattern.anchor === 'start' ? '^' : '';
  for (const ch of pattern.value) {
    src += ch === '*' ? '.*' : ch === '^' ? SEPARATOR : escape(ch);
  }
  if (pattern.anchorEnd) src += '$';
  return new RegExp(src);
}
