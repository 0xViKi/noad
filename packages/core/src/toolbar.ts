import { isSitePaused, type ExtensionApi } from '@noad/browser-adapters';
import { ACCENT_COLOURS, PAUSED_ACCENT, type Config } from '@noad/shared-types';

const SIZES = ['16', '32', '48', '128'] as const;
const ICON_ON = Object.fromEntries(SIZES.map((s) => [s, `icons/${s}.png`]));
const ICON_OFF = Object.fromEntries(SIZES.map((s) => [s, `icons/off-${s}.png`]));
/** The badge text on a tab where NoAd is paused (a pause sign). */
export const PAUSED_BADGE = 'II';

/** The badge text for a number of blocked requests. */
export function badgeCount(n: number): string {
  return n === 0 ? '' : n > 999 ? '999+' : String(n);
}

/**
 * The toolbar button: the badge shows the page's blocked count in the accent
 * colour; a pause sign in the accent's opposite colour where NoAd is paused;
 * and nothing, with a grey icon, while NoAd is off on all sites.
 */
export class Toolbar {
  readonly #api: ExtensionApi;
  #config: Pick<Config, 'ui' | 'protection'> | null = null;
  readonly #hosts = new Map<number, string>();
  readonly #counts = new Map<number, number>();
  #iconOff: boolean | null = null;

  constructor(api: ExtensionApi) {
    this.#api = api;
  }

  /** New settings: repaint the icon and every known tab. */
  setConfig(config: Pick<Config, 'ui' | 'protection'>): void {
    this.#config = config;
    const action = this.#api.action;
    if (!action) return;
    const on = config.protection.enabled;
    if (this.#iconOff !== !on) {
      this.#iconOff = !on;
      void action.setIcon?.({ path: on ? ICON_ON : ICON_OFF }).catch(() => undefined);
    }
    const accent = ACCENT_COLOURS[config.ui.accent];
    void action.setBadgeBackgroundColor({ color: accent.fill }).catch(() => undefined);
    void action.setBadgeTextColor?.({ color: accent.onFill }).catch(() => undefined);
    for (const tabId of new Set([...this.#hosts.keys(), ...this.#counts.keys()])) this.#paint(tabId);
  }

  /** A tab's top page changed. */
  onCommitted(tabId: number, url: string): void {
    let host: string | null = null;
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') host = u.hostname;
    } catch {
      // not a page address
    }
    if (host === null) this.#hosts.delete(tabId);
    else this.#hosts.set(tabId, host);
    this.#paint(tabId);
  }

  /** The number of requests blocked on a tab's page. */
  setCount(tabId: number, n: number): void {
    this.#counts.set(tabId, n);
    this.#paint(tabId);
  }

  forget(tabId: number): void {
    this.#hosts.delete(tabId);
    this.#counts.delete(tabId);
  }

  /** What the badge of a tab shows: its text and fill colour. */
  badgeFor(tabId: number): { text: string; color: string; textColor: string } | null {
    const c = this.#config;
    if (c === null) return null;
    const accent = c.ui.accent;
    if (!c.protection.enabled) return { text: '', color: ACCENT_COLOURS[accent].fill, textColor: '' };
    const host = this.#hosts.get(tabId);
    if (host !== undefined && isSitePaused(c.protection.pausedSites, host)) {
      const p = ACCENT_COLOURS[PAUSED_ACCENT[accent]];
      return { text: PAUSED_BADGE, color: p.fill, textColor: p.onFill };
    }
    const a = ACCENT_COLOURS[accent];
    return { text: badgeCount(this.#counts.get(tabId) ?? 0), color: a.fill, textColor: a.onFill };
  }

  #paint(tabId: number): void {
    const action = this.#api.action;
    const b = this.badgeFor(tabId);
    if (!action || b === null) return;
    void action.setBadgeText({ tabId, text: b.text }).catch(() => undefined);
    void action.setBadgeBackgroundColor({ tabId, color: b.color }).catch(() => undefined);
    if (b.textColor !== '')
      void action.setBadgeTextColor?.({ tabId, color: b.textColor }).catch(() => undefined);
  }
}
