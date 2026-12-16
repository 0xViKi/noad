import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import type { BuildTarget } from '@noad/shared-types';
import { type CosmeticBundle, compileBundle } from './bundle.ts';

/** Parses a list's text for `target` (its `!#if` conditions) and compiles its cosmetic bundle. */
export function compileListCosmetics(listId: string, text: string, target: BuildTarget): CosmeticBundle {
  const env =
    target === 'firefox'
      ? defaultPreprocessorEnv('firefox', 'webrequest')
      : defaultPreprocessorEnv('chromium', target === 'chromium' ? 'dnr' : 'webrequest');
  const { cosmetic, network } = parseList(text, { listId, layer: 'subscription', env, maxDiagnostics: 0 });
  return compileBundle(listId, cosmetic, network);
}

/** A bundle with nothing in it (lists without cosmetic rules, custom lists not downloaded yet). */
export function emptyBundle(listId: string): CosmeticBundle {
  return compileBundle(listId, [], []);
}
