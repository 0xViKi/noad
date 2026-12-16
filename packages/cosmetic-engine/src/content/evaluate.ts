/**
 * Evaluates procedural filters against the live DOM (content script). Pure
 * DOM reads; actions are applied by the caller. A filter whose CSS or regex
 * the browser rejects is disabled for the page, without affecting the others.
 */
import type { ProceduralFilter, ProceduralSelector, ProceduralTask, TextPattern } from '@noad/shared-types';

const regexCache = new Map<string, RegExp>();
function regex(p: TextPattern): RegExp {
  const key = `${p.flags}/${p.re}`;
  let r = regexCache.get(key);
  if (r === undefined) {
    r = new RegExp(p.re, p.flags);
    regexCache.set(key, r);
  }
  return r;
}

function test(p: TextPattern, s: string): boolean {
  const r = regex(p);
  r.lastIndex = 0;
  return r.test(s);
}

/** `css` relative to `root`: descendants, or children / siblings for a leading combinator. */
function relative(root: Element, css: string): Element[] {
  const c = css.trimStart();
  if (c.startsWith('+') || c.startsWith('~')) {
    const parent = root.parentElement;
    if (parent === null) return [];
    const nth = Array.prototype.indexOf.call(parent.children, root) + 1;
    return [...parent.querySelectorAll(`:scope > :nth-child(${nth}) ${c}`)];
  }
  return [...root.querySelectorAll(`:scope ${c}`)];
}

function upward(el: Element, n: number): Element | null {
  let cur: Element | null = el;
  for (let i = 0; i < n && cur !== null; i++) cur = cur.parentElement;
  return cur;
}

function xpath(doc: Document, expr: string, context: Node): Element[] {
  const res = doc.evaluate(expr, context, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  const out: Element[] = [];
  for (let i = 0; i < res.snapshotLength; i++) {
    const n = res.snapshotItem(i);
    if (n instanceof Element) out.push(n);
  }
  return out;
}

function step(doc: Document, task: ProceduralTask, nodes: Element[]): Element[] {
  const view = doc.defaultView;
  switch (task.op) {
    case 'spath':
      return nodes.flatMap((n) => relative(n, task.css));
    case 'has':
      return nodes.filter((n) => select(doc, task.sub, [n]).length > 0 !== task.not);
    case 'has-text':
      return nodes.filter((n) => test(task.p, n.textContent ?? ''));
    case 'matches-css':
      return nodes.filter((n) => {
        const style = view?.getComputedStyle(n, task.pseudo === '' ? null : task.pseudo);
        return style !== undefined && test(task.p, style.getPropertyValue(task.name));
      });
    case 'matches-attr':
      return nodes.filter((n) => {
        for (const a of n.attributes) {
          if (test(task.name, a.name) && (task.value === null || test(task.value, a.value))) return true;
        }
        return false;
      });
    case 'matches-path': {
      const loc = view?.location;
      return loc !== undefined && test(task.p, `${loc.pathname}${loc.search}`) ? nodes : [];
    }
    case 'matches-media':
      return view?.matchMedia(task.query).matches === true ? nodes : [];
    case 'min-text-length':
      return nodes.filter((n) => (n.textContent ?? '').length >= task.n);
    case 'upward':
      return nodes.map((n) => upward(n, task.n)).filter((n): n is Element => n !== null);
    case 'upward-css':
      return nodes
        .map((n) => n.parentElement?.closest(task.css) ?? null)
        .filter((n): n is Element => n !== null);
    case 'xpath':
      return nodes.flatMap((n) => xpath(doc, task.expr, n));
    case 'watch-attr':
      return nodes;
  }
}

/** Elements selected by `ps`, from `roots` (null: the document). */
export function select(doc: Document, ps: ProceduralSelector, roots: Element[] | null): Element[] {
  let nodes: Element[];
  if (ps.css !== '') {
    nodes = roots === null ? [...doc.querySelectorAll(ps.css)] : roots.flatMap((r) => relative(r, ps.css));
  } else {
    nodes = roots ?? (doc.documentElement ? [doc.documentElement] : []);
  }
  for (const task of ps.tasks) {
    if (nodes.length === 0) return nodes;
    nodes = [...new Set(step(doc, task, nodes))];
  }
  return nodes;
}

/** Attribute names `:watch-attr()` asks to observe, across filters. */
export function watchedAttributes(filters: readonly ProceduralFilter[]): string[] {
  const out = new Set<string>();
  const visit = (ps: ProceduralSelector): void => {
    for (const t of ps.tasks) {
      if (t.op === 'watch-attr') for (const a of t.attrs) out.add(a);
      if (t.op === 'has') visit(t.sub);
    }
  };
  filters.forEach(visit);
  return [...out];
}

/** Compiles a filter's patterns up front; false when the browser rejects one. */
export function validate(filter: ProceduralSelector): boolean {
  try {
    for (const t of filter.tasks) {
      if ('p' in t) regex(t.p);
      if (t.op === 'matches-attr') {
        regex(t.name);
        if (t.value) regex(t.value);
      }
      if (t.op === 'has' && !validate(t.sub)) return false;
    }
    return true;
  } catch {
    return false;
  }
}
