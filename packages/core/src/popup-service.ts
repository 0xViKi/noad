/**
 * Pop-up blocking, background side: the guard (popups.ts), the in-page
 * notice, the popup's list of blocked pop-ups and the per-site policy.
 *
 * The notice: when NoAd closes a pop-up and the notice is on (Settings →
 * Notifications), the background sends the opener tab's top frame a message
 * with the reason and a random token. The notice's buttons call
 * `popups.notice` with that token; the background accepts it only from the
 * top frame of that tab, on the same site. A compromised page can at most
 * open its own blocked pop-up, allow pop-ups on its own site or turn the
 * notice off.
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import { catalogEntry } from '@noad/catalog';
import type { ConfigRepository } from '@noad/storage';
import {
  popupPolicyFor,
  toolLook,
  type BlockedPopupView,
  type PopupNoticeMessage,
  type PopupPolicy,
  type PopupSite,
  type PopupsView,
} from '@noad/shared-types';
import { newToken } from './picker.ts';
import { openNear } from './tabs.ts';
import { type ClickInfo, PopupGuard, type RecentPopup } from './popups.ts';

/** Pop-ups closed within this time of the last one share one notice (its count goes up). */
export const NOTICE_GROUP_MS = 8000;
const MAX_TOKENS = 100;
/** Frames asked for the last click, and how long each one has to answer. */
const CLICK_FRAMES_MAX = 40;
const CLICK_ANSWER_MS = 300;
/** A click this new in the opening frame is the one that opened the pop-up. */
const CLICK_FRESH_MS = 1000;

export interface PopupServiceDeps {
  api: ExtensionApi;
  config: ConfigRepository;
  popupRule: ConstructorParameters<typeof PopupGuard>[0]['popupRule'];
  isRedirect?: ConstructorParameters<typeof PopupGuard>[0]['isRedirect'];
  tabUrl(tabId: number): Promise<string | null>;
  /** NoAd on at the opener's site, and the guard with it (Medium mode and up). */
  state(opener: string): Promise<{ on: boolean; guard: boolean }>;
  onBlocked?(block: RecentPopup): void;
  now?: () => number;
}

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

const listTitle = (id: string) => catalogEntry(id)?.title ?? (id === 'custom-myfilters' ? 'My filters' : id);

/** A blocked pop-up as the popup and the notice show it. */
export function popupView(p: RecentPopup): BlockedPopupView {
  const to = hostOf(p.url) ?? 'another site';
  const base = { id: p.id, url: p.url, at: p.at, kind: p.reason.kind, rule: null, list: null };
  switch (p.reason.kind) {
    case 'filter': {
      const list = listTitle(p.reason.rule.origin.listId);
      const raw = p.reason.rule.raw;
      const shown = raw.length > 120 ? `${raw.slice(0, 117)}…` : raw;
      return { ...base, why: `Filter ${shown} in ${list}.`, rule: raw, list };
    }
    case 'site':
      return { ...base, why: 'Block all pop-ups is on for this site.' };
    case 'guard': {
      const link = hostOf(p.reason.link ?? undefined);
      if (p.reason.under)
        return {
          ...base,
          why: `Pop-up guard: the page opened a new tab and sent this tab to ${to}. NoAd kept this page.`,
        };
      return {
        ...base,
        why: link
          ? `Pop-up guard: you clicked a link to ${link}, but the page opened ${to}.`
          : `Pop-up guard: you clicked a part of the page that is not a link, and the page opened ${to}.`,
      };
    }
  }
}

export class PopupService {
  readonly #d: PopupServiceDeps;
  readonly guard: PopupGuard;
  /** Notice tokens: the tab, the pop-up and the site the notice was shown for. */
  readonly #tokens = new Map<string, { tabId: number; id: number; host: string }>();
  /** The notice now showing in a tab: how many pop-ups it counts. */
  readonly #shown = new Map<number, { count: number; last: number }>();

  constructor(d: PopupServiceDeps) {
    this.#d = d;
    this.guard = new PopupGuard({
      api: d.api,
      popupRule: (url, opener) => d.popupRule(url, opener),
      ...(d.isRedirect ? { isRedirect: d.isRedirect } : {}),
      tabUrl: (tabId) => d.tabUrl(tabId),
      settings: (opener) => this.#settings(opener),
      lastClick: (tabId, frameId) => this.#lastClick(tabId, frameId),
      stopNavigation: async (tabId) =>
        d.api.tabs.sendMessage?.(tabId, { noad: 'stop-navigation' }, { frameId: 0 }),
      onBlocked: (b) => {
        d.onBlocked?.(b);
        void this.#notify(b).catch(() => undefined);
      },
      ...(d.now ? { now: d.now } : {}),
    });
  }

