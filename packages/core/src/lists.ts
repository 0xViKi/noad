/**
 * Filter-list management in the background: which lists are subscribed (the
 * catalogue, minus lists turned off, plus custom lists), scheduled and manual
 * updates through the safe pipeline, rollback, held versions, local imports,
 * and the overview the UI shows.
 */
import {
  CATALOG,
  type ListSelection,
  catalogIdsFor,
  generatedList,
  isCatalogList,
  catalogEntry,
  isNoAdList,
  NOAD_FILTERS_PAGE,
  NOAD_LISTS,
  NOAD_LIST_KINDS,
  parseNoAdList,
  MY_DOMAIN_LISTS,
  myDomainRules,
} from '@noad/catalog';
import { type EnforcementBackend, type ExtensionApi, browserStorageArea } from '@noad/browser-adapters';
import { checkRulesText, isCommentLine } from '@noad/simulator/user-rules';
import {
  type ListContext,
  type ListManager,
  type ListProfile,
  type ListSource,
  type UpdateResult,
  analyzeLists,
  type AppliedImport,
  applyImportPlan,
  parseBackup,
  profileList,
} from '@noad/filter-list-manager';
import type {
  BackupImportItem,
  BackupImportPlan,
  BackupImportResult,
  Config,
  CustomList,
  ListIntelligence,
  NoAdListsView,
  ListRow,
  ListUpdateSummary,
  ListsOverview,
  MyFiltersSaveResult,
  MyFiltersView,
  MyDomain,
  MyDomainsChange,
  MyDomainsView,
  DomainKind,
} from '@noad/shared-types';
import {
  DOMAIN_KINDS,
  MAX_MY_DOMAINS,
  highestMode,
  MAX_CUSTOM_LISTS,
  MAX_MY_FILTERS_HISTORY_CHARS,
  MAX_MY_FILTERS_VERSIONS,
  NOAD_BACKUP_FORMAT,
  NOAD_BACKUP_VERSION,
  type NoadBackup,
  parseNoadBackup,
  type NoadBackupImportResult,
  type NoadImportPreview,
  compareBackups,
  CONFIG_SCHEMA_VERSION,
} from '@noad/shared-types';

/** The custom list the element picker saves to. */
export const MY_FILTERS_ID = 'custom-myfilters';
export const MY_FILTERS_TITLE = 'My filters';
/** Header lines NoAd writes (and once wrote) above the user's text. */
const MY_FILTERS_HEADER = /^! (Title: My filters|Made with NoAd's element picker\.)\s*$/;
const MY_FILTERS_VERSIONS_KEY = 'myfilters.versions';

interface StoredVersion {
  at: number;
  text: string;
  reason: string;
}

/** The rules of a My filters text (comments and blank lines left out). */
function rulesOf(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !isCommentLine(l));
}

/** Rules trimmed, line ends unified, trailing blank lines dropped. */
function normalizeRulesText(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => (isCommentLine(l) ? l.trimEnd() : l.trim()));
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}
import { type ConfigRepository, migrateConfigData } from '@noad/storage';
import { domainsOfRules, normalizeDomain } from './my-domains.ts';
import type { ActivityLog } from './activity.ts';

export const LIST_UPDATE_ALARM = 'noad-list-updates';

export interface BundledInfo {
  sha256: string;
  /** ISO date from lists.lock.json. */
  fetchedAt: string;
}

export interface ListServiceDeps {
  api: ExtensionApi;
  config: ConfigRepository;
  backend: EnforcementBackend;
  manager: ListManager;
  bundledInfo(id: string): Promise<BundledInfo | null>;
  /** Re-applies settings and the list selection to enforcement. */
  sync(): Promise<void>;
  now?: () => number;
  /** Update outcomes are logged here (Dashboard → Activity). */
  activity?: ActivityLog;
}

const DAY = 86_400_000;

export class ListService {
  readonly #d: ListServiceDeps;
  /** Profiles are costly (every list parsed): kept per list version while the worker lives. */
  readonly #profiles = new Map<string, ListProfile>();
  #intel: { key: string; value: ListIntelligence } | null = null;
  #intelRunning: Promise<ListIntelligence> | null = null;
  constructor(deps: ListServiceDeps) {
    this.#d = deps;
  }

  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  /** The source record for any list id (catalogue or custom). */
  source(id: string, config?: Config): ListSource | null {
    const entry = catalogEntry(id);
    if (entry) return { id, url: entry.url, bundled: true, ...(isNoAdList(id) ? { mayBeEmpty: true } : {}) };
    const custom = config?.lists.custom.find((c) => c.id === id);
    if (custom) return { id, url: custom.url, bundled: false };
    if (id.startsWith('custom-')) return { id, url: null, bundled: false };
    return null;
  }

