/**
 * Reads a uBlock Origin or AdGuard (browser extension) settings backup and
 * works out what NoAd can carry over: lists, custom lists, the user's own
 * rules and trusted sites. Everything else is reported, item by item, with
 * the reason. Nothing is applied here; the background shows the plan first.
 *
 * The backup is untrusted input: it is size-limited by the caller, parsed as
 * JSON only, and every field is type-checked before use.
 */
import { CATALOG, type CatalogEntry, catalogEntry, isNoAdList } from '@noad/catalog';
import {
  type BackupImportItem,
  type BackupImportPlan,
  type Config,
  type CustomList,
  MAX_CUSTOM_LISTS,
  MAX_PAUSED_SITES,
} from '@noad/shared-types';
import { ADGUARD_FILTERS, UBO_LISTS } from './import-sources.generated.ts';

export class BackupImportError extends Error {
  override readonly name = 'BackupImportError';
}

/** uBO list ids that are one of NoAd's catalogue lists. */
const UBO_TO_CATALOG: Readonly<Record<string, string>> = {
  'ublock-filters': 'ubo-filters',
  'ublock-badware': 'ubo-badware',
  'ublock-privacy': 'ubo-privacy',
  'ublock-unbreak': 'ubo-unbreak',
  'ublock-quick-fixes': 'ubo-quick-fixes',
  'block-lan': 'ubo-lan',
  'ublock-annoyances': 'ubo-annoyances',
  'ublock-cookies-adguard': 'ubo-cookies',
  'ublock-cookies-easylist': 'ubo-cookies',
  easylist: 'easylist',
  easyprivacy: 'easyprivacy',
  'urlhaus-1': 'urlhaus',
  'curben-phishing': 'phishing-filter',
};
/** uBO lists close to, not the same as, a catalogue list: catalogue id and why. */
const UBO_APPROX: Readonly<Record<string, readonly [string, string]>> = {
  'adguard-spyware-url': [
    'adguard-url-tracking',
    ' uBlock Origin hosts its own edition of this list; NoAd uses the edition AdGuard builds.',
  ],
};
/** uBO lists that Fanboy's Annoyance List contains (it combines them). */
const UBO_IN_FANBOY = new Set([
  'easylist-annoyances',
  'fanboy-cookiemonster',
  'fanboy-social',
  'easylist-newsletters',
  'easylist-notifications',
]);
const ADGUARD_TO_CATALOG: Readonly<Record<string, string>> = {
  '101': 'easylist',
  '118': 'easyprivacy',
  '122': 'fanboy-annoyance',
  '17': 'adguard-url-tracking',
};
const ADGUARD_IN_FANBOY = new Set(['123']);

/** uBO's default trusted-site directives: browser-internal pages NoAd never filters anyway. */
const UBO_DEFAULT_TRUST = /^[a-z-]+-scheme$/;
/** uBO's default dynamic rules and switches (nothing to report). */
const UBO_DEFAULT_DYNAMIC =
  /^behind-the-scene \* (?:\*|inline-script|1p-script|3p-script|3p-frame|image|3p) noop$/;
const UBO_DEFAULT_SWITCHES = new Set(['no-large-media: behind-the-scene false', 'no-csp-reports: * true']);

const MODE_RANK = { light: 0, medium: 1, strong: 2, aggressive: 3 } as const;
const MODE_BY_RANK = ['light', 'medium', 'strong'] as const;

