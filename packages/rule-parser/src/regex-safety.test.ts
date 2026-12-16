import { describe, expect, it } from 'vitest';
import { parseNetworkFilter } from './index.ts';
import { redosRisk } from './regex-safety.ts';

describe('redosRisk', () => {
  it.each([
    '(a+)+$',
    '^(\\w+\\s?)*$',
    '(?:.*x?)+y',
    '(\\w+\\w)+!',
    '((ab)*)+c',
    '(a|b+)*c',
    '(?:[a-z]+){2,}!',
    '(x+x+)+y',
    '(?:\\d+|\\w+)*z',
  ])('rejects %s', (src) => {
    expect(redosRisk(src)).toBe('nested quantifier');
  });

  it.each([
    '^https?:\\/\\/([^\\/]+\\/)+[a-z]{5,10}$',
    '(?:[0-9a-z]+-)*[0-9a-z]+\\.jpg$',
    '(?:[?&][_a-z0-9]+=[-0-9a-zA-Z]+)*$',
    '(-[a-zA-Z0-9]+)+$',
    '(?:[a-z]+=[^&=?\\s]*?&)*?id=\\d',
    '^[a-z]{3,}\\.[a-z]{7,}\\.[a-z]{2,4}\\/',
    '(ab)+c',
    '(a{1,3})+',
    '^https:\\/\\/[0-9a-z]{7}\\.([0-9a-z]{7})\\.top\\/[0-9a-z]{7}\\?t=\\1&',
    '[(+*]+(?=x)\\(',
  ])('keeps %s', (src) => {
    expect(redosRisk(src)).toBeNull();
  });

  it('the rejected shapes really are slow in a backtracking engine', () => {
    const t = performance.now();
    /^(\w+\s?)*$/.test(`${'a'.repeat(20)}!`);
    expect(performance.now() - t).toBeGreaterThan(1);
  });

  it('drops risky list regexes with P004', () => {
    const origin = { listId: 't', line: 1, layer: 'user' as const };
    for (const line of ['/^https:\\/\\/x\\.com\\/(\\w+\\s?)*$/$script', '$removeparam=/^(a+)+$/']) {
      const r = parseNetworkFilter(line, origin);
      expect(r.rule).toBeNull();
      expect(r.notes.at(-1)?.code).toBe('NOAD-P004');
    }
  });
});
