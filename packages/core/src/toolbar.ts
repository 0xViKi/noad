import { isSitePaused, type ExtensionApi } from '@noad/browser-adapters';
import { ACCENT_COLOURS, PAUSED_ACCENT, type Config } from '@noad/shared-types';

const SIZES = ['16', '32', '48', '128'] as const;
/** The toolbar icon in the accent colour (scripts/render-icons.mjs renders one set per accent). */
export const iconFor = (accent: Config['ui']['accent']): Record<string, string> =>
  Object.fromEntries(SIZES.map((s) => [s, `icons/${accent}/${s}.png`]));
/**
 * The icon on a tab where NoAd is paused: the same logo with a pause dot in
 * the paused colour (the accent's opposite) at the bottom right.
 */
export const pausedIconFor = (accent: Config['ui']['accent']): Record<string, string> =>
  Object.fromEntries(SIZES.map((s) => [s, `icons/${accent}/paused-${s}.png`]));
const ICON_OFF = Object.fromEntries(SIZES.map((s) => [s, `icons/off-${s}.png`]));

/** The badge text for a number of blocked requests. */
export function badgeCount(n: number): string {
  return n === 0 ? '' : n > 999 ? '999+' : String(n);
}

/**
 * The toolbar button: the icon's mark and the badge (the page's blocked
 * count) are in the accent colour; where NoAd is paused, the icon has a pause
 * dot in the accent's opposite colour and there is no badge; while NoAd is
 * off on all sites, a grey icon and no badge.
 */
export class Toolbar {
  readonly #api: ExtensionApi;
  #config: Pick<Config, 'ui' | 'protection'> | null = null;
  readonly #hosts = new Map<number, string>();
  readonly #counts = new Map<number, number>();
  /** The icon set now shown: an accent name, or 'off'. */
  #icon: string | null = null;
  /** The tab icon set on each tab that has its own icon (a paused tab): its accent. */
  readonly #tabIcons = new Map<number, string>();

  constructor(api: ExtensionApi) {
    this.#api = api;
  }

  /** New settings: repaint the icon and every known tab. */
  setConfig(config: Pick<Config, 'ui' | 'protection'>): void {
    this.#config = config;
    const action = this.#api.action;
    if (!action) return;
    const on = config.protection.enabled;
    const icon = on ? config.ui.accent : 'off';
    if (this.#icon !== icon) {
      this.#icon = icon;
      void action.setIcon?.({ path: on ? iconFor(config.ui.accent) : ICON_OFF }).catch(() => undefined);
    }
    const accent = ACCENT_COLOURS[config.ui.accent];
    void action.setBadgeBackgroundColor({ color: accent.fill }).catch(() => undefined);
    void action.setBadgeTextColor?.({ color: accent.onFill }).catch(() => undefined);
    for (const tabId of new Set([...this.#hosts.keys(), ...this.#counts.keys()])) this.#paint(tabId);
  }

  /**
   * A tab's top page changed. A prerendered page has tab id -1 until it is
   * shown; the browser rejects badge calls for it, so it is skipped.
   */
  onCommitted(tabId: number, url: string): void {
    if (tabId < 0) return;
    let host: string | null = null;
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') host = u.hostname;
    } catch {
      // not a page address
    }
    if (host === null) this.#hosts.delete(tabId);
    else this.#hosts.set(tabId, host);
    // Firefox clears a tab's own icon on a new page and Chromium keeps it: after
    // a paused page, set the right icon again either way.
    if (this.#tabIcons.has(tabId)) this.#tabIcons.set(tabId, '?');
    this.#paint(tabId);
  }

  /** The number of requests blocked on a tab's page. */
  setCount(tabId: number, n: number): void {
    if (tabId < 0) return;
    this.#counts.set(tabId, n);
    this.#paint(tabId);
  }

  forget(tabId: number): void {
    this.#hosts.delete(tabId);
    this.#counts.delete(tabId);
    this.#tabIcons.delete(tabId);
  }

  /** Whether NoAd is paused on a tab's site (and on for all sites). */
  pausedOn(tabId: number): boolean {
    const c = this.#config;
    if (c === null || !c.protection.enabled) return false;
    const host = this.#hosts.get(tabId);
    return host !== undefined && isSitePaused(c.protection.pausedSites, host);
  }

  /** What the badge of a tab shows: its text and fill colour. */
  badgeFor(tabId: number): { text: string; color: string; textColor: string } | null {
    const c = this.#config;
    if (c === null) return null;
    const accent = c.ui.accent;
    if (!c.protection.enabled) return { text: '', color: ACCENT_COLOURS[accent].fill, textColor: '' };
    // Paused: the pause dot on the icon says it; no badge and no count.
    if (this.pausedOn(tabId)) {
      const p = ACCENT_COLOURS[PAUSED_ACCENT[accent]];
      return { text: '', color: p.fill, textColor: p.onFill };
    }
    const a = ACCENT_COLOURS[accent];
    return { text: badgeCount(this.#counts.get(tabId) ?? 0), color: a.fill, textColor: a.onFill };
  }

  #paint(tabId: number): void {
    const action = this.#api.action;
    const b = this.badgeFor(tabId);
    // The browser throws at once (no rejected promise) for a tab id below 0.
    if (!action || b === null || tabId < 0) return;
    void action.setBadgeText({ tabId, text: b.text }).catch(() => undefined);
    void action.setBadgeBackgroundColor({ tabId, color: b.color }).catch(() => undefined);
    if (b.textColor !== '')
      void action.setBadgeTextColor?.({ tabId, color: b.textColor }).catch(() => undefined);
    // The tab's own icon: the paused icon where paused; back to the shared icon after.
    const accent = this.#config?.ui.accent;
    if (accent === undefined || !action.setIcon) return;
    const want = this.pausedOn(tabId) ? accent : null;
    const has = this.#tabIcons.get(tabId) ?? null;
    if (want === has) return;
    if (want === null) {
      this.#tabIcons.delete(tabId);
      const path = this.#config?.protection.enabled ? iconFor(accent) : ICON_OFF;
      void action.setIcon({ tabId, path }).catch(() => undefined);
    } else {
      this.#tabIcons.set(tabId, want);
      void action.setIcon({ tabId, path: pausedIconFor(want) }).catch(() => undefined);
    }
  }
}
