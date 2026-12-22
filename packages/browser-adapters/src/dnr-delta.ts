/**
 * Builds the DNR delta for a list whose downloaded version differs from the
 * ruleset bundled at build time (ARCHITECTURE §5.5). The list is parsed and
 * compiled exactly as `scripts/build-rulesets.ts` does, then diffed against
 * the static ruleset. Results are cached per list version: compiling a large
 * list takes hundreds of milliseconds and the service worker restarts often.
 */
import {
  type DnrDelta,
  type DnrRule,
  compileDnr,
  computeDnrDelta,
  regexesToCheck,
} from '@noad/rule-compiler';
import { trustsScriptlets, trustsUrlSkip } from '@noad/catalog';
import { listLayer } from '@noad/shared-types';
import { defaultPreprocessorEnv, parseList } from '@noad/rule-parser';
import { redirectPaths } from '@noad/scriptlets';
import type { ExtensionApi } from './api.ts';

/** Same limits as the build (per list). */
const MAX_RULES = 30_000;
const MAX_REGEX_RULES = 1000;
/** Regexes checked with the browser per list; any beyond are left out, unchecked. */
const MAX_REGEX_CHECKS = 1000;
const CACHE_PREFIX = 'dnrdelta/';

export interface DeltaCache {
  get(key: string): Promise<ArrayBuffer | undefined>;
  put(key: string, value: ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
}

export interface ActiveListVersion {
  /** Changes whenever the text or the compiler changes (cache key). */
  version: string;
  text(): Promise<string>;
}

export interface DeltaProviderOptions {
  api: ExtensionApi;
  /** The downloaded version in use, or null when the bundled one is current. */
  activeVersion(listId: string): Promise<ActiveListVersion | null>;
  /** The list's static ruleset as built; empty for lists without one (custom lists). */
  loadStatic(listId: string): Promise<DnrRule[]>;
  cache?: DeltaCache;
}

type RegexCheck = (o: { regex: string; isCaseSensitive: boolean }) => Promise<{ isSupported: boolean }>;

const regexKey = (source: string, caseSensitive: boolean) => `${caseSensitive ? 1 : 0}:${source}`;

function isDelta(v: unknown): v is DnrDelta {
  if (v === null || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return typeof d.listId === 'string' && Array.isArray(d.disable) && Array.isArray(d.add);
}

export function createDeltaProvider(o: DeltaProviderOptions): (listId: string) => Promise<DnrDelta | null> {
  const check = (o.api.declarativeNetRequest as { isRegexSupported?: RegexCheck } | undefined)
    ?.isRegexSupported;

  async function verdicts(
    staticRules: readonly DnrRule[],
    sources: { source: string; caseSensitive: boolean }[],
  ) {
    const known = new Map<string, boolean>();
    // A regex already in the static ruleset was checked when the extension was built.
    for (const r of staticRules) {
      const re = r.condition.regexFilter;
      if (re !== undefined) known.set(regexKey(re, r.condition.isUrlFilterCaseSensitive ?? false), true);
    }
    const unknown = sources.filter((s) => !known.has(regexKey(s.source, s.caseSensitive)));
    if (check) {
      const todo = unknown.slice(0, MAX_REGEX_CHECKS);
      for (let i = 0; i < todo.length; i += 50) {
        await Promise.all(
          todo.slice(i, i + 50).map(async (s) => {
            const ok = await check({ regex: s.source, isCaseSensitive: s.caseSensitive }).then(
              (r) => r.isSupported,
              () => false,
            );
            known.set(regexKey(s.source, s.caseSensitive), ok);
          }),
        );
      }
    }
    // Unchecked regexes are left out: one bad regex makes Chromium refuse the whole batch.
    return (source: string, caseSensitive: boolean) => known.get(regexKey(source, caseSensitive)) === true;
  }

  return async (listId) => {
    const active = await o.activeVersion(listId);
    if (!active) return null;
    // The layer is in the key: "My filters" were once compiled as a subscription.
    const key = `${CACHE_PREFIX}${listId}/${active.version}/${listLayer(listId)}`;
    const cached = await o.cache?.get(key).catch(() => undefined);
    if (cached) {
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(cached));
        if (isDelta(parsed) && parsed.listId === listId) return parsed;
      } catch {
        // Corrupt entry: rebuild it.
      }
    }
    const [text, staticRules] = await Promise.all([active.text(), o.loadStatic(listId)]);
    const { network } = parseList(text, {
      listId,
      layer: listLayer(listId),
      env: defaultPreprocessorEnv('chromium', 'dnr'),
      maxDiagnostics: 0,
    });
    const out = compileDnr(network, {
      maxRules: MAX_RULES,
      maxRegexRules: MAX_REGEX_RULES,
      regexVerdict: await verdicts(staticRules, regexesToCheck(network)),
      redirectResources: redirectPaths(trustsScriptlets(listId)),
      trustsUrlSkip,
    });
    const delta: DnrDelta = {
      ...computeDnrDelta(listId, staticRules, out.rules),
      redirects: out.redirects.map(({ priority, action, condition }) => ({ priority, action, condition })),
    };
    if (o.cache) {
      const cache = o.cache;
      await (async () => {
        for (const old of await cache.keys(`${CACHE_PREFIX}${listId}/`)) {
          if (old !== key) await cache.delete(old);
        }
        await cache.put(key, new TextEncoder().encode(JSON.stringify(delta)).buffer);
      })().catch(() => undefined); // the cache is an optimisation only
    }
    return delta;
  };
}
