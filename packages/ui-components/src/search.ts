/** Ranking for the command palette: plain substring search, no fuzzy guessing. */
export interface SearchItem {
  id: string;
  group: string;
  label: string;
  /** Searched too, shown smaller. */
  hint?: string;
}

/**
 * Items whose label or hint contains every word of the query (case and
 * accents ignored), best first: a label that starts with the query, then a
 * label word that starts with it, then a label match, then a hint match.
 * Ties keep the input order. An empty query returns the first `limit` items.
 */
export function rankMatches<T extends SearchItem>(items: readonly T[], query: string, limit = 50): T[] {
  const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const q = norm(query.trim());
  if (q === '') return items.slice(0, limit);
  const words = q.split(/\s+/);
  const scored: { item: T; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    const label = norm(item.label);
    const hay = `${label} ${norm(item.hint ?? '')}`;
    if (!words.every((w) => hay.includes(w))) return;
    const score = label.startsWith(q)
      ? 0
      : label.split(/[\s./:-]+/).some((w) => w.startsWith(words[0]!))
        ? 1
        : label.includes(q)
          ? 2
          : 3;
    scored.push({ item, score, i });
  });
  scored.sort((a, b) => a.score - b.score || a.i - b.i);
  return scored.slice(0, limit).map((s) => s.item);
}