  /** What enforcement should use: turned-off lists, and custom lists that have a version. */
  async selection(config: Config): Promise<ListSelection> {
    const custom: string[] = [];
    for (const c of config.lists.custom) {
      if (!c.enabled) continue;
      if ((await this.#d.manager.state(c.id)).active !== null) custom.push(c.id);
    }
    return { disabled: config.lists.disabled, custom };
  }

  /** Lists that are subscribed now: the mode's catalogue lists plus enabled custom ones. */
  #subscribed(config: Config): ListSource[] {
    const out: ListSource[] = [];
    // The strongest mode in use: a site's own mode can need lists the global one does not.
    for (const id of catalogIdsFor(highestMode(config.protection), {
      disabled: config.lists.disabled,
      custom: [],
    })) {
      const s = this.source(id, config);
      if (s) out.push(s);
    }
    for (const c of config.lists.custom) if (c.enabled) out.push({ id: c.id, url: c.url, bundled: false });
    return out;
  }

  /** Scheduled check (the alarm): only lists that are due, and only with automatic updates on. */
  async updateDue(): Promise<UpdateResult[]> {
    const { config } = await this.#d.config.load();
    if (!config.lists.autoUpdate) return [];
    const results = await this.#d.manager.updateDue(this.#subscribed(config));
    await this.#afterUpdates(results);
    return results;
  }

  /** "Update now": the given lists, or every subscribed downloadable list. */
  async updateNow(ids?: readonly string[]): Promise<ListUpdateSummary> {
    const { config } = await this.#d.config.load();
    const sources = ids
      ? ids.map((id) => this.source(id, config)).filter((s): s is ListSource => s !== null)
      : this.#subscribed(config);
    const results: UpdateResult[] = [];
    for (const s of sources) if (s.url !== null) results.push(await this.#d.manager.update(s));
    await this.#afterUpdates(results);
    return this.#summary(results);
  }

  /** A custom list that got its first version must enter the selection. */
  async #afterUpdates(results: readonly UpdateResult[]): Promise<void> {
    if (results.some((r) => r.outcome === 'updated' && !isCatalogList(r.id))) await this.#d.sync();
    await this.#logUpdates(results).catch(() => undefined);
  }

  async #logUpdates(results: readonly UpdateResult[]): Promise<void> {
    const a = this.#d.activity;
    if (!a || results.length === 0) return;
    const { config } = await this.#d.config.load();
    const name = (id: string) =>
      catalogEntry(id)?.title ?? config.lists.custom.find((c) => c.id === id)?.title ?? id;
    const updated = results.filter((r) => r.outcome === 'updated');
    const held = results.filter((r) => r.outcome === 'held');
    const failed = results.filter((r) => r.outcome === 'failed' || r.outcome === 'activation-failed');
    if (updated.length > 0)
      await a.add(
        'list-update',
        'info',
        updated.length === 1 ? `List updated: ${name(updated[0]!.id)}` : `${updated.length} lists updated`,
        updated.map((r) => name(r.id)).join(', '),
      );
    const bad = [...failed, ...held];
    if (bad.length > 0)
      await a.add(
        'list-failure',
        'warning',
        bad.length === 1
          ? `List update ${held.length ? 'held for review' : 'failed'}: ${name(bad[0]!.id)}`
          : `${bad.length} list updates failed or were held`,
        bad
          .map(
            (r) =>
              `${name(r.id)}: ${r.outcome === 'held' ? 'held for review' : (r.problems[0]?.message ?? 'failed')}.`,
          )
          .join(' '),
      );
  }

  async rollback(id: string): Promise<ListsOverview> {
    const { config } = await this.#d.config.load();
    await this.#d.manager.rollback(this.#require(id, config));
    return this.overview();
  }

  async acceptHeld(id: string): Promise<ListUpdateSummary> {
    const { config } = await this.#d.config.load();
    const r = await this.#d.manager.acceptHeld(this.#require(id, config));
    await this.#afterUpdates([r]);
    return this.#summary([r]);
  }

  async discardHeld(id: string): Promise<ListsOverview> {
    await this.#d.manager.discardHeld(id);
    return this.overview();
  }