  start(): boolean {
    this.#d.api.tabs.onRemoved?.addListener((tabId) => this.#shown.delete(tabId));
    return this.guard.start();
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  async #settings(opener: string): Promise<{ site: PopupPolicy | null; guard: boolean }> {
    const state = await this.#d.state(opener);
    const host = hostOf(opener);
    if (!state.on || host === null) return { site: null, guard: false };
    const { config } = await this.#d.config.load();
    return { site: popupPolicyFor(config.hiding.popups, host), guard: state.guard };
  }

  /**
   * Where the user last clicked in a tab. The frame that opened the pop-up
   * answers first; without a fresh click there (a player in a frame can ask
   * the page around it to open the tab) every frame is asked and the newest
   * click counts.
   */
  async #lastClick(tabId: number, frameId: number): Promise<ClickInfo | null> {
    const own = await this.#frameClick(tabId, frameId).catch(() => null);
    if (own !== null && own.age < CLICK_FRESH_MS) return own;
    const frames = (await this.#d.api.webNavigation?.getAllFrames?.({ tabId }).catch(() => null)) ?? [];
    const others = frames
      .map((f) => f.frameId)
      .filter((id) => id !== frameId)
      .slice(0, CLICK_FRAMES_MAX);
    const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), CLICK_ANSWER_MS));
    const clicks = await Promise.all(
      others.map((id) => Promise.race([this.#frameClick(tabId, id).catch(() => null), late])),
    );
    return clicks.reduce((a, b) => (b !== null && (a === null || b.age < a.age) ? b : a), own);
  }

  /** Asks one frame's content script where the user last clicked. */
  async #frameClick(tabId: number, frameId: number): Promise<ClickInfo | null> {
    const res = (await this.#d.api.tabs.sendMessage?.(tabId, { noad: 'last-click' }, { frameId })) as
      { href?: unknown; age?: unknown } | null | undefined;
    if (res === null || res === undefined || typeof res.age !== 'number' || !Number.isFinite(res.age))
      return null;
    const href = typeof res.href === 'string' && res.href.length <= 4096 ? res.href : null;
    return { href, age: Math.max(0, res.age) };
  }

  async #notify(b: RecentPopup): Promise<void> {
    const host = hostOf(b.openerUrl);
    if (host === null || !this.#d.api.tabs.sendMessage) return;
    const { config } = await this.#d.config.load();
    if (!config.notifications.popups) return;
    const now = this.#now();
    const prev = this.#shown.get(b.openerTabId);
    const count = prev && now - prev.last < NOTICE_GROUP_MS ? prev.count + 1 : 1;
    this.#shown.set(b.openerTabId, { count, last: now });
    const token = newToken();
    this.#tokens.set(token, { tabId: b.openerTabId, id: b.id, host });
    while (this.#tokens.size > MAX_TOKENS) this.#tokens.delete(this.#tokens.keys().next().value!);
    const message: PopupNoticeMessage = {
      noad: 'popup-notice',
      token,
      count,
      url: b.url,
      why: popupView(b).why,
      style: config.ui.notice,
      look: toolLook(config.ui),
    };
    await this.#d.api.tabs.sendMessage(b.openerTabId, message, { frameId: 0 });
  }

  /** `popups.recent`: the tab's blocked pop-ups and its site's settings. */
  async recent(tabId: number): Promise<PopupsView> {
    const { config } = await this.#d.config.load();
    const url = await this.#d.tabUrl(tabId);
    const host = hostOf(url ?? undefined);
    const state = url && host ? await this.#d.state(url) : { on: false, guard: false };
    return {
      host,
      policy: host ? popupPolicyFor(config.hiding.popups, host) : null,
      guard: state.guard,
      notice: config.notifications.popups,
      items: this.guard.recent(tabId).map(popupView),
    };
  }

  async setPolicy(host: string, policy: PopupPolicy | null): Promise<{ sites: PopupSite[] }> {
    const c = await this.#d.config.setPopupPolicy(host, policy);
    return { sites: c.hiding.popups };
  }

  /** Opens a blocked pop-up once, in a new tab (NoAd opens it; no page does). */
  async open(tabId: number, id: number): Promise<{ opened: boolean }> {
    const p = this.guard.find(tabId, id);
    if (!p || p.url === '') return { opened: false };
    await openNear(this.#d.api, tabId, p.url);
    return { opened: true };
  }

  /** `popups.notice`: a button of the in-page notice. */
  async notice(
    ctx: RpcCallContext,
    token: string,
    action: 'open' | 'allow' | 'mute',
  ): Promise<{ done: boolean }> {
    const t = this.#tokens.get(token);
    if (
      t === undefined ||
      ctx.tabId !== t.tabId ||
      ctx.frameId !== 0 ||
      hostOf(ctx.tabUrl ?? ctx.url) !== t.host
    ) {
      throw new Error('This notice has expired.');
    }
    if (action === 'open') return { done: (await this.open(t.tabId, t.id)).opened };
    this.#tokens.delete(token);
    if (action === 'allow') await this.#d.config.setPopupPolicy(t.host, 'allow');
    else await this.#d.config.update({ notifications: { popups: false } });
    return { done: true };
  }
}
