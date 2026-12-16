/**
 * Cosmetic filter classification: element hiding, procedural, style
 * injection, removal, scriptlets and HTML filtering, for ABP, uBO and AdGuard
 * separators. Selector validity is checked later, in the cosmetic engine,
 * where a real DOM parser is available.
 */
import type { CosmeticKind, CosmeticRule, DomainList, RuleOrigin } from '@noad/shared-types';
import { normalizeDomainEntry } from './hostname.ts';
import { type Note, note } from './notes.ts';

/** `domains` + separator + body. Domains cannot contain `#` or `$`. */
const COSMETIC = /^([^#$]*)(#@?(?:\?|\$\??|%)?#|\$@?\$)(.*)$/s;
const DOMAIN_PREFIX = /^[a-z0-9.*~,_\-\u0080-￿]*$/i;
/** uBO's `host>>` (the host and the frames it embeds): recognised, not supported yet. */
const FRAME_DOMAIN_PREFIX = /^[a-z0-9.*~,_\-\u0080-￿>]*>>[a-z0-9.*~,_\-\u0080-￿>]*$/i;

const PROCEDURAL_OPERATORS = [
  ':has-text(',
  ':-abp-has(',
  ':-abp-contains(',
  ':-abp-properties(',
  ':contains(',
  ':matches-css(',
  ':matches-css-before(',
  ':matches-css-after(',
  ':matches-attr(',
  ':matches-path(',
  ':matches-prop(',
  ':matches-media(',
  ':min-text-length(',
  ':upward(',
  ':nth-ancestor(',
  ':xpath(',
  ':watch-attr(',
  ':others(',
  ':if(',
  ':if-not(',
  ':remove-attr(',
  ':remove-class(',
  ':shadow-dom(',
  '[-ext-',
];

export type CosmeticParseResult = { rule: CosmeticRule; notes: Note[] } | { rule: null; notes: Note[] };

/** True when the line has a cosmetic separator after a valid domain prefix. */
export function looksCosmetic(line: string): boolean {
  const m = COSMETIC.exec(line);
  return m !== null && DOMAIN_PREFIX.test(m[1] ?? '');
}

function classifySelector(body: string): CosmeticKind {
  if (/:remove\(\)$/.test(body)) return 'remove';
  if (/:style\(.*\)$/s.test(body)) return 'style';
  const lower = body.toLowerCase();
  return PROCEDURAL_OPERATORS.some((op) => lower.includes(op)) ? 'procedural' : 'hide';
}

function stripQuoted(s: string): string {
  return s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
}

/** Returns null when the line is not cosmetic at all (so the caller tries network syntax). */
export function parseCosmeticFilter(line: string, origin: RuleOrigin): CosmeticParseResult | null {
  if (/^\[\$[^\]]*\][^#$]*(?:#@?(?:\?|\$\??|%)?#|\$@?\$)/.test(line)) {
    return { rule: null, notes: [note('NOAD-P002', 'AdGuard [$...] cosmetic modifiers')] };
  }
  const m = COSMETIC.exec(line);
  if (m === null) return null;
  const prefix = m[1] ?? '';
  const sep = m[2] ?? '';
  let body = (m[3] ?? '').trim();

  if (FRAME_DOMAIN_PREFIX.test(prefix)) {
    return { rule: null, notes: [note('NOAD-P002', '`host>>` frame-descendant domains')] };
  }
  if (!DOMAIN_PREFIX.test(prefix)) {
    // Like uBO: a `##`-family separator makes the line cosmetic, so an invalid
    // domain list drops it rather than turning it into a network pattern.
    // (`$$` / `$@$` keep the network fallback: `$` also starts network options.)
    if (sep.startsWith('#') && !prefix.includes('$')) {
      return { rule: null, notes: [note('NOAD-P009', `domain list "${prefix.slice(0, 80)}"`)] };
    }
    return null;
  }

  const domains: DomainList = { include: [], exclude: [] };
  if (prefix !== '') {
    for (const part of prefix.split(',')) {
      const negated = part.startsWith('~');
      const norm = normalizeDomainEntry(negated ? part.slice(1) : part);
      if (norm === null) return { rule: null, notes: [note('NOAD-P009', `domain "${part}"`)] };
      (negated ? domains.exclude : domains.include).push(norm);
    }
  }

  const exception = sep.includes('@');
  const fail = (detail: string): CosmeticParseResult => ({ rule: null, notes: [note('NOAD-P009', detail)] });
  const unsupported = (detail: string): CosmeticParseResult => ({
    rule: null,
    notes: [note('NOAD-P002', detail)],
  });
  if (body === '') return fail('empty body');

  let kind: CosmeticKind;
  switch (sep) {
    case '##':
    case '#@#':
    case '#?#':
    case '#@?#':
      if (body.startsWith('+js(')) {
        if (!body.endsWith(')')) return fail('unterminated +js(');
        kind = 'scriptlet';
      } else if (body.startsWith('^')) {
        if (body.startsWith('^responseheader(')) return unsupported('##^responseheader');
        body = body.slice(1);
        if (body === '') return fail('empty HTML filter');
        kind = 'html';
      } else {
        kind = classifySelector(body);
      }
      break;
    case '#$#':
    case '#@$#':
    case '#$?#':
    case '#@$?#':
      // AdGuard CSS injection is `selector { declarations }`; ABP uses #$# for snippets.
      if (!/\{[^{}]*\}$/.test(body)) return unsupported('ABP snippet (#$#)');
      kind = 'style';
      break;
    case '#%#':
    case '#@%#':
      // Arbitrary JavaScript is never executed. Only named scriptlets are.
      if (!/^\/\/scriptlet\(.*\)$/s.test(body)) return unsupported('raw JavaScript (#%#)');
      kind = 'scriptlet';
      break;
    case '$$':
    case '$@$':
      kind = 'html';
      break;
    default:
      return fail(`separator ${sep}`);
  }

  // Plain selectors end up in a stylesheet, where a brace would let a rule
  // inject arbitrary CSS. `selector { declarations }` (EasyList, AdGuard) is a
  // style rule; any other brace outside a quoted string is refused.
  // Procedural selectors and scriptlets run through JavaScript APIs, never a
  // stylesheet, so braces inside them (regex quantifiers) are harmless.
  if (kind === 'hide' && /[{}]/.test(stripQuoted(body))) {
    if (!/^[^{}]+\{[^{}]*\}$/.test(stripQuoted(body))) return fail('braces in selector');
    kind = 'style';
  }
  if (kind === 'html' && prefix === '' && !exception) return fail('generic HTML filter');

  return { rule: { origin, raw: line, kind, exception, domains, body }, notes: [] };
}
