import { describe, expect, it } from 'vitest';
import { rankMatches } from './search.ts';

const items = [
  { id: '1', group: 'Domain', label: 'ads.doubleclick.net', hint: 'Blocked 40 times' },
  { id: '2', group: 'Go to', label: 'Statistics' },
  { id: '3', group: 'List', label: 'EasyList', hint: 'Ads' },
  { id: '4', group: 'Rule', label: '||ads.example^' },
  { id: '5', group: 'Site', label: 'café.example', hint: 'Paused' },
  { id: '6', group: 'List', label: 'Peter Lowe ad servers', hint: 'Ads' },
];

describe('rankMatches', () => {
  it('ranks label prefix, then word prefix, then label substring, then hint', () => {
    expect(rankMatches(items, 'ads').map((i) => i.id)).toEqual(['1', '4', '3', '6']);
    expect(rankMatches(items, 'stat').map((i) => i.id)).toEqual(['2']);
  });
  it('needs every word, ignores case and accents', () => {
    expect(rankMatches(items, 'CAFE paused').map((i) => i.id)).toEqual(['5']);
    expect(rankMatches(items, 'peter servers').map((i) => i.id)).toEqual(['6']);
    expect(rankMatches(items, 'peter missing')).toEqual([]);
  });
  it('returns the first items for an empty query, and respects the limit', () => {
    expect(rankMatches(items, '  ', 2).map((i) => i.id)).toEqual(['1', '2']);
    expect(rankMatches(items, 'a', 1)).toHaveLength(1);
  });
});