  async setEnabled(id: string, enabled: boolean): Promise<ListsOverview> {
    if (isCatalogList(id) || generatedList(id) !== undefined) {
      await this.#d.config.updateLists((l) => ({
        ...l,
        disabled: enabled ? l.disabled.filter((x) => x !== id) : [...new Set([...l.disabled, id])].sort(),
      }));
    } else {
      await this.#d.config.updateLists((l) => {
        if (!l.custom.some((c) => c.id === id)) throw new Error(`Unknown list "${id}".`);
        return { ...l, custom: l.custom.map((c) => (c.id === id ? { ...c, enabled } : c)) };
      });
    }
    await this.#d.sync();
    return this.overview();
  }

  async setAutoUpdate(enabled: boolean): Promise<ListsOverview> {
    await this.#d.config.updateLists((l) => ({ ...l, autoUpdate: enabled }));
    return this.overview();
  }

  /**
   * Subscribes to a list by URL. The address's host must already be allowed
   * (the bundled lists' host is declared; any other needs the user's grant,
   * which only a page can ask for).
   */
  async addCustom(title: string, url: string): Promise<ListUpdateSummary> {
    const origin = new URL(url).origin;
    const allowed = await this.#d.api.permissions.contains({ origins: [`${origin}/*`] });
    if (!allowed) {
      throw new Error(`NoAd may not download from ${origin} yet: allow access to that site first.`);
    }
    const { config } = await this.#d.config.load();
    if (config.lists.custom.some((c) => c.url === url)) throw new Error('That list is already subscribed.');
    const entry = await this.#addEntry(title, url);
    const r = await this.#d.manager.update({ id: entry.id, url, bundled: false }, { force: true });
    await this.#afterUpdates([r]);
    return this.#summary([r]);
  }

  /** Adds a list from text the user picked from a file. */
  async importCustom(title: string, text: string): Promise<ListUpdateSummary> {
    const entry = await this.#addEntry(title, null);
    let r: UpdateResult;
    try {
      r = await this.#d.manager.importText({ id: entry.id, url: null, bundled: false }, text);
    } catch (err) {
      await this.#removeEntry(entry.id);
      throw err;
    }
    if (r.outcome === 'failed') await this.#removeEntry(entry.id);
    await this.#afterUpdates([r]);
    return this.#summary([r]);
  }

  /** The text of "My filters" (comments and groups included), without NoAd's header. */
  async myFiltersText(): Promise<string> {
    const { config } = await this.#d.config.load();
    if (!config.lists.custom.some((c) => c.id === MY_FILTERS_ID)) return '';
    const text = await this.#d.manager
      .activeText({ id: MY_FILTERS_ID, url: null, bundled: false })
      .catch(() => '');
    const lines = text.split('\n');
    while (lines.length > 0 && MY_FILTERS_HEADER.test(lines[0]!)) lines.shift();
    while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
    return lines.join('\n');
  }

  /** The filters in "My filters" (made with the element picker, the logger or the editor), in order. */
  async myFilters(): Promise<string[]> {
    return rulesOf(await this.myFiltersText());
  }

  /** The editor's view: the text, and the versions it replaced. */
  async myFiltersView(): Promise<MyFiltersView> {
    const text = await this.myFiltersText();
    const versions = (await this.#versions()).map(({ at, text: t, reason }) => ({
      at,
      reason,
      rules: rulesOf(t).length,
      lines: t === '' ? 0 : t.split('\n').length,
    }));
    return { text, rules: rulesOf(text).length, versions };
  }

  /** The text of an earlier version. */
  async myFiltersVersion(at: number): Promise<string> {
    const v = (await this.#versions()).find((x) => x.at === at);
    if (!v) throw new Error('That version is no longer kept.');
    return v.text;
  }

  /**
   * Saves the whole text from the editor. Every line is checked first: with an
   * error nothing is saved. The text it replaces becomes a version.
   */
  saveMyFiltersText(text: string, reason = 'Saved in the rule editor'): Promise<MyFiltersSaveResult> {
    return this.#myFiltersSerial(async () => {
      // Problems are reported against the text as typed (same line numbers).
      const { problems } = checkRulesText(text);
      const body = normalizeRulesText(text);
      if (problems.some((p) => p.severity === 'error')) {
        return { saved: false, problems, view: await this.myFiltersView() };
      }
      if (body !== (await this.myFiltersText())) await this.#writeBody(body, reason);
      return { saved: true, problems, view: await this.myFiltersView() };
    });
  }

  /** Adds a filter to "My filters", creating the list on first use. Callers check the filter. */
  addMyFilter(filter: string): Promise<string[]> {
    return this.#myFiltersSerial(async () => {
      const body = await this.myFiltersText();
      if (rulesOf(body).includes(filter)) return rulesOf(body);
      const next = body === '' ? filter : `${body}\n${filter}`;
      await this.#writeBody(next, `Added ${filter.length > 60 ? `${filter.slice(0, 60)}…` : filter}`);
      return rulesOf(next);
    });
  }

  /** Removes a filter from "My filters"; the list goes when nothing is left. */
  removeMyFilter(filter: string): Promise<string[]> {
    return this.#myFiltersSerial(async () => {
      const body = await this.myFiltersText();
      if (!rulesOf(body).includes(filter)) return rulesOf(body);
      const next = body
        .split('\n')
        .filter((l) => l.trim() !== filter)
        .join('\n');
      await this.#writeBody(next, `Removed ${filter.length > 60 ? `${filter.slice(0, 60)}…` : filter}`);
      return rulesOf(next);
    });
  }

  async #versions(): Promise<StoredVersion[]> {
    const raw = await browserStorageArea(this.#d.api.storage.local).get<unknown>(MY_FILTERS_VERSIONS_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (v): v is StoredVersion =>
        typeof v === 'object' &&
        v !== null &&
        typeof (v as StoredVersion).at === 'number' &&
        typeof (v as StoredVersion).text === 'string' &&
        typeof (v as StoredVersion).reason === 'string',
    );
  }

  /** Writes the text (creating or removing the list as needed); the previous text becomes a version. */
  async #writeBody(body: string, reason: string): Promise<void> {
    const before = await this.myFiltersText();
    const { config } = await this.#d.config.load();
    const exists = config.lists.custom.some((c) => c.id === MY_FILTERS_ID);
    if (body.trim() === '') {
      if (exists) await this.removeCustom(MY_FILTERS_ID);
    } else {
      if (!exists) {
        await this.#d.config.updateLists((l) => {
          if (l.custom.length >= MAX_CUSTOM_LISTS) {
            throw new Error(`At most ${MAX_CUSTOM_LISTS} custom lists: remove one to save your filters.`);
          }
          const entry: CustomList = {
            id: MY_FILTERS_ID,
            title: MY_FILTERS_TITLE,
            url: null,
            enabled: true,
            addedAt: this.#now(),
          };
          return { ...l, custom: [...l.custom, entry] };
        });
      }
      try {
        const text = `! Title: ${MY_FILTERS_TITLE}\n${body}\n`;
        const r = await this.#d.manager.importText({ id: MY_FILTERS_ID, url: null, bundled: false }, text);
        if (r.outcome === 'failed' || r.outcome === 'held') {
          throw new Error(`My filters could not be saved: ${r.problems.map((p) => p.message).join(' ')}`);
        }
      } catch (err) {
        if (!exists) await this.#removeEntry(MY_FILTERS_ID);
        throw err;
      }
      // A new list must enter the selection; an existing one is refreshed on activation.
      await this.#d.sync();
    }
    await this.#keepVersion(before, body, reason);
  }

  /** Keeps the text that `body` replaced as a My filters version. */
  async #keepVersion(before: string, body: string, reason: string): Promise<void> {
    if (before === '' || before === body) return;
    let versions = [{ at: this.#now(), text: before, reason }, ...(await this.#versions())];
    versions = versions.slice(0, MAX_MY_FILTERS_VERSIONS);
    let total = 0;
    versions = versions.filter((v) => (total += v.text.length) <= MAX_MY_FILTERS_HISTORY_CHARS);
    await browserStorageArea(this.#d.api.storage.local).set(MY_FILTERS_VERSIONS_KEY, versions);
  }

  /** What a NoAd backup file would change (nothing is replaced). */
  async previewNoadBackup(text: string): Promise<NoadImportPreview> {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error('This file is not a NoAd backup (not JSON).');
    }
    const file = parseNoadBackup(raw);
    if (!file) throw new Error('This file is not a NoAd backup, or it is damaged.');
    const { config, migratedFrom } = migrateConfigData(file.config);
    const current = await this.exportBackup();
    const { config: now } = await this.#d.config.load();
    return compareBackups(
      { config: now, localLists: current.localLists },
      { config, localLists: file.localLists },
      {
        exportedAt: file.exportedAt,
        app: file.app,
        migratedFrom: migratedFrom === CONFIG_SCHEMA_VERSION ? null : migratedFrom,
      },
    );
  }

  /** Every domain the user blocked, by kind, sorted. */
  async myDomains(): Promise<MyDomainsView> {
    const { config } = await this.#d.config.load();
    const domains: MyDomain[] = [];
    for (const kind of DOMAIN_KINDS) {
      const { id } = MY_DOMAIN_LISTS[kind];
      if (!config.lists.custom.some((c) => c.id === id)) continue;
      const text = await this.#d.manager.activeText({ id, url: null, bundled: false }).catch(() => '');
      for (const domain of domainsOfRules(text)) domains.push({ domain, kind });
    }
    domains.sort((a, b) => a.domain.localeCompare(b.domain));
    return { domains, max: MAX_MY_DOMAINS };
  }

  /**
   * Blocks domains (and their subdomains) as `kind`. A domain already blocked
   * as another kind moves. Returns the new view and what was refused.
   */
  addMyDomains(input: readonly string[], kind: DomainKind): Promise<MyDomainsChange> {
    return this.#myFiltersSerial(async () => {
      const refused: { input: string; reason: string }[] = [];
      const wanted: string[] = [];
      for (const i of input) {
        const c = normalizeDomain(i);
        if (c.ok) wanted.push(c.domain);
        else refused.push({ input: i, reason: c.reason });
      }
      const view = await this.myDomains();
      const byKind = new Map(DOMAIN_KINDS.map((k) => [k, new Set<string>()]));
      for (const d of view.domains) byKind.get(d.kind)!.add(d.domain);
      const total = view.domains.length;
      let added = 0;
      for (const d of wanted) {
        if (byKind.get(kind)!.has(d)) continue;
        const elsewhere = DOMAIN_KINDS.some((k) => k !== kind && byKind.get(k)!.delete(d));
        if (!elsewhere && total + added >= MAX_MY_DOMAINS) {
          refused.push({ input: d, reason: `At most ${MAX_MY_DOMAINS} blocked domains.` });
          continue;
        }
        byKind.get(kind)!.add(d);
        if (!elsewhere) added++;
      }
      await this.#writeDomains(byKind, view);
      return { view: await this.myDomains(), refused };
    });
  }

  /** Unblocks a domain (whatever its kind). */
  removeMyDomain(domain: string): Promise<MyDomainsChange> {
    return this.#myFiltersSerial(async () => {
      const view = await this.myDomains();
      const byKind = new Map(DOMAIN_KINDS.map((k) => [k, new Set<string>()]));
      for (const d of view.domains) if (d.domain !== domain) byKind.get(d.kind)!.add(d.domain);
      await this.#writeDomains(byKind, view);
      return { view: await this.myDomains(), refused: [] };
    });
  }

  /** Writes the kinds whose domains changed; an emptied kind's list goes. */
  async #writeDomains(byKind: Map<DomainKind, Set<string>>, before: MyDomainsView): Promise<void> {
    let changed = false;
    const removed: string[] = [];
    for (const kind of DOMAIN_KINDS) {
      const next = [...byKind.get(kind)!].sort();
      const prev = before.domains.filter((d) => d.kind === kind).map((d) => d.domain);
      if (next.join('\n') === prev.join('\n')) continue;
      changed = true;
      const { id, title } = MY_DOMAIN_LISTS[kind];
      const { config } = await this.#d.config.load();
      const exists = config.lists.custom.some((c) => c.id === id);
      if (next.length === 0) {
        if (exists) {
          await this.#removeEntry(id);
          removed.push(id);
        }
        continue;
      }
      if (!exists) {
        await this.#d.config.updateLists((l) => {
          if (l.custom.length >= MAX_CUSTOM_LISTS) {
            throw new Error(`At most ${MAX_CUSTOM_LISTS} custom lists: remove one to block domains.`);
          }
          const entry: CustomList = { id, title, url: null, enabled: true, addedAt: this.#now() };
          return { ...l, custom: [...l.custom, entry] };
        });
      }
      const text = `! Title: ${title}\n${next.flatMap((d) => myDomainRules(d, kind)).join('\n')}\n`;
      const r = await this.#d.manager.importText({ id, url: null, bundled: false }, text);
      if (r.outcome === 'failed' || r.outcome === 'held') {
        if (!exists) await this.#removeEntry(id);
        throw new Error(`Blocked domains could not be saved: ${r.problems.map((p) => p.message).join(' ')}`);
      }
    }
    if (changed) await this.#d.sync();
    // As removeCustom: the text goes once the engine no longer uses the list.
    for (const id of removed) await this.#d.manager.remove(id);
  }

  #myFiltersQueue: Promise<unknown> = Promise.resolve();
  #myFiltersSerial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#myFiltersQueue.then(fn);
    this.#myFiltersQueue = run.catch(() => undefined);
    return run;
  }

  async removeCustom(id: string): Promise<ListsOverview> {
    if (isCatalogList(id)) throw new Error('Bundled lists can be turned off, not removed.');
    await this.#removeEntry(id);
    await this.#d.sync();
    await this.#d.manager.remove(id);
    return this.overview();
  }

  async #addEntry(title: string, url: string | null): Promise<CustomList> {
    let entry: CustomList | null = null;
    await this.#d.config.updateLists((l) => {
      if (l.custom.length >= MAX_CUSTOM_LISTS) throw new Error(`At most ${MAX_CUSTOM_LISTS} custom lists.`);
      let n = this.#now();
      const taken = new Set(l.custom.map((c) => c.id));
      let id = `custom-${n.toString(36)}`;
      while (taken.has(id)) id = `custom-${(++n).toString(36)}`;
      entry = { id, title: title.trim() || 'Custom list', url, enabled: true, addedAt: this.#now() };
      return { ...l, custom: [...l.custom, entry] };
    });
    return entry!;
  }

  #removeEntry(id: string): Promise<Config> {
    return this.#d.config.updateLists((l) => ({ ...l, custom: l.custom.filter((c) => c.id !== id) }));
  }

  #require(id: string, config: Config): ListSource {
    const s = this.source(id, config);
    if (!s || (!isCatalogList(id) && !config.lists.custom.some((c) => c.id === id))) {
      throw new Error(`Unknown list "${id}".`);
    }
    return s;
  }

  async #summary(results: readonly UpdateResult[]): Promise<ListUpdateSummary> {
    return {
      results: results.map((r) => ({ id: r.id, outcome: r.outcome, problems: r.problems })),
      overview: await this.overview(),
    };
  }

  /** What importing a uBlock Origin or AdGuard backup would do. Changes nothing. */
  async previewBackup(text: string): Promise<BackupImportPlan> {
    const plan = parseBackup(text);
    for (const l of plan.customLists) l.allowed = await this.#hostAllowed(l.url);
    return plan;
  }

  async #hostAllowed(url: string): Promise<boolean> {
    return this.#d.api.permissions.contains({ origins: [`${new URL(url).origin}/*`] });
  }

  /**
   * Imports a backup: the parts the user chose, from the backup itself (the
   * plan is recomputed here, not taken from the page). The configuration is
   * saved first and can be restored.
   */
  async applyBackup(
    text: string,
    choose: { lists: boolean; customLists: readonly string[]; userRules: boolean; pausedSites: boolean },
  ): Promise<BackupImportResult> {
    const plan = parseBackup(text);
    const out: { applied?: AppliedImport } = {};
    const { backupKey } = await this.#d.config.changeWithBackup((c) => {
      out.applied = applyImportPlan(c, plan, choose, () => this.#now());
      return out.applied.config;
    });
    if (!out.applied) throw new Error('The import was not applied.');
    const { newLists, rulesList } = out.applied;
    const items: BackupImportItem[] = [...plan.items, ...out.applied.items];

    // Downloads and the rules import, list by list; failures are reported, not fatal.
    for (const l of newLists) {
      if (!(await this.#hostAllowed(l.url!))) {
        items.push({
          area: 'custom-lists',
          source: l.title,
          status: 'approximated',
          detail: `Added but not downloaded yet: allow NoAd to access ${new URL(l.url!).host}, then update it.`,
        });
        continue;
      }
      const r = await this.#d.manager.update({ id: l.id, url: l.url, bundled: false }, { force: true });
      if (r.outcome !== 'updated') {
        items.push({
          area: 'custom-lists',
          source: l.title,
          status: 'approximated',
          detail: `Added, but the download failed: ${r.problems[0]?.message ?? r.outcome}. It will be retried.`,
        });
      }
    }
    if (rulesList && plan.userRules) {
      let problem: string | null = null;
      try {
        const r = await this.#d.manager.importText(
          { id: rulesList.id, url: null, bundled: false },
          plan.userRules.text,
        );
        if (r.outcome === 'failed') problem = r.problems[0]?.message ?? 'failed';
      } catch (err) {
        problem = err instanceof Error ? err.message : String(err);
      }
      if (problem !== null) {
        await this.#removeEntry(rulesList.id);
        items.push({
          area: 'rules',
          source: rulesList.title,
          status: 'unsupported',
          detail: `Not imported: ${problem}`,
        });
      }
    }
    await this.#d.sync();
    return { backupKey, items, overview: await this.overview() };
  }

  /** A full NoAd backup: settings plus the text of lists that cannot be downloaded again. */
  async exportBackup(): Promise<NoadBackup> {
    const { config } = await this.#d.config.load();
    const localLists: NoadBackup['localLists'] = [];
    for (const c of config.lists.custom) {
      if (c.url !== null) continue;
      const text = await this.#d.manager
        .activeText({ id: c.id, url: null, bundled: false })
        .catch(() => null);
      if (text !== null) localLists.push({ id: c.id, text });
    }
    let app = '';
    try {
      app = this.#d.api.runtime.getManifest().version;
    } catch {
      // No manifest in tests.
    }
    return {
      format: NOAD_BACKUP_FORMAT,
      version: NOAD_BACKUP_VERSION,
      exportedAt: this.#now(),
      app,
      config: structuredClone(config),
      localLists,
    };
  }

  /**
   * Restores a NoAd backup file. Settings replace the current ones (saved
   * first as a restore point); onboarding state stays. Local lists get their
   * text back; downloadable lists are fetched where NoAd may. List problems
   * are reported, not fatal.
   */
  async importBackup(text: string): Promise<NoadBackupImportResult> {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error('This file is not a NoAd backup (not JSON).');
    }
    const file = parseNoadBackup(raw);
    if (!file) throw new Error('This file is not a NoAd backup, or it is damaged.');
    const { config: before } = await this.#d.config.load();
    const myFiltersBefore = await this.myFiltersText();
    const { config, backupKey } = await this.#d.config.importConfig(file.config, (current, imported) => ({
      ...imported,
      onboarding: current.onboarding,
      tours: current.tours,
    }));
    const problems: string[] = [];
    const kept = new Set(config.lists.custom.map((c) => c.id));
    for (const c of before.lists.custom) {
      if (!kept.has(c.id)) await this.#d.manager.remove(c.id).catch(() => undefined);
    }
    for (const c of config.lists.custom) {
      if (c.url === null) {
        const local = file.localLists.find((l) => l.id === c.id);
        if (!local) {
          problems.push(`${c.title}: the file has no text for this list.`);
          continue;
        }
        try {
          const r = await this.#d.manager.importText({ id: c.id, url: null, bundled: false }, local.text);
          if (r.outcome === 'failed')
            problems.push(`${c.title}: ${r.problems[0]?.message ?? 'not imported'}.`);
        } catch (err) {
          problems.push(`${c.title}: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else if (!before.lists.custom.some((b) => b.id === c.id && b.url === c.url)) {
        if (!(await this.#hostAllowed(c.url))) {
          problems.push(`${c.title}: allow NoAd to access ${new URL(c.url).host}, then update it.`);
          continue;
        }
        const r = await this.#d.manager.update({ id: c.id, url: c.url, bundled: false }, { force: true });
        if (r.outcome !== 'updated' && r.outcome !== 'unchanged' && r.outcome !== 'not-modified')
          problems.push(
            `${c.title}: download failed (${r.problems[0]?.message ?? r.outcome}). It will be retried.`,
          );
      }
    }
    // The My filters text the import replaced stays as a version (Rules → Version history).
    await this.#keepVersion(myFiltersBefore, await this.myFiltersText(), 'backup import').catch(
      () => undefined,
    );
    await this.#d.sync();
    return { backupKey, problems };
  }

  /**
   * List intelligence over every list that has a version (catalogue lists and
   * downloaded custom lists), whether or not the current mode uses it.
   * Parsing every list takes a second or two, so results are cached per set
   * of list versions (and per day, for staleness).
   */
  /** NoAd's own lists: the entries of the version in use (read-only; they are edited on GitHub). */
  async noadLists(): Promise<NoAdListsView> {
    const lists: NoAdListsView['lists'] = [];
    for (const kind of NOAD_LIST_KINDS) {
      const info = NOAD_LISTS[kind];
      let text: string | null = null;
      try {
        text = await this.#d.manager.activeText({ id: info.id, url: null, bundled: true });
      } catch {
        // no text in this build: the table says so
      }
      const parsed = text === null ? null : parseNoAdList(text);
      lists.push({
        id: info.id,
        title: info.title,
        blocks: info.blocks,
        version: parsed?.header.version ?? null,
        entries: (parsed?.entries ?? [])
          .filter((e) => e.domain !== '')
          .map((e) => ({
            domain: e.domain,
            // An entry's why line starts with its domain ("clickadu.tech · …"): the table has a column for it.
            why: e.why.startsWith(`${e.domain} · `) ? e.why.slice(e.domain.length + 3) : e.why,
            seen: e.seen,
          })),
      });
    }
    return { source: NOAD_FILTERS_PAGE, lists };
  }

  intelligence(): Promise<ListIntelligence> {
    this.#intelRunning ??= this.#intelligence().finally(() => (this.#intelRunning = null));
    return this.#intelRunning;
  }

  async #intelligence(): Promise<ListIntelligence> {
    const overview = await this.overview();
    const { config } = await this.#d.config.load();
    const rows = overview.lists.filter((r) => r.active !== null);
    const now = this.#now();
    const key = `${Math.floor(now / DAY)}|${rows.map((r) => `${r.id}:${r.active!.sha256}`).join(',')}`;
    if (this.#intel?.key === key) return this.#intel.value;
    const profiles: ListProfile[] = [];
    const context: ListContext[] = [];
    const live = new Set<string>();
    const notAnalysed: { id: string; reason: string }[] = [];
    for (const r of rows) {
      const pkey = `${r.id}:${r.active!.sha256}`;
      live.add(pkey);
      let p = this.#profiles.get(pkey);
      if (!p) {
        const source = this.source(r.id, config);
        if (!source) continue;
        let text: string;
        try {
          text = await this.#d.manager.activeText(source);
        } catch {
          // Chromium Standard ships compiled rulesets, not list text: a list still on its
          // bundled version has no text here until its first update.
          notAnalysed.push({ id: r.id, reason: 'Not downloaded yet: update it to include it.' });
          continue;
        }
        p = profileList(r.id, text);
        this.#profiles.set(pkey, p);
        // Let other messages through between lists.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      profiles.push(p);
      const st = await this.#d.manager.state(r.id);
      context.push({
        id: r.id,
        title: r.title,
        url: r.url,
        source: r.active!.source,
        fetchedAt: r.active!.fetchedAt,
        expiresMs: st.expiresMs,
        curated: r.kind === 'catalog',
      });
    }
    for (const k of this.#profiles.keys()) if (!live.has(k)) this.#profiles.delete(k);
    const value = { ...analyzeLists(profiles, context, now), notAnalysed };
    this.#intel = { key, value };
    return value;
  }

  async overview(): Promise<ListsOverview> {
    const { config } = await this.#d.config.load();
    const selection = await this.selection(config);
    const inUse = new Set([...catalogIdsFor(highestMode(config.protection), selection), ...selection.custom]);
    const enforcing = config.protection.enabled;
    const rows: ListRow[] = [];
    const base = async (
      id: string,
      bundled: boolean,
    ): Promise<
      Omit<
        ListRow,
        | 'id'
        | 'title'
        | 'kind'
        | 'category'
        | 'url'
        | 'homepage'
        | 'license'
        | 'enabled'
        | 'inUse'
        | 'optional'
      >
    > => {
      const st = await this.#d.manager.state(id);
      const v = st.active === null ? undefined : st.versions.find((x) => x.seq === st.active);
      let active: ListRow['active'] = null;
      if (v) active = { sha256: v.sha256, rules: v.rules, fetchedAt: v.fetchedAt, source: v.source };
      else if (bundled) {
        const b = await this.#d.bundledInfo(id);
        if (b)
          active = {
            sha256: b.sha256,
            rules: null,
            fetchedAt: Date.parse(b.fetchedAt) || null,
            source: 'bundled',
          };
      }
      const idx = v ? st.versions.indexOf(v) : -1;
      return {
        active,
        retained: st.versions.length,
        canRollback: v !== undefined && (idx < st.versions.length - 1 || bundled),
        held: st.held
          ? { rules: st.held.rules, fetchedAt: st.held.fetchedAt, problems: st.held.failures }
          : null,
        lastCheckAt: st.lastCheckAt,
        lastSuccessAt: st.lastSuccessAt,
        nextCheckAt: st.lastCheckAt === null ? null : st.nextCheckAt,
        lastError: st.lastError,
      };
    };
    for (const e of CATALOG) {
      rows.push({
        id: e.id,
        title: e.title,
        kind: 'catalog',
        category: e.category,
        url: e.url,
        homepage: e.homepage,
        license: e.license,
        optional: e.optional ?? null,
        enabled: !config.lists.disabled.includes(e.id),
        inUse: enforcing && inUse.has(e.id),
        ...(await base(e.id, true)),
      });
    }
    for (const c of config.lists.custom) {
      rows.push({
        id: c.id,
        title: c.title,
        kind: 'custom',
        category: null,
        url: c.url,
        homepage: null,
        license: null,
        optional: null,
        enabled: c.enabled,
        inUse: enforcing && inUse.has(c.id),
        ...(await base(c.id, false)),
      });
    }
    return { autoUpdate: config.lists.autoUpdate, lists: rows };
  }
}
