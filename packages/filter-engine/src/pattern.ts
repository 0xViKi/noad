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
  if (pattern.kind === 'regex') return regexTokens(pattern.source);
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

/**
 * Whole URL tokens a regex requires. Only the top level is read (a top-level
 * `|` gives up); a run of literal token characters counts if every character
 * is unquantified and both neighbours are unquantified literal non-token
 * characters (`\.`, `/`, `-`, …), so the URL token is exactly that run.
 */
export function regexTokens(source: string): string[] {
  type Atom = { kind: 'tok' | 'sep'; ch: string } | { kind: 'other' };
  const atoms: Atom[] = [];
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i] as string;
    if (c === '\\') {
      i++;
      const n = source[i] ?? '';
      if (/[a-zA-Z0-9]/.test(n)) {
        // \d, \w, \b, \1, \x41, \u{…}, \p{…}, \k<…>: never a fixed token character.
        if (n === 'x') i += 2;
        else if (n === 'u' && source[i + 1] !== '{') i += 4;
        else if (n === 'c') i += 1;
        else if ((n === 'u' || n === 'p' || n === 'P') && source[i + 1] === '{')
          i = Math.max(i, source.indexOf('}', i));
        else if (n === 'k' && source[i + 1] === '<') i = Math.max(i, source.indexOf('>', i));
        if (depth === 0) atoms.push({ kind: 'other' });
      } else if (depth === 0) {
        atoms.push({ kind: 'sep', ch: n });
      }
      continue;
    }
    if (c === '[') {
      i++;
      if (source[i] === '^') i++;
      if (source[i] === ']') i++;
      while (i < source.length && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      if (depth === 0) atoms.push({ kind: 'other' });
      continue;
    }
    if (c === '(') {
      if (depth === 0) atoms.push({ kind: 'other' });
      depth++;
      continue;
    }
    if (c === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) continue;
    if (c === '|') return [];
    if (c === '*' || c === '+' || c === '?' || c === '{') {
      // The previous atom is quantified: no longer a fixed character.
      if (atoms.length > 0) atoms[atoms.length - 1] = { kind: 'other' };
      if (c === '{') {
        const close = source.indexOf('}', i);
        if (close > i) i = close;
      }
      continue;
    }
    if (c === '^' || c === '$' || c === '.') {
      atoms.push({ kind: 'other' });
      continue;
    }
    const lower = c.toLowerCase();
    atoms.push(TOKEN_CHAR.test(lower) ? { kind: 'tok', ch: lower } : { kind: 'sep', ch: c });
  }
  const out: string[] = [];
  let i = 0;
  while (i < atoms.length) {
    if (atoms[i]?.kind !== 'tok') {
      i++;
      continue;
    }
    let j = i;
    let run = '';
    for (let a = atoms[j]; a?.kind === 'tok'; a = atoms[++j]) run += a.ch;
    if (atoms[i - 1]?.kind === 'sep' && atoms[j]?.kind === 'sep' && run.length >= 2) out.push(run);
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
