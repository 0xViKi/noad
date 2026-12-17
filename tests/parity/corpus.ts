/**
 * The shared request corpus for the Phase 9 exit check: the CLI and the
 * extension must decide every request alike. Requests are aimed at rules of
 * the Medium-mode lists (blocks and exceptions, spread evenly over the
 * lists), plus ordinary requests that no list should block. Deterministic.
 */
import { readFileSync } from 'node:fs';
import { engineListIds, generatedList } from '../../packages/catalog/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import { BENIGN, type Sample, buildCorpus } from '../differential/differential.ts';

const LISTS_DIR = new URL('../../apps/extension/lists/', import.meta.url);

/** Hand-written requests for the cases a generated corpus misses. */
const EXTRA: Sample[] = [
  {
    url: 'https://www.google-analytics.com/analytics.js',
    type: 'script',
    initiator: 'https://news.example.org/',
    source: 'benign',
  },
  {
    url: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
    type: 'script',
    initiator: 'https://news.example.org/',
    source: 'benign',
  },
  { url: 'https://news.example.org/?utm_source=x&id=2', type: 'document', source: 'benign' },
  {
    url: 'https://connect.facebook.net/en_US/fbevents.js',
    type: 'script',
    initiator: 'https://shop.example.org/',
    source: 'benign',
  },
  {
    url: 'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    type: 'script',
    initiator: 'https://news.example.org/',
    source: 'benign',
  },
];

export function parityCorpus(size = 500): Sample[] {
  const env = defaultPreprocessorEnv('chromium', 'webrequest');
  const rules = engineListIds('medium').flatMap((id) => {
    const text = generatedList(id)?.text ?? readFileSync(new URL(`${id}.txt`, LISTS_DIR), 'utf8');
    return parseList(text, { listId: id, layer: 'subscription', env, maxDiagnostics: 0 }).network;
  });
  const all = buildCorpus(rules).filter((s) => s.source !== 'benign');
  const step = Math.max(1, Math.floor(all.length / size));
  const picked = all.filter((_, i) => i % step === 0).slice(0, size);
  return [...picked, ...BENIGN, ...EXTRA];
}

/** JSON lines for `noad test-url --corpus`. */
export function corpusJsonl(samples: readonly Sample[]): string {
  return samples
    .map((s) =>
      JSON.stringify({ url: s.url, type: s.type, ...(s.initiator ? { initiator: s.initiator } : {}) }),
    )
    .join('\n');
}
