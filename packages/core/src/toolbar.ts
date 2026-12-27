import { isSitePaused, type ExtensionApi } from '@noad/browser-adapters';
import { ACCENT_COLOURS, PAUSED_ACCENT, type Config } from '@noad/shared-types';

const SIZES = ['16', '32', '48', '128'] as const;
type Accent = Config['ui']['accent'];
const iconSet = (accent: Accent, prefix: string): Record<string, string> =>
  Object.fromEntries(SIZES.map((s) => [s, `icons/${accent}/${prefix}${s}.png`]));
/**
 * The toolbar icon in the accent colour (scripts/render-icons.mjs renders one
 * set per accent): a black tile, or a white one in NoAd's light theme.
 */
export const iconFor = (accent: Accent, light = false): Record<string, string> =>
  iconSet(accent, light ? 'light-' : '');
/**
 * The icon on a tab where NoAd is paused: the same logo with a pause dot in
 * the paused colour (the accent's opposite) at the bottom right.
 */
export const pausedIconFor = (accent: Accent, light = false): Record<string, string> =>
  iconSet(accent, light ? 'light-paused-' : 'paused-');
/** Whether the system is in dark mode, as a NoAd page last saw it (a service worker cannot). */
const SYSTEM_DARK_KEY = 'noad.systemDark';
const ICON_OFF = Object.fromEntries(SIZES.map((s) => [s, `icons/off-${s}.png`]));

/** The "!" of a blocked page in a private tab: white on NoAd's red. */
const ALERT_BADGE = { text: '!', color: '#d10f35', textColor: '#ffffff' };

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
  /** Tabs with a blocked page the user has not dealt with. */
  readonly #alerts = new Set<number>();
  /** The system's dark mode, for the theme System; dark until a page reports it. */
  #systemDark = true;
  /** The icon set now shown: its 16 px path. */
  #icon: string | null = null;
  /** The tab icon set on each tab that has its own icon (a paused tab): its 16 px path. */
  readonly #tabIcons = new Map<number, string>();

  constructor(api: ExtensionApi) {
    this.#api = api;
    void api.storage.local
      .get(SYSTEM_DARK_KEY)
      .then((r) => {
        if (r[SYSTEM_DARK_KEY] === false) this.#useSystemDark(false);
      })
      .catch(() => undefined);
  }

  /** A NoAd page reports the system's dark mode (sent only with the theme System). */
  async setSystemDark(dark: boolean): Promise<void> {
    this.#useSystemDark(dark);
    await this.#api.storage.local.set({ [SYSTEM_DARK_KEY]: dark });
  }

  #useSystemDark(dark: boolean): void {
    if (this.#systemDark === dark) return;
    this.#systemDark = dark;
    if (this.#config !== null) this.setConfig(this.#config);
  }

  /** The icon follows NoAd's theme, not the browser's. */
  #light(ui: Config['ui']): boolean {
    return ui.theme === 'light' || (ui.theme === 'system' && !this.#systemDark);
  }

  /** New settings: repaint the icon and every known tab. */
  setConfig(config: Pick<Config, 'ui' | 'protection'>): void {
    this.#config = config;
    const action = this.#api.action;
    if (!action) return;
    const on = config.protection.enabled;
    const path = on ? iconFor(config.ui.accent, this.#light(config.ui)) : ICON_OFF;
    if (this.#icon !== path['16']) {
      this.#icon = path['16']!;
      void action.setIcon?.({ path }).catch(() => undefined);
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

  /** A red "!" on a tab: NoAd's popup has a message about it. */
  setAlert(tabId: number, on: boolean): void {
    if (this.#alerts.has(tabId) === on) return;
    if (on) this.#alerts.add(tabId);
    else this.#alerts.delete(tabId);
    this.#paint(tabId);
  }

  forget(tabId: number): void {
    this.#alerts.delete(tabId);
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
    if (this.#alerts.has(tabId)) return ALERT_BADGE;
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
    const c = this.#config;
    if (c === null || !action.setIcon) return;
    const light = this.#light(c.ui);
    const want = this.pausedOn(tabId) ? pausedIconFor(c.ui.accent, light) : null;
    if ((want?.['16'] ?? null) === (this.#tabIcons.get(tabId) ?? null)) return;
    if (want === null) {
      this.#tabIcons.delete(tabId);
      const path = c.protection.enabled ? iconFor(c.ui.accent, light) : ICON_OFF;
      void action.setIcon({ tabId, path }).catch(() => undefined);
    } else {
      this.#tabIcons.set(tabId, want['16']!);
      void action.setIcon({ tabId, path: want }).catch(() => undefined);
    }
  }
}
