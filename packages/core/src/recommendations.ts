/**
 * Opt-in local list recommendations.
 *
 * With the setting on, the top frame of each page reports two facts: whether a
 * cookie-consent banner is on the page, and the page's language. NoAd keeps
 * only counts (no addresses, no sites) in extension storage on this device and
 * suggests lists that fit: the cookie-notice list, regional ad lists. Nothing
 * leaves the device. Turning the setting off deletes the counts.
 */
import { COOKIE_LIST, REGIONAL_LISTS, type RecommendedList } from '@noad/catalog';
import {
  RECOMMEND_CONSENT_MIN,
  RECOMMEND_LANGUAGE_MIN,
  RECOMMEND_LANGUAGE_SHARE,
  RECOMMEND_MAX_LANGUAGES,
  type RecommendationItem,
  type RecommendationsView,
} from '@noad/shared-types';

export const RECOMMENDATIONS_KEY = 'recommendations';
const SAVE_DELAY_MS = 1000;
const MAX_COUNT = 1_000_000_000;

interface StoreLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

interface Counts {
  pages: number;
  consent: number;
  languages: Record<string, number>;
}

const empty = (): Counts => ({ pages: 0, consent: 0, languages: {} });
const isCount = (x: unknown): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= MAX_COUNT;

/** Stored counts, checked: anything damaged starts again from zero. */
function parseCounts(raw: unknown): Counts {
  if (typeof raw !== 'object' || raw === null) return empty();
  const r = raw as Record<string, unknown>;
  if (
    !isCount(r['pages']) ||
    !isCount(r['consent']) ||
    typeof r['languages'] !== 'object' ||
    r['languages'] === null
  )
    return empty();
  const languages: Record<string, number> = {};
  for (const [k, n] of Object.entries(r['languages']).slice(0, RECOMMEND_MAX_LANGUAGES))
    if (/^[a-z]{2,3}$/.test(k) && isCount(n)) languages[k] = n;
  return { pages: r['pages'], consent: r['consent'], languages };
}

/** What the rest of NoAd tells the service about the current settings. */
export interface RecommendationContext {
  enabled: boolean;
  /** The cookie-notice list is already in use (Strong mode or above, not turned off). */
  cookieListInUse: boolean;
  /** Addresses of subscribed custom lists. */
  customUrls: readonly string[];
}

export interface PageFacts {
  consent?: boolean | undefined;
  lang?: string | undefined;
}

export class RecommendationService {
  readonly #store: StoreLike;
  #counts: Counts | null = null;
  #loading: Promise<Counts> | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(store: StoreLike) {
    this.#store = store;
  }

  async #load(): Promise<Counts> {
    if (this.#counts) return this.#counts;
    this.#loading ??= this.#store
      .get(RECOMMENDATIONS_KEY)
      .then((r) => parseCounts(r[RECOMMENDATIONS_KEY]))
      .catch(() => empty());
    this.#counts = await this.#loading;
    return this.#counts;
  }

  /** Counts one page (top frame). Call only with the setting on. */
  async observe(facts: PageFacts): Promise<void> {
    const c = await this.#load();
    if (c.pages >= MAX_COUNT) return;
    c.pages++;
    if (facts.consent === true) c.consent++;
    const lang = facts.lang;
    if (lang !== undefined && /^[a-z]{2,3}$/.test(lang)) {
      if (lang in c.languages) c.languages[lang]!++;
      else if (Object.keys(c.languages).length < RECOMMEND_MAX_LANGUAGES) c.languages[lang] = 1;
    }
    this.#timer ??= setTimeout(() => {
      this.#timer = null;
      void this.#store.set({ [RECOMMENDATIONS_KEY]: this.#counts ?? empty() }).catch(() => undefined);
    }, SAVE_DELAY_MS);
  }

  /** Deletes the counts. */
  async clear(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#counts = empty();
    await this.#store.remove(RECOMMENDATIONS_KEY);
  }

  async view(ctx: RecommendationContext): Promise<RecommendationsView> {
    if (!ctx.enabled) {
      return { enabled: false, pages: 0, consentPages: 0, languages: [], items: [], noListFor: [] };
    }
    const c = await this.#load();
    const subscribed = new Set(ctx.customUrls);
    const items: RecommendationItem[] = [];
    const add = (l: RecommendedList, reason: string) => {
      if (!subscribed.has(l.url)) items.push(toItem(l, reason));
    };
    if (!ctx.cookieListInUse && c.consent >= RECOMMEND_CONSENT_MIN)
      add(COOKIE_LIST, `${c.consent} of ${c.pages} pages you opened showed a cookie-consent banner.`);
    const languages = Object.entries(c.languages)
      .map(([lang, pages]) => ({ lang, pages }))
      .sort((a, b) => b.pages - a.pages || a.lang.localeCompare(b.lang));
    const noListFor: string[] = [];
    for (const { lang, pages } of languages) {
      if (lang === 'en' || pages < RECOMMEND_LANGUAGE_MIN || pages / c.pages < RECOMMEND_LANGUAGE_SHARE)
        continue;
      const list = REGIONAL_LISTS.find((l) => l.languages.includes(lang));
      if (list === undefined) noListFor.push(lang);
      else if (!items.some((i) => i.id === list.id))
        add(list, `${pages} of ${c.pages} pages you opened were in language "${lang}".`);
    }
    return { enabled: true, pages: c.pages, consentPages: c.consent, languages, items, noListFor };
  }
}

function toItem(l: RecommendedList, reason: string): RecommendationItem {
  return {
    id: l.id,
    title: l.title,
    category: l.category,
    url: l.url,
    homepage: l.homepage,
    license: l.license,
    reason,
  };
}
