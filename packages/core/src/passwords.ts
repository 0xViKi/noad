/**
 * Password-field warning (S6). When you focus a password field, NoAd checks
 * the site: a look-alike of a known brand or of a site where you used a
 * password before, a page without encryption, or a site new to you. The list
 * of sites where you used a password stays in this browser's extension
 * storage (site names only, never passwords or addresses), and can be cleared
 * in Dashboard → Privacy.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import { analyzeHostname, editDistance, hostnameToUnicode, skeleton } from '@noad/security-engine';
import type { Config, PasswordCheck } from '@noad/shared-types';
import { isSitePaused } from '@noad/browser-adapters';

const KEY = 'noad.passwordSites';
export const MAX_PASSWORD_SITES = 2000;
const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

export interface PasswordDeps {
  api: ExtensionApi;
  config: () => Promise<Config>;
}

/** The label of a registrable domain, without its suffix (`paypal` for `paypal.co.uk`). */
const labelOf = (domain: string) => domain.split('.')[0] ?? domain;

export class PasswordSites {
  readonly #d: PasswordDeps;
  #sites: string[] | null = null;

  constructor(deps: PasswordDeps) {
    this.#d = deps;
  }

  async #load(): Promise<string[]> {
    if (this.#sites) return this.#sites;
    const got: Record<string, unknown> = await this.#d.api.storage.local.get(KEY).catch(() => ({}));
    const v = got[KEY];
    this.#sites = Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
    return this.#sites;
  }

  async count(): Promise<number> {
    return (await this.#load()).length;
  }

  async clear(): Promise<void> {
    this.#sites = [];
    await this.#d.api.storage.local.remove(KEY);
  }

  /** What to tell the user before they type a password on `url`; null for nothing. */
  async check(url: string | undefined): Promise<PasswordCheck | null> {
    const u = safeUrl(url);
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
    const config = await this.#d.config();
    if (!config.privacy.passwordWarning || !config.protection.enabled) return null;
    if (isSitePaused(config.protection.pausedSites, u.hostname)) return null;
    if (LOCAL.test(u.hostname)) return null;
    const analysis = analyzeHostname(u.hostname);
    const site = analysis.registrable;
    const sites = await this.#load();
    const known = sites.includes(site);
    const insecure = u.protocol === 'http:';
    const imitates = known ? null : (analysis.imitates ?? this.#imitatesKnown(site, sites));
    const kind = imitates !== null ? 'lookalike' : insecure ? 'insecure' : known ? null : 'new';
    if (kind === null) return null;
    return { kind, site: hostnameToUnicode(site), imitates, insecure };
  }

  /** A site where the user used a password that `site` looks like (one or two letters off, or the same look). */
  #imitatesKnown(site: string, sites: readonly string[]): string | null {
    const label = labelOf(site);
    if (label.length < 4) return null;
    const sk = skeleton(hostnameToUnicode(label));
    for (const k of sites) {
      const kl = labelOf(k);
      if (kl === label || kl.length < 4) continue;
      const max = kl.length >= 8 ? 2 : 1;
      if (skeleton(kl) === sk || editDistance(label, kl, max) <= max) return k;
    }
    return null;
  }

  /** The user typed a password on `url`: remember the site (not after a look-alike warning). */
  async used(url: string | undefined): Promise<void> {
    const u = safeUrl(url);
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || LOCAL.test(u.hostname)) return;
    const check = await this.check(url);
    if (check?.kind === 'lookalike') return;
    const site = analyzeHostname(u.hostname).registrable;
    const sites = await this.#load();
    if (sites.includes(site)) return;
    this.#sites = [...sites, site].slice(-MAX_PASSWORD_SITES);
    await this.#d.api.storage.local.set({ [KEY]: this.#sites });
  }
}

function safeUrl(s: string | undefined): URL | null {
  if (s === undefined) return null;
  try {
    return new URL(s);
  } catch {
    return null;
  }
}