type Json = Record<string, unknown>;
/** Own-property lookup: ids from a backup must never reach Object.prototype. */
const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;
const isObj = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** A lowercase ASCII hostname, or null. */
export function normalizeHostname(input: string): string | null {
  const s = input.trim();
  if (!s || /[/\\?#@\s:*]/.test(s)) return null;
  try {
    const host = new URL(`http://${s}/`).hostname;
    return /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

const isHttpsUrl = (u: string) => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
};

const countRules = (text: string) =>
  text.split(/\r?\n/).filter((l) => {
    const t = l.trim();
    return (
      t !== '' && !t.startsWith('!') && !(t.startsWith('#') && !t.startsWith('##') && !t.startsWith('#@#'))
    );
  }).length;

class PlanBuilder {
  readonly items: BackupImportItem[] = [];
  readonly catalog = new Set<string>();
  readonly custom = new Map<string, string>(); // url -> title
  readonly sites = new Set<string>();
  userRules: BackupImportPlan['userRules'] = null;

  add(area: BackupImportItem['area'], source: string, status: BackupImportItem['status'], detail: string) {
    this.items.push({ area, source, status, detail });
  }

  /** A list given by address: a catalogue list if it is one, else a custom subscription. */
  listByUrl(url: string, title: string, source: string) {
    const entry = CATALOG.find((e) => e.url === url);
    if (entry) return this.catalogList(entry, source);
    if (!isHttpsUrl(url)) {
      this.add(
        'custom-lists',
        source,
        'unsupported',
        `Not an HTTPS address (${url}); NoAd downloads lists over HTTPS only.`,
      );
      return;
    }
    this.custom.set(url, title);
    this.add('custom-lists', source, 'imported', `Subscribed by address: ${url}`);
  }

  catalogList(
    entry: CatalogEntry,
    source: string,
    status: 'imported' | 'approximated' = 'imported',
    note = '',
  ) {
    if (entry.minMode === 'aggressive') {
      // Only Aggressive mode enables it, and Aggressive also blocks third-party scripts: subscribe instead.
      this.custom.set(entry.url, entry.title);
      this.add(
        'lists',
        source,
        status,
        `${entry.title}, subscribed by address (NoAd turns it on only in Aggressive mode).${note}`,
      );
      return;
    }
    this.catalog.add(entry.id);
    this.add('lists', source, status, `${entry.title}.${note}`);
  }

  rules(title: string, text: string, source: string, enabled: boolean) {
    const rules = countRules(text);
    if (rules === 0) return;
    if (!enabled) {
      this.add('rules', source, 'skipped', `${rules} rules, turned off in the backup.`);
      return;
    }
    this.userRules = { title, text, rules };
    this.add(
      'rules',
      source,
      'imported',
      `${rules} rules, as a custom list "${title}". Rules NoAd cannot enforce are listed when the list is checked.`,
    );
  }

  trustedSite(entry: string, source: string) {
    const host = normalizeHostname(entry.startsWith('*.') ? entry.slice(2) : entry);
    if (host) {
      this.sites.add(host);
      this.add(
        'trusted-sites',
        source,
        entry.startsWith('*.') ? 'approximated' : 'imported',
        entry.startsWith('*.')
          ? `Paused ${host}; NoAd pauses the site and all its subdomains.`
          : `Paused ${host} (and its subdomains).`,
      );
      return;
    }
    // A URL whose path is the whole site is a hostname in disguise.
    try {
      const url = new URL(entry);
      const h = normalizeHostname(url.hostname);
      if (h && /^https?:$/.test(url.protocol) && /^\/\*?$/.test(url.pathname) && !url.search) {
        this.sites.add(h);
        this.add('trusted-sites', source, 'imported', `Paused ${h} (and its subdomains).`);
        return;
      }
    } catch {
      // not a URL
    }
    this.add(
      'trusted-sites',
      source,
      'unsupported',
      'NoAd pauses whole sites only; path and pattern rules are not imported (pause the site from the popup if you want it).',
    );
  }

  build(
    format: BackupImportPlan['format'],
    sourceVersion: string | null,
    exportedAt: number | null,
  ): BackupImportPlan {
    const catalogLists = CATALOG.filter((e) => this.catalog.has(e.id)).map((e) => e.id);
    let rank = 0;
    for (const e of CATALOG) if (this.catalog.has(e.id)) rank = Math.max(rank, MODE_RANK[e.minMode]);
    const mode = MODE_BY_RANK[Math.min(rank, 2)]!;
    // Threat lists and NoAd's own lists stay on: an import never lowers protection
    // against malware and phishing, and other blockers do not have NoAd's lists.
    const turnOff = CATALOG.filter(
      (e) =>
        MODE_RANK[e.minMode] <= rank &&
        !this.catalog.has(e.id) &&
        e.category !== 'security' &&
        !isNoAdList(e.id),
    ).map((e) => e.id);
    return {
      format,
      sourceVersion,
      exportedAt,
      catalogLists,
      mode,
      turnOff,
      customLists: [...this.custom].map(([url, title]) => ({ title, url, allowed: false })),
      userRules: this.userRules,
      pausedSites: [...this.sites].sort(),
      items: this.items,
    };
  }
}

// ------------------------------------------------------- uBlock Origin ----

function fromUbo(b: Json): BackupImportPlan {
  const p = new PlanBuilder();
  const selected = Array.isArray(b['selectedFilterLists']) ? strings(b['selectedFilterLists']) : null;
  for (const id of selected ?? []) {
    if (id === 'user-filters') continue;
    const catalogId = own(UBO_TO_CATALOG, id);
    const known = own(UBO_LISTS, id);
    const approx = own(UBO_APPROX, id);
    if (catalogId) {
      p.catalogList(catalogEntry(catalogId)!, id);
    } else if (approx) {
      p.catalogList(catalogEntry(approx[0])!, id, 'approximated', approx[1]);
    } else if (UBO_IN_FANBOY.has(id)) {
      p.catalogList(
        catalogEntry('fanboy-annoyance')!,
        id,
        'approximated',
        ` It contains ${known?.title ?? id}, together with the other EasyList annoyance lists.`,
      );
    } else if (known) {
      p.listByUrl(known.url, known.title, id);
    } else if (/^https?:\/\//.test(id)) {
      p.listByUrl(id, new URL(id).hostname, id);
    } else {
      p.add(
        'lists',
        id,
        'unsupported',
        'Unknown uBlock Origin list id; add the list by its address if you still want it.',
      );
    }
  }
  // Old backups kept imported list addresses separately.
  for (const url of [...strings(b['importedLists']), ...(str(b['externalLists']) ?? '').split(/\s+/)]) {
    if (url && !p.custom.has(url) && !selected?.includes(url)) p.listByUrl(url, new URL(url).hostname, url);
  }

  const userFilters = str(b['userFilters']);
  if (userFilters) {
    p.rules(
      'uBlock Origin – My filters',
      userFilters,
      'My filters',
      selected === null || selected.includes('user-filters'),
    );
  }

  // Trusted sites: an array in current versions, a newline-separated string in old ones.
  const trusted = Array.isArray(b['whitelist'])
    ? strings(b['whitelist'])
    : (str(b['netWhitelist']) ?? str(b['whitelist']) ?? '').split('\n');
  for (const raw of trusted) {
    const entry = raw.trim();
    if (!entry || entry.startsWith('#')) continue;
    if (UBO_DEFAULT_TRUST.test(entry)) continue;
    p.trustedSite(entry, entry);
  }

  const dynamic = (str(b['dynamicFilteringString']) ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !UBO_DEFAULT_DYNAMIC.test(l));
  if (dynamic.length > 0) {
    const global3p = dynamic.includes('* * 3p-script block') && dynamic.includes('* * 3p-frame block');
    p.add(
      'dynamic-filtering',
      `${dynamic.length} dynamic filtering rule${dynamic.length === 1 ? '' : 's'}`,
      'unsupported',
      `NoAd has no dynamic filtering matrix.${global3p ? ' Blocking third-party scripts and frames everywhere is what NoAd’s Aggressive mode does.' : ''} Per-site rules will be possible with site policies (Phase 5).`,
    );
  }
  const switches = (str(b['hostnameSwitchesString']) ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !UBO_DEFAULT_SWITCHES.has(l));
  const switchNames = [...new Set(switches.map((l) => l.split(':')[0] ?? l))];
  for (const name of switchNames) {
    const n = switches.filter((l) => l.startsWith(`${name}:`)).length;
    p.add(
      'switches',
      name,
      'unsupported',
      `${n} per-site setting${n === 1 ? '' : 's'}; NoAd has no equivalent yet.`,
    );
  }
  if ((str(b['urlFilteringString']) ?? '').trim()) {
    p.add('dynamic-filtering', 'URL rules', 'unsupported', 'NoAd has no dynamic URL filtering.');
  }
  if (isObj(b['userSettings']) || isObj(b['hiddenSettings'])) {
    p.add(
      'settings',
      'uBlock Origin settings',
      'skipped',
      'Appearance and advanced settings do not carry over; NoAd has its own.',
    );
  }
  const ts = typeof b['timeStamp'] === 'number' ? b['timeStamp'] : null;
  return p.build('ublock-origin', str(b['version']), ts);
}

// -------------------------------------------------------------- AdGuard ----

function fromAdguard(b: Json): BackupImportPlan {
  const p = new PlanBuilder();
  const filters = isObj(b['filters']) ? b['filters'] : {};
  const enabled = Array.isArray(filters['enabled-filters'])
    ? (filters['enabled-filters'] as unknown[]).filter((x): x is number => Number.isInteger(x))
    : [];
  for (const n of enabled) {
    const id = String(n);
    const known = own(ADGUARD_FILTERS, id);
    const label = known ? `${known.title} (#${id})` : `Filter #${id}`;
    const catalogId = own(ADGUARD_TO_CATALOG, id);
    if (catalogId) p.catalogList(catalogEntry(catalogId)!, label);
    else if (ADGUARD_IN_FANBOY.has(id)) {
      p.catalogList(
        catalogEntry('fanboy-annoyance')!,
        label,
        'approximated',
        ' It contains this list together with the other EasyList annoyance lists.',
      );
    } else if (n >= 1000) {
      // AdGuard numbers custom filters from 1000; they are described under custom-filters.
      continue;
    } else if (known) p.listByUrl(known.url, known.title, label);
    else
      p.add(
        'lists',
        label,
        'unsupported',
        'Unknown AdGuard filter; add it by its address if you still want it.',
      );
  }
  for (const f of Array.isArray(filters['custom-filters']) ? filters['custom-filters'] : []) {
    if (!isObj(f)) continue;
    const url = str(f['customUrl']);
    if (!url) continue;
    const title = str(f['title']) ?? url;
    if (f['enabled'] === false) p.add('custom-lists', title, 'skipped', 'Turned off in the backup.');
    else p.listByUrl(url, title, title);
  }
  const user = isObj(filters['user-filter']) ? filters['user-filter'] : null;
  if (user) {
    const text = str(user['rules']) ?? '';
    const disabled = new Set((str(user['disabled-rules']) ?? '').split('\n').map((l) => l.trim()));
    const kept = text
      .split('\n')
      .filter((l) => !disabled.has(l.trim()))
      .join('\n');
    p.rules('AdGuard – User rules', kept, 'User rules', user['enabled'] !== false);
  }
  const allow = isObj(filters['whitelist']) ? filters['whitelist'] : null;
  if (allow && allow['enabled'] !== false) {
    if (allow['inverted'] === true) {
      p.add(
        'trusted-sites',
        'Inverted allowlist',
        'unsupported',
        'AdGuard was set to filter only the listed sites; NoAd filters everywhere except paused sites. Nothing imported.',
      );
    } else for (const d of strings(allow['domains'])) p.trustedSite(d, d);
  }
  const general = isObj(b['general-settings']) ? b['general-settings'] : {};
  if (general['allow-acceptable-ads'] === true) {
    p.add(
      'settings',
      'Search ads and self-promotion',
      'unsupported',
      'NoAd has no "acceptable ads" exception; nothing is unblocked.',
    );
  }
  if (isObj(b['stealth'])) {
    p.add(
      'settings',
      'Stealth mode',
      'unsupported',
      'Tracking protection settings arrive with the privacy layer (Phase 6).',
    );
  }
  p.add(
    'settings',
    'AdGuard settings',
    'skipped',
    'Appearance, update interval and other settings do not carry over.',
  );
  return p.build('adguard', str(b['protocol-version']), null);
}

/** Reads a backup file's text. Throws BackupImportError when it is not a backup NoAd understands. */
export function parseBackup(text: string): BackupImportPlan {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new BackupImportError('The file is not JSON: choose a uBlock Origin or AdGuard settings backup.');
  }
  if (!isObj(data)) throw new BackupImportError('The file is not a settings backup.');
  if ('selectedFilterLists' in data || 'userFilters' in data || 'netWhitelist' in data) return fromUbo(data);
  if ('protocol-version' in data && isObj(data['filters'])) return fromAdguard(data);
  throw new BackupImportError(
    'Unrecognised backup: NoAd reads uBlock Origin and AdGuard (browser extension) backups.',
  );
}

export interface ImportChoice {
  lists: boolean;
  customLists: readonly string[];
  userRules: boolean;
  pausedSites: boolean;
}

export interface AppliedImport {
  config: Config;
  /** Custom lists added by address (to download). */
  newLists: CustomList[];
  /** The custom list that holds the backup's own rules (text: `plan.userRules.text`). */
  rulesList: CustomList | null;
  /** Items added while applying (lists not added, and why). */
  items: BackupImportItem[];
}

/**
 * The settings after an import plan is applied (pure: the background then
 * downloads and imports list text; the CLI writes a NoAd backup).
 */
export function applyImportPlan(
  before: Config,
  plan: BackupImportPlan,
  choose: ImportChoice,
  now: () => number,
): AppliedImport {
  const items: BackupImportItem[] = [];
  const taken = new Set(before.lists.custom.map((c) => c.url).filter((u): u is string => u !== null));
  const wanted = plan.customLists.filter((l) => choose.customLists.includes(l.url) && !taken.has(l.url));
  const room = MAX_CUSTOM_LISTS - before.lists.custom.length - (choose.userRules && plan.userRules ? 1 : 0);
  const adding = wanted.slice(0, Math.max(0, room));
  for (const l of wanted.slice(adding.length)) {
    items.push({
      area: 'custom-lists',
      source: l.title,
      status: 'unsupported',
      detail: `Not added: at most ${MAX_CUSTOM_LISTS} custom lists.`,
    });
  }
  let n = now();
  const ids = new Set(before.lists.custom.map((c) => c.id));
  const nextId = () => {
    let id = `custom-${(n++).toString(36)}`;
    while (ids.has(id)) id = `custom-${(n++).toString(36)}`;
    ids.add(id);
    return id;
  };
  const newLists: CustomList[] = adding.map((l) => ({
    id: nextId(),
    title: l.title.slice(0, 100) || 'Imported list',
    url: l.url,
    enabled: true,
    addedAt: now(),
  }));
  const rulesList: CustomList | null =
    choose.userRules && plan.userRules && room > 0
      ? { id: nextId(), title: plan.userRules.title, url: null, enabled: true, addedAt: now() }
      : null;

  let next = before;
  if (choose.lists && plan.catalogLists.length > 0) {
    next = {
      ...next,
      protection: { ...next.protection, mode: plan.mode },
      lists: { ...next.lists, disabled: [...plan.turnOff].sort() },
    };
  }
  if (choose.pausedSites && plan.pausedSites.length > 0) {
    const sites = [...new Set([...next.protection.pausedSites, ...plan.pausedSites])].sort();
    if (sites.length > MAX_PAUSED_SITES) throw new Error(`At most ${MAX_PAUSED_SITES} sites can be paused.`);
    next = { ...next, protection: { ...next.protection, pausedSites: sites } };
  }
  const custom = [...newLists, ...(rulesList ? [rulesList] : [])];
  if (custom.length > 0)
    next = { ...next, lists: { ...next.lists, custom: [...next.lists.custom, ...custom] } };
  return { config: next, newLists, rulesList, items };
}
