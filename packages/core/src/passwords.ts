/**
 * Password-field warning (S6). When you focus a password field, NoAd checks
 * the site: a look-alike of a known brand or of a site where you used a
 * password before, a page without encryption, or a site new to you. The list
 * of sites where you used a password stays in this browser's extension
 * storage (site names only, never passwords or addresses), and can be cleared
 * in Dashboard → Privacy.
 *
 * The warning shows on the main page, also for a field in a frame. Its buttons
 * call `password.notice` with a random token; the background accepts it only
 * from the frame that shows the notice, on the same page host. A compromised
 * page can at most put its own site on the list, go back or close its own tab.
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { analyzeHostname, editDistance, hostnameToUnicode, skeleton } from '@noad/security-engine';
import { closeTab } from './tabs.ts';
import { toolLook, type Config, type PasswordCheck, type PasswordNoticeMessage } from '@noad/shared-types';
import { isSitePaused } from '@noad/browser-adapters';
import { newToken } from './picker.ts';

const KEY = 'noad.passwordSites';
export const MAX_PASSWORD_SITES = 2000;
/** `storage.session`: a risk stays on screen after the service worker stopped. */
const NOTICES_KEY = 'noad.passwordNotices';
const MAX_NOTICES = 50;
const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

/** A warning on screen: who shows it and the site it is about. */
interface Notice {
  tabId: number;
  frameId: number;
  /** The host of the page that shows it. */
  host: string;
  site: string;
}

export interface PasswordDeps {
  api: ExtensionApi;
  config: () => Promise<Config>;
}

/** The label of a registrable domain, without its suffix (`paypal` for `paypal.co.uk`). */
const labelOf = (domain: string) => domain.split('.')[0] ?? domain;

export class PasswordSites {
  readonly #d: PasswordDeps;
  #sites: string[] | null = null;
  #notices: Record<string, Notice> | null = null;
  /** Called for each warning shown (the popup's messages). */
  onWarn: ((tabId: number, check: PasswordCheck) => void) | null = null;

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

  /**
   * `password.check`: the warning for the frame that asks. The main page shows
   * it; when it cannot (no content script there), the frame gets it back.
   */
  async warn(ctx: RpcCallContext): Promise<PasswordNoticeMessage | null> {
    const c = await this.check(ctx.url);
    const u = safeUrl(ctx.url);
    if (!c || !u || ctx.tabId === undefined || ctx.frameId === undefined) return null;
    this.onWarn?.(ctx.tabId, c);
    const { ui } = await this.#d.config();
    const token = newToken();
    const message: PasswordNoticeMessage = {
      noad: 'password-notice',
      token,
      kind: c.kind,
      site: c.site,
      imitates: c.imitates,
      style: ui.notice,
      look: toolLook(ui),
    };
    const { tabId, frameId } = ctx;
    const site = analyzeHostname(u.hostname).registrable;
    const top = safeUrl(ctx.tabUrl)?.hostname;
    if (frameId !== 0 && top !== undefined && this.#d.api.tabs.sendMessage) {
      await this.#remember(token, { tabId, frameId: 0, host: top, site });
      const sent = await this.#d.api.tabs.sendMessage(tabId, message, { frameId: 0 }).then(
        () => true,
        () => false,
      );
      if (sent) return null;
    }
    await this.#remember(token, { tabId, frameId, host: u.hostname, site });
    return message;
  }

  async #open(): Promise<Record<string, Notice>> {
    if (this.#notices) return this.#notices;
    const got = await this.#d.api.storage.session?.get(NOTICES_KEY).catch(() => undefined);
    this.#notices ??= { ...(got?.[NOTICES_KEY] as Record<string, Notice> | undefined) };
    return this.#notices;
  }

  async #remember(token: string, notice: Notice): Promise<void> {
    const all = await this.#open();
    all[token] = notice;
    for (const old of Object.keys(all).slice(0, -MAX_NOTICES)) delete all[old];
    await this.#d.api.storage.session?.set({ [NOTICES_KEY]: all }).catch(() => undefined);
  }

  /** `password.notice`: a button of the warning. */
  async notice(
    ctx: RpcCallContext,
    token: string,
    action: 'known' | 'leave' | 'close',
  ): Promise<{ done: boolean }> {
    const all = await this.#open();
    const n = Object.hasOwn(all, token) ? all[token] : undefined;
    const page = safeUrl(ctx.frameId === 0 ? (ctx.tabUrl ?? ctx.url) : ctx.url);
    if (!n || ctx.tabId !== n.tabId || ctx.frameId !== n.frameId || page?.hostname !== n.host)
      throw new Error('This notice has expired.');
    if (action === 'known') {
      await this.#add(n.site);
      return { done: true };
    }
    const { tabs } = this.#d.api;
    if (action === 'leave' && tabs.goBack) {
      const back = await tabs.goBack(n.tabId).then(
        () => true,
        () => false,
      );
      if (back) return { done: true };
    }
    return { done: await closeTab(this.#d.api, n.tabId) };
  }

  /** The user typed a password on `url`: remember the site (not after a look-alike warning). */
  async used(url: string | undefined): Promise<void> {
    const u = safeUrl(url);
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || LOCAL.test(u.hostname)) return;
    const check = await this.check(url);
    if (check?.kind === 'lookalike') return;
    await this.#add(analyzeHostname(u.hostname).registrable);
  }

  /** The user knows this site (Popup → Messages); `site` as the warning shows it. */
  async know(site: string): Promise<void> {
    const u = safeUrl(`https://${site}`);
    if (u) await this.#add(analyzeHostname(u.hostname).registrable);
  }

  async #add(site: string): Promise<void> {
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
