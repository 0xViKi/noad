/**
 * Splits one filter-list line into highlight spans for the rule editor.
 * Pure (no CodeMirror): the editor maps each style to a highlight tag.
 */
export type SpanStyle =
  | 'comment'
  | 'heading'
  | 'keyword'
  | 'operator'
  | 'regexp'
  | 'attributeName'
  | 'string'
  | 'propertyName'
  | 'content'
  | 'punctuation';

export interface Span {
  /** Exclusive end offset in the line. */
  end: number;
  style: SpanStyle | null;
}

/** Cosmetic separators: ##, #@#, #?#, #@?#, #$#, #@$#, #%#, ##^, #@#^, ##+js. */
const COSMETIC_SEP = /#@?[?$%]?#\^?/;

/** Index and length of the cosmetic separator, if the line is a cosmetic rule. */
export function cosmeticSeparator(line: string): { at: number; length: number } | null {
  const m = COSMETIC_SEP.exec(line);
  if (!m) return null;
  // The part before the separator is a domain list: no URL characters in it.
  if (/[/|$^*@]/.test(line.slice(0, m.index).replace(/^~/, ''))) return null;
  return { at: m.index, length: m[0].length };
}

/** Index of the `$` that starts network options, or -1. */
export function optionsStart(line: string): number {
  let at = line.lastIndexOf('$');
  if (at <= 0) return -1;
  // `/regex/$opts`: the `$` must come after the closing slash of a regex pattern.
  const opts = line.slice(at + 1);
  if (opts === '' || !/^~?[a-z]/i.test(opts)) at = -1;
  return at;
}

export function lineSpans(line: string): Span[] {
  const spans: Span[] = [];
  const push = (end: number, style: SpanStyle | null) => {
    if (end <= (spans.at(-1)?.end ?? 0)) return;
    const last = spans.at(-1);
    if (last && last.style === style) last.end = end;
    else spans.push({ end, style });
  };
  const t = line.trimStart();
  const lead = line.length - t.length;
  if (t === '') return line.length ? [{ end: line.length, style: null }] : [];
  if (/^!##/.test(t)) return [{ end: line.length, style: 'heading' }];
  if (t.startsWith('!') || /^\[.*\]\s*$/.test(t) || t === '#' || t.startsWith('# '))
    return [{ end: line.length, style: 'comment' }];
  push(lead, null);

  const sep = cosmeticSeparator(line);
  if (sep) {
    // domains, separator, body (procedural operators highlighted)
    for (let i = lead; i < sep.at; i++) {
      const c = line[i]!;
      push(i + 1, c === ',' ? 'punctuation' : c === '~' ? 'operator' : 'string');
    }
    push(sep.at + sep.length, 'keyword');
    const body = line.slice(sep.at + sep.length);
    const op =
      /:(?:has-text|has|matches-css(?:-before|-after)?|matches-attr|matches-path|matches-prop|min-text-length|not|upward|xpath|watch-attr|remove-attr|remove-class|remove|style|others|is)\(/g;
    let pos = 0;
    for (let m = op.exec(body); m; m = op.exec(body)) {
      push(sep.at + sep.length + m.index, 'content');
      push(sep.at + sep.length + m.index + m[0].length, 'propertyName');
      pos = m.index + m[0].length;
    }
    if (pos < body.length || body.length === 0) push(line.length, 'content');
    return spans;
  }

  let i = lead;
  if (line.startsWith('@@', i)) {
    push(i + 2, 'keyword');
    i += 2;
  }
  const optAt = optionsStart(line);
  const patternEnd = optAt === -1 ? line.length : optAt;
  const pattern = line.slice(i, patternEnd);
  if (/^\/.+\/$/.test(pattern)) push(patternEnd, 'regexp');
  else {
    for (; i < patternEnd; i++) {
      const c = line[i]!;
      push(i + 1, c === '|' || c === '^' || c === '*' ? 'operator' : null);
    }
  }
  if (optAt !== -1) {
    push(optAt + 1, 'keyword');
    let inValue = false;
    for (let j = optAt + 1; j < line.length; j++) {
      const c = line[j]!;
      if (c === ',') {
        inValue = false;
        push(j + 1, 'punctuation');
      } else if (c === '=' && !inValue) {
        inValue = true;
        push(j + 1, 'punctuation');
      } else if (c === '~' && !inValue) push(j + 1, 'operator');
      else push(j + 1, inValue ? 'string' : 'attributeName');
    }
  }
  return spans;
}

/** What to complete at the cursor: network options after `$`/`,`, procedural operators after `:`. */
export function completionContext(
  before: string,
): { kind: 'option' | 'procedural'; from: number; word: string } | null {
  const sep = cosmeticSeparator(before);
  if (sep) {
    const m = /:[a-z-]*$/i.exec(before);
    if (m && m.index >= sep.at + sep.length) return { kind: 'procedural', from: m.index, word: m[0] };
    return null;
  }
  if (/^\s*[!#[]/.test(before)) return null;
  const dollar = before.lastIndexOf('$');
  if (dollar <= 0) return null;
  const m = /[$,]~?([a-z-]*)$/i.exec(before);
  if (!m || m.index < dollar) return null;
  return { kind: 'option', from: before.length - m[1]!.length, word: m[1]! };
}
