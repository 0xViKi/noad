/**
 * HTML filtering (Firefox, `##^`): elements removed from a document's HTML
 * before the browser parses it, so a removed `<script>` never runs.
 *
 * The HTML is parsed with `DOMParser` (inert: no script runs, nothing loads),
 * the filters select elements, and only when one matched is the document
 * serialised again. An unchanged document keeps its original bytes.
 */
import { select } from './content/evaluate.ts';
import type { HtmlFilter } from './cosmetic-index.ts';

export interface HtmlFilterResult {
  /** The document without the removed elements. */
  html: string;
  /** Elements removed. */
  removed: number;
  /** The rule bodies that removed something. */
  rules: string[];
}

function doctype(doc: Document): string {
  const d = doc.doctype;
  if (d === null) return '';
  let s = `<!DOCTYPE ${d.name}`;
  if (d.publicId !== '') s += ` PUBLIC "${d.publicId}"`;
  if (d.systemId !== '') s += `${d.publicId === '' ? ' SYSTEM' : ''} "${d.systemId}"`;
  return `${s}>\n`;
}

/**
 * Applies `filters` to `html`. Returns null when nothing matched (keep the
 * original). A filter the parser rejects (bad CSS or regex) is skipped.
 */
export function filterHtml(
  html: string,
  filters: readonly HtmlFilter[],
  parse: (html: string) => Document = (h) => new DOMParser().parseFromString(h, 'text/html'),
): HtmlFilterResult | null {
  if (filters.length === 0) return null;
  const doc = parse(html);
  const remove = new Set<Element>();
  const rules: string[] = [];
  for (const f of filters) {
    let found: Element[];
    try {
      found = select(doc, f, null);
    } catch {
      continue;
    }
    // Never the whole document: `html`, `head` and `body` stay.
    found = found.filter((el) => el !== doc.documentElement && el !== doc.head && el !== doc.body);
    if (found.length === 0) continue;
    rules.push(f.key);
    for (const el of found) remove.add(el);
  }
  if (remove.size === 0) return null;
  for (const el of remove) el.remove();
  const root = doc.documentElement;
  return { html: `${doctype(doc)}${root?.outerHTML ?? ''}`, removed: remove.size, rules };
}
