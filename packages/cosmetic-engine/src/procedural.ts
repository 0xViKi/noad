/**
 * Procedural cosmetic filters (`##div:has-text(Sponsored)`, `#?#...`), parsed
 * once at compile time into JSON the content script evaluates. Parsing is pure
 * string work; CSS fragments are checked with {@link isSafeSelector} here and
 * by `querySelectorAll` in the page (an invalid one drops its rule there).
 *
 * Supported (uBlock Origin / ABP / AdGuard names): `:has` / `:-abp-has` /
 * `:if`, `:not` / `:if-not`, `:has-text` / `:-abp-contains` / `:contains`,
 * `:matches-css` (`-before` / `-after`), `:matches-attr`, `:matches-path`,
 * `:matches-media`, `:min-text-length`, `:upward` / `:nth-ancestor`, `:xpath`,
 * `:watch-attr`, and the actions `:style()`, `:remove()`, `:remove-attr()`,
 * `:remove-class()`. Anything else is refused with a reason.
 */
import type { ProceduralAction, ProceduralFilter, ProceduralTask, TextPattern } from '@noad/shared-types';
import { isSafeDeclarations, isSafeSelector } from './css.ts';

export type {
  ProceduralAction,
  ProceduralFilter,
  ProceduralSelector,
  ProceduralTask,
  TextPattern,
} from '@noad/shared-types';

export type ProceduralParse = { ok: true; filter: ProceduralFilter } | { ok: false; reason: string };

const ALIASES: Readonly<Record<string, string>> = {
  '-abp-has': 'has',
  if: 'has',
  'if-not': 'not',
  '-abp-contains': 'has-text',
  contains: 'has-text',
  'nth-ancestor': 'upward',
};
const OPERATORS = new Set([
  'has',
  'not',
  'has-text',
  'matches-css',
  'matches-css-before',
  'matches-css-after',
  'matches-attr',
  'matches-path',
  'matches-media',
  'min-text-length',
  'upward',
  'xpath',
  'watch-attr',
  'style',
  'remove',
  'remove-attr',
  'remove-class',
  // Recognised so they are refused by name, never mistaken for CSS.
  'matches-prop',
  'others',
  'shadow-dom',
  '-abp-properties',
]);
const ACTIONS = new Set(['style', 'remove', 'remove-attr', 'remove-class']);
const MAX_DEPTH = 4;

class ParseError extends Error {}

/** Index just past the `)` that closes the argument starting at `start`. */
function argumentEnd(s: string, start: number): number {
  // A regex argument may contain unbalanced parentheses: `:has-text(/\(ad/)`.
  if (s[start] === '/') {
    let inClass = false;
    for (let i = start + 1; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') inClass = true;
      else if (ch === '/') {
        let j = i + 1;
        while (j < s.length && /[a-z]/i.test(s[j] as string)) j++;
        while (j < s.length && s[j] === ' ') j++;
        if (s[j] === ')') return j + 1;
        break; // not a whole-argument regex; fall back to balancing
      }
    }
  }
  let depth = 1;
  let quote = '';
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote !== '') {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i + 1;
  }
  throw new ParseError('unbalanced parentheses');
}

interface OperatorAt {
  index: number;
  name: string;
}

/**
 * The next procedural operator at the top level of `s`, from `from`. `:has()`
 * and `:not()` count only when their argument is itself procedural; otherwise
 * they are native CSS and stay in the selector.
 */
