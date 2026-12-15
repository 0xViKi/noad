/**
 * Static guard against catastrophic backtracking (ReDoS) in list regexes.
 *
 * The full engine runs list regexes with JavaScript's backtracking RegExp on
 * every request, in the background, so one hostile or careless pattern could
 * stall filtering. This one-pass check rejects the classic exponential shape:
 * an unbounded quantifier applied to a group that itself contains an
 * unbounded quantifier, where nothing in the group forces a fixed character
 * between iterations. Examples:
 *
 * - rejected: `(a+)+`, `(\w+\s?)*`, `(?:.*x?)+`, `(\w+\w)+`;
 * - kept: `([^/]+\/)+`, `(?:[a-z0-9]+-)*`, `(?:[?&]\w+=\w+)*`. A mandatory
 *   literal or character class in every branch acts as a delimiter.
 *
 * It is a heuristic. It does not catch overlapping alternations such as
 * `(a|a)+`; those are polynomial-to-exponential only with crafted lists, and
 * the URL length bound keeps the polynomial cases cheap.
 */
export function redosRisk(source: string): string | null {
  interface Frame {
    unbounded: boolean; // contains an unbounded quantifier
    branchDelim: boolean; // current alternative has a delimiter
    allDelim: boolean; // every finished alternative had one
  }
  type Atom = { kind: 'delim' | 'other' } | { kind: 'group'; frame: Frame };
  const stack: Frame[] = [{ unbounded: false, branchDelim: false, allDelim: true }];
  const top = () => stack[stack.length - 1]!;
  const n = source.length;
  let i = 0;

  // Applies the quantifier (if any) at `i` to `atom`; returns an error or null.
  const finishAtom = (atom: Atom): string | null => {
    const q = quantifierAt(source, i);
    if (q) {
      i = q.end;
      if (source[i] === '?') i++; // lazy
    }
    const f = top();
    const groupDelim = atom.kind === 'group' && atom.frame.branchDelim && atom.frame.allDelim;
    if (q?.unbounded) {
      if (atom.kind === 'group' && atom.frame.unbounded && !groupDelim) return 'nested quantifier';
      f.unbounded = true;
    } else if (atom.kind === 'group' && atom.frame.unbounded) {
      f.unbounded = true;
    }
    const mandatory = !q || q.min >= 1;
    if (mandatory && !q?.unbounded && (atom.kind === 'delim' || groupDelim)) f.branchDelim = true;
    return null;
  };

  while (i < n) {
    const c = source[i]!;
    let err: string | null = null;
    if (c === '\\') {
      const next = source[i + 1] ?? '';
      i += 2;
      // \d \w \s \D \W \S and \p{..} are broad classes, not delimiters; \b \B are assertions.
      if (next === 'p' || next === 'P') {
        if (source[i] === '{') while (i < n && source[i - 1] !== '}') i++;
        err = finishAtom({ kind: 'other' });
      } else if (next === 'b' || next === 'B') {
        // zero-width; nothing to quantify meaningfully
      } else {
        // Backreferences (\1, \k<x>) match variable text: not delimiters either.
        if (next === 'k' && source[i] === '<') while (i < n && source[i - 1] !== '>') i++;
        err = finishAtom({ kind: /[dwsDWS1-9k]/.test(next) ? 'other' : 'delim' });
      }
    } else if (c === '[') {
      i++;
      if (source[i] === '^') i++;
      if (source[i] === ']') i++;
      while (i < n && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      i++;
      err = finishAtom({ kind: 'delim' });
    } else if (c === '(') {
      i++;
      let lookaround = false;
      if (source[i] === '?') {
        i++;
        if (source[i] === '=' || source[i] === '!') lookaround = true;
        if (source[i] === '<' && (source[i + 1] === '=' || source[i + 1] === '!')) lookaround = true;
        else if (source[i] === '<') while (i < n && source[i] !== '>') i++;
        i++;
      }
      // A lookaround consumes nothing: treat it as an opaque frame that never delimits.
      stack.push({ unbounded: false, branchDelim: false, allDelim: !lookaround });
    } else if (c === ')') {
      if (stack.length === 1) return null; // unbalanced; RegExp() already rejected it
      const frame = stack.pop()!;
      i++;
      err = finishAtom({ kind: 'group', frame });
    } else if (c === '|') {
      const f = top();
      f.allDelim &&= f.branchDelim;
      f.branchDelim = false;
      i++;
    } else if (c === '^' || c === '$') {
      i++;
    } else if (c === '.') {
      i++;
      err = finishAtom({ kind: 'other' });
    } else {
      i++;
      err = finishAtom({ kind: 'delim' });
    }
    if (err) return err;
  }
  return null;
}

function quantifierAt(s: string, i: number): { min: number; unbounded: boolean; end: number } | null {
  const c = s[i];
  if (c === '*') return { min: 0, unbounded: true, end: i + 1 };
  if (c === '+') return { min: 1, unbounded: true, end: i + 1 };
  if (c === '?') return { min: 0, unbounded: false, end: i + 1 };
  if (c === '{') {
    const m = /^\{(\d+)(,(\d*))?\}/.exec(s.slice(i, i + 24));
    if (!m) return null;
    // Large finite bounds behave like unbounded ones for backtracking.
    const unbounded = m[2] !== undefined && (m[3] === '' || Number(m[3]) > 64);
    return { min: Number(m[1]), unbounded, end: i + m[0].length };
  }
  return null;
}
