import { describe, expect, it } from 'vitest';
import { completionContext, cosmeticSeparator, lineSpans, optionsStart } from './rule-syntax.ts';

const styled = (line: string) => {
  let from = 0;
  return lineSpans(line).map((s) => {
    const part = [line.slice(from, s.end), s.style] as const;
    from = s.end;
    return part;
  });
};

describe('rule syntax', () => {
  it('comments and group headers', () => {
    expect(styled('! a comment')).toEqual([['! a comment', 'comment']]);
    expect(styled('!## Shopping')).toEqual([['!## Shopping', 'heading']]);
    expect(styled('[Adblock Plus 2.0]')).toEqual([['[Adblock Plus 2.0]', 'comment']]);
  });

  it('network rules: exception, anchors, options', () => {
    expect(styled('@@||ads.example^$script,domain=a.com|~b.com')).toEqual([
      ['@@', 'keyword'],
      ['||', 'operator'],
      ['ads.example', null],
      ['^', 'operator'],
      ['$', 'keyword'],
      ['script', 'attributeName'],
      [',', 'punctuation'],
      ['domain', 'attributeName'],
      ['=', 'punctuation'],
      ['a.com|~b.com', 'string'],
    ]);
    expect(styled('/ads\\d+/$image')).toEqual([
      ['/ads\\d+/', 'regexp'],
      ['$', 'keyword'],
      ['image', 'attributeName'],
    ]);
  });

  it('cosmetic rules: domains, separator, procedural operators', () => {
    expect(styled('a.com,~b.a.com#?#div:has-text(Ad)')).toEqual([
      ['a.com', 'string'],
      [',', 'punctuation'],
      ['~', 'operator'],
      ['b.a.com', 'string'],
      ['#?#', 'keyword'],
      ['div', 'content'],
      [':has-text(', 'propertyName'],
      ['Ad)', 'content'],
    ]);
    expect(cosmeticSeparator('||a.com/#foo')).toBeNull();
    expect(cosmeticSeparator('##.ad')).toEqual({ at: 0, length: 2 });
  });

  it('finds the options $', () => {
    expect(optionsStart('||a.com^$third-party')).toBe(8);
    expect(optionsStart('||a.com/$100')).toBe(-1);
    expect(optionsStart('$script')).toBe(-1);
  });

  it('completion context', () => {
    expect(completionContext('||a.com^$thi')).toEqual({ kind: 'option', from: 9, word: 'thi' });
    expect(completionContext('||a.com^$script,~')).toEqual({ kind: 'option', from: 17, word: '' });
    expect(completionContext('a.com##div:has')).toEqual({ kind: 'procedural', from: 10, word: ':has' });
    expect(completionContext('! comment $x')).toBeNull();
    expect(completionContext('||a.com^')).toBeNull();
  });
});