function nextOperator(s: string, from: number): OperatorAt | null {
  let quote = '';
  let bracket = 0;
  for (let i = from; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote !== '') {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    if (bracket > 0) continue;
    if (ch === '(') {
      // A native functional pseudo-class: skip its argument.
      i = argumentEnd(s, i + 1) - 1;
      continue;
    }
    if (ch !== ':' || s[i + 1] === ':') {
      if (ch === ':') i++; // pseudo-element `::before`
      continue;
    }
    const m = /^:(-?[a-z][a-z-]*)\(/i.exec(s.slice(i, i + 40));
    if (m === null) continue;
    const raw = (m[1] as string).toLowerCase();
    const name = ALIASES[raw] ?? raw;
    if (!OPERATORS.has(name)) continue;
    if (name === 'has' || name === 'not') {
      const argStart = i + m[0].length;
      const end = argumentEnd(s, argStart);
      if (
        raw !== 'if' &&
        raw !== 'if-not' &&
        raw !== '-abp-has' &&
        !containsProcedural(s.slice(argStart, end - 1))
      ) {
        i = end - 1;
        continue;
      }
    }
    return { index: i, name };
  }
  return null;
}

/** True when `s` uses any procedural operator (at any depth). */
export function containsProcedural(s: string): boolean {
  try {
    return nextOperator(s, 0) !== null;
  } catch {
    return false;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0]) {
    return t.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return t;
}

/** `/re/flags` → regex; anything else → literal (substring, or whole value when `exact`). */
function textPattern(arg: string, exact: boolean): TextPattern {
  const t = arg.trim();
  const m = /^\/(.+)\/([a-z]*)$/s.exec(t);
  if (m !== null) {
    const flags = [...new Set((m[2] as string).replace(/[^imsu]/g, ''))].join('');
    try {
      new RegExp(m[1] as string, flags);
    } catch {
      throw new ParseError('invalid regular expression');
    }
    return { re: m[1] as string, flags };
  }
  const lit = escapeRegex(unquote(t));
  return { re: exact ? `^${lit}$` : lit, flags: '' };
}

function css(fragment: string, what: string): string {
  const t = fragment.trim();
  if (t !== '' && !isSafeSelector(t)) throw new ParseError(`unsafe ${what} "${t.slice(0, 60)}"`);
  return t;
}

function parseSelector(s: string, depth: number, allowAction: boolean): ProceduralFilter {
  if (depth > MAX_DEPTH) throw new ParseError('operators nested too deeply');
  const first = nextOperator(s, 0);
  const out: ProceduralFilter = {
    css: css(first ? s.slice(0, first.index) : s, 'selector'),
    tasks: [],
    action: { type: 'hide' },
  };
  let op = first;
  while (op !== null) {
    const raw = /^:(-?[a-z][a-z-]*)\(/i.exec(s.slice(op.index)) as RegExpExecArray;
    const argStart = op.index + raw[0].length;
    const end = argumentEnd(s, argStart);
    const arg = s.slice(argStart, end - 1);
    const pos = end;
    if (ACTIONS.has(op.name)) {
      if (!allowAction) throw new ParseError(`:${op.name}() inside another operator`);
      if (s.slice(end).trim() !== '') throw new ParseError(`:${op.name}() must come last`);
      out.action = action(op.name, arg);
      return out;
    }
    out.tasks.push(task(op.name, arg, depth));
    op = nextOperator(s, pos);
    const between = s.slice(pos, op?.index ?? s.length);
    if (between.trim() !== '') out.tasks.push({ op: 'spath', css: css(between, 'selector') });
  }
  if (out.css === '' && out.tasks.length === 0) throw new ParseError('empty selector');
  return out;
}

function action(name: string, arg: string): ProceduralAction {
  switch (name) {
    case 'remove':
      if (arg.trim() !== '') throw new ParseError(':remove() takes no argument');
      return { type: 'remove' };
    case 'style':
      if (!isSafeDeclarations(arg)) throw new ParseError('unsafe :style() declarations');
      return { type: 'style', decls: arg.trim() };
    case 'remove-attr':
      return { type: 'remove-attr', p: textPattern(arg, true) };
    default:
      return { type: 'remove-class', p: textPattern(arg, true) };
  }
}

function task(name: string, arg: string, depth: number): ProceduralTask {
  switch (name) {
    case 'has':
    case 'not': {
      const sub = parseSelector(arg.trim(), depth + 1, false);
      return { op: 'has', sub: { css: sub.css, tasks: sub.tasks }, not: name === 'not' };
    }
    case 'has-text':
      return { op: 'has-text', p: textPattern(arg, false) };
    case 'matches-css':
    case 'matches-css-before':
    case 'matches-css-after': {
      const colon = arg.indexOf(':');
      if (colon <= 0) throw new ParseError(`:${name}() needs "property: value"`);
      const prop = arg.slice(0, colon).trim().toLowerCase();
      if (!/^-?[a-z][a-z-]*$/.test(prop)) throw new ParseError(`property "${prop}"`);
      const pseudo = name === 'matches-css' ? '' : name === 'matches-css-before' ? '::before' : '::after';
      return { op: 'matches-css', pseudo, name: prop, p: textPattern(arg.slice(colon + 1), true) };
    }
    case 'matches-attr': {
      // name or "name"="value", each a literal or /regex/
      const m = /^\s*("(?:[^"\\]|\\.)*"|\/(?:[^/\\]|\\.)+\/[a-z]*|[^=\s]+)\s*(?:=\s*(.+))?$/s.exec(arg);
      if (m === null) throw new ParseError(':matches-attr() argument');
      return {
        op: 'matches-attr',
        name: textPattern(m[1] as string, true),
        value: m[2] === undefined ? null : textPattern(m[2], true),
      };
    }
    case 'matches-path':
      return { op: 'matches-path', p: textPattern(arg, false) };
    case 'matches-media': {
      const q = arg.trim();
      if (q === '' || /[{};]/.test(q)) throw new ParseError(':matches-media() query');
      return { op: 'matches-media', query: q };
    }
    case 'min-text-length': {
      const n = Number(arg.trim());
      if (!Number.isInteger(n) || n < 0) throw new ParseError(':min-text-length() needs a number');
      return { op: 'min-text-length', n };
    }
    case 'upward': {
      const t = arg.trim();
      if (/^\d+$/.test(t)) {
        const n = Number(t);
        if (n < 1 || n > 256) throw new ParseError(':upward() needs 1 to 256');
        return { op: 'upward', n };
      }
      const c = css(t, ':upward() selector');
      if (c === '') throw new ParseError(':upward() argument');
      return { op: 'upward-css', css: c };
    }
    case 'xpath': {
      const expr = arg.trim();
      if (expr === '') throw new ParseError('empty :xpath()');
      return { op: 'xpath', expr };
    }
    case 'watch-attr':
      return {
        op: 'watch-attr',
        attrs: arg
          .split(',')
          .map((a) => a.trim())
          .filter((a) => /^[\w-]+$/.test(a)),
      };
    default:
      throw new ParseError(`:${name}() is not supported`);
  }
}

/**
 * Parses a procedural (or `:remove()` / `:style()`) filter body. Plain
 * `selector { declarations }` bodies are style rules, handled by the caller.
 */
export function parseProcedural(body: string): ProceduralParse {
  try {
    return { ok: true, filter: parseSelector(body.trim(), 0, true) };
  } catch (e) {
    if (e instanceof ParseError) return { ok: false, reason: e.message };
    throw e;
  }
}
