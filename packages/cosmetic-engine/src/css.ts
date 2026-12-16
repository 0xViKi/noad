/**
 * Safety checks for text that ends up in a stylesheet. Selectors and
 * declarations come from filter lists (untrusted). Each selector is emitted as
 * its own `selector { display: none !important }` rule, so an invalid selector
 * only loses itself; these checks stop a selector or declaration from
 * escaping its rule (braces, comments, unbalanced strings or brackets) or
 * making the page load something (`url()`, `@import`, `image-set()`...).
 */

/** Walks `s` outside quoted strings. Returns false if a string is left open. */
function scanOutsideStrings(s: string, visit: (ch: string, i: number) => boolean): boolean {
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    if (ch === '\\') {
      if (i === s.length - 1) return false; // an escape of whatever follows the rule
      i++;
      continue;
    }
    if (quote !== '') {
      if (ch === quote) quote = '';
      else if (ch === '\n' || ch === '\r' || ch === '\f') return false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (!visit(ch, i)) return false;
  }
  return quote === '';
}

const MAX_SELECTOR = 4096;

/**
 * True when `selector` can be placed in `selector { ... }` without affecting
 * anything outside that rule. It may still be an invalid selector: the
 * browser then drops the rule, and the content script never sees it.
 */
export function isSafeSelector(selector: string): boolean {
  if (selector.length === 0 || selector.length > MAX_SELECTOR) return false;
  if (selector.includes('/*') || selector.includes('*/') || selector.includes('<!--')) return false;
  if (/^\s*@/.test(selector)) return false;
  let paren = 0;
  let bracket = 0;
  const ok = scanOutsideStrings(selector, (ch) => {
    switch (ch) {
      case '{':
      case '}':
      case ';':
        return false;
      case '(':
        paren++;
        return true;
      case ')':
        return --paren >= 0;
      case '[':
        bracket++;
        return true;
      case ']':
        return --bracket >= 0;
      default:
        return ch !== '\n' && ch !== '\r';
    }
  });
  return ok && paren === 0 && bracket === 0;
}

/** Functions that fetch or reference outside resources. */
const FETCHING =
  /(?:url|image-set|image|cross-fade|element|src)\s*\(|@import|expression\s*\(|-moz-binding|behavior\s*:/i;

/**
 * Declarations for `:style()` / `{ ... }` rules: plain property values only,
 * nothing that loads a resource.
 */
export function isSafeDeclarations(decls: string): boolean {
  const d = decls.trim();
  if (d.length === 0 || d.length > MAX_SELECTOR) return false;
  if (d.includes('/*') || d.includes('*/') || d.includes('\\')) return false;
  if (FETCHING.test(d)) return false;
  let paren = 0;
  const ok = scanOutsideStrings(d, (ch) => {
    if (ch === '{' || ch === '}' || ch === '<' || ch === '>') return false;
    if (ch === '(') paren++;
    if (ch === ')') paren--;
    return paren >= 0;
  });
  return ok && paren === 0;
}

/**
 * The class or id a generic selector can only match through, as `.name` or
 * `#name`: the leading simple selector. `.ad > img` needs an element with
 * class `ad`, so it is only worth injecting on pages that have one. Null when
 * the selector does not start with a class or id.
 */
export function lowGenericKey(selector: string): string | null {
  const m = /^([.#])((?:[\w-]|\\.)+)/.exec(selector);
  if (m === null) return null;
  const [, kind, name] = m as unknown as [string, string, string];
  if (name.includes('\\')) return null; // escaped names: not worth unescaping, keep them generic-high
  // A selector list (`.a, .b`) needs every member; only key simple compounds.
  let comma = false;
  scanOutsideStrings(selector, (ch) => {
    if (ch === ',') comma = true;
    return true;
  });
  return comma ? null : `${kind}${name}`;
}

/** `display: none` for selectors, one rule each. */
export function hideCss(selectors: Iterable<string>): string {
  let out = '';
  for (const s of selectors) out += `${s}{display:none!important}\n`;
  return out;
}
