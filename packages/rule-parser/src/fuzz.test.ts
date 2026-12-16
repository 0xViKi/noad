/**
 * Parser fuzzing: lists are untrusted input. Mutated filter syntax must never
 * throw, hang, or yield a rule whose regex fails to compile.
 */
import { describe, expect, it } from 'vitest';
import { defaultPreprocessorEnv, parseList } from './index.ts';

const SEEDS = [
  '||ads.example.com^$script,third-party,domain=a.com|~b.com',
  '@@||example.com/path/*.js$xhr,important',
  '/^https?:\\/\\/[a-z]+\\.ads\\./$image,match-case',
  '*$removeparam=/^utm_/i',
  '||x.com^$csp=script-src none',
  '||x.com^$redirect=noopjs:5,badfilter',
  'example.com##.ad > div:has(> a[href*="x"])',
  'example.com#@#+js(set, a, 1)',
  'a.com,~b.com#?#div:-abp-has(.x)',
  '0.0.0.0 tracker.example.net # comment',
  '!#if env_firefox',
  '!#else',
  '!#endif',
  '! Title: test',
  '[Adblock Plus 2.0]',
  '|https://x.com/a?b=c|',
  'example.com##^script:has-text(ad)',
  'host>>##.x',
  '$doc,to=com|~x.com,reason="a, b"',
];
const ALPHABET = '|^$@#!*,/=~?()[]{}\\.:+-_ "\'<>%&;\naZ09é\u0000‮';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function mutate(line: string, r: () => number): string {
  const chars = [...line];
  const edits = 1 + Math.floor(r() * 4);
  for (let e = 0; e < edits; e++) {
    const pos = Math.floor(r() * (chars.length + 1));
    const ch = ALPHABET[Math.floor(r() * ALPHABET.length)]!;
    const op = r();
    if (op < 0.4) chars.splice(pos, 0, ch);
    else if (op < 0.7) chars.splice(pos, 1);
    else if (op < 0.9) chars[pos] = ch;
    else chars.splice(pos, 0, ...chars.slice(0, Math.floor(r() * 20))); // duplicate a prefix
  }
  return chars.join('');
}

describe('parser fuzzing', () => {
  for (const target of ['chromium', 'firefox'] as const) {
    it(`never throws on mutated syntax (${target})`, () => {
      const r = rng(target === 'chromium' ? 1 : 2);
      const env = defaultPreprocessorEnv(target, target === 'chromium' ? 'dnr' : 'webrequest');
      const lines: string[] = [];
      for (let i = 0; i < 20_000; i++) lines.push(mutate(SEEDS[Math.floor(r() * SEEDS.length)]!, r));
      const t = performance.now();
      const out = parseList(lines.join('\n'), { listId: 'fuzz', layer: 'subscription', env });
      expect(performance.now() - t).toBeLessThan(5_000);
      for (const rule of out.network) {
        const { pattern } = rule;
        if (pattern.kind === 'regex') expect(() => new RegExp(pattern.source)).not.toThrow();
        expect(rule.raw.length).toBeGreaterThan(0);
      }
    });
  }
});
