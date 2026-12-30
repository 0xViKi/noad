/**
 * Blocked pages in private windows (Chromium). The browser does not open an
 * extension's page there, so NoAd's blocked page cannot take the place of the
 * browser's error page, and no notice can be put on an error page either.
 * NoAd leaves the blocked page and shows a notice on the page before:
 *
 * - a link in the same tab: back, and the notice there;
 * - a link that opened a new tab: the new tab closes, the notice shows on the
 *   page with the link;
 * - no page before (a typed address in a new tab): a red "!" on NoAd's
 *   button, and the popup opens by itself on the message (Settings → Messages).
 */
import type { ExtensionApi, RpcCallContext } from '@noad/browser-adapters';
import type { BlockedInfo, NoadMessage, PageNoticeMessage, ToolLook } from '@noad/shared-types';
import type { MessageService } from './messages.ts';
import { newToken } from './picker.ts';

/** `storage.session`: tabs whose last page was a web page. */
const WEB_TABS_KEY = 'noad.webTabs';
const MAX_TOKENS = 50;
/** How often, and how many times, NoAd asks the page before to show the notice while it loads. */
const TRY_MS = 200;
const TRIES = 40;

export interface PrivatePagesDeps {
  api: ExtensionApi;
  messages: MessageService;
  look(): Promise<{ style: string; look: ToolLook }>;
  alert?(tabId: number, on: boolean): void;
  /** Tests. */
  wait?: (ms: number) => Promise<void>;
}

const isWeb = (url: string) => /^https?:/i.test(url);
const hostOf = (url: string | undefined): string | null => {
  try {
    return new URL(url ?? '').hostname;
  } catch {
    return null;
  }
};

export class PrivatePages {
  readonly #d: PrivatePagesDeps;
  #web: Set<number> | null = null;
  /** New tabs a page's link opened: the page's tab. */
  readonly #from = new Map<number, number>();
  readonly #tokens = new Map<string, { tabId: number; message: NoadMessage; host: string }>();

  constructor(d: PrivatePagesDeps) {
    this.#d = d;
  }

  start(): void {
    const { webNavigation, tabs } = this.#d.api;
    webNavigation?.onCreatedNavigationTarget?.addListener((n) => {
      this.#from.set(n.tabId, n.sourceTabId);
    });
    webNavigation?.onCommitted.addListener((n) => {
      if (n.frameId !== 0 || n.tabId < 0) return;
      void this.#mark(n.tabId, isWeb(n.url));
      void this.#d.messages.loaded(n.tabId);
    });
    tabs.onRemoved?.addListener((tabId) => {
      this.#from.delete(tabId);
      void this.#mark(tabId, false);
      void this.#d.messages.forgetTab(tabId);
    });
  }

  async #webTabs(): Promise<Set<number>> {
    if (this.#web) return this.#web;
    const got: Record<string, unknown> | undefined = await this.#d.api.storage.session
      ?.get(WEB_TABS_KEY)
      .catch(() => undefined);
    const stored = got?.[WEB_TABS_KEY];
    this.#web ??= new Set(
      Array.isArray(stored) ? stored.filter((x): x is number => typeof x === 'number') : [],
    );
    return this.#web;
  }

  async #mark(tabId: number, web: boolean): Promise<void> {
    const tabs = await this.#webTabs();
    if (tabs.has(tabId) === web) return;
    if (web) tabs.add(tabId);
    else tabs.delete(tabId);
    await this.#d.api.storage.session?.set({ [WEB_TABS_KEY]: [...tabs] }).catch(() => undefined);
  }

  /** NoAd blocked the page of a private tab; the tab shows the browser's error page. */
  async blocked(tabId: number, info: BlockedInfo): Promise<void> {
    const { api, messages } = this.#d;
    const web = await this.#webTabs();
    if (web.has(tabId) && api.tabs.goBack) {
      const back = await api.tabs.goBack(tabId).then(
        () => true,
        () => false,
      );
      if (back) return this.#notify(tabId, info, 'NoAd returned you to this page.');
    }
    const from = this.#from.get(tabId);
    if (from !== undefined && web.has(from) && api.tabs.remove) {
      // The message belongs to the page with the link from here on.
      await messages.page(from, info);
      await api.tabs.remove(tabId);
      return this.#notify(from, info, 'NoAd closed the new tab.');
    }
    const m = await messages.page(tabId, info, true);
    if (!m) return;
    this.#d.alert?.(tabId, true);
    const tab = await api.tabs.get?.(tabId).catch(() => undefined);
    const prefs = await messages.prefs();
    if (!prefs.messages || !prefs.openPopup) return;
    const others =
      tab?.windowId === undefined ? [] : ((await api.tabs.query?.({ windowId: tab.windowId })) ?? []);
    // The only tab of the window: closing it would close the window, so no countdown.
    await messages.openPopup(tabId, m.id, others.length > 1);
  }

  /** The notice on the page before, as soon as that page can show it. */
  async #notify(tabId: number, info: BlockedInfo, then: string): Promise<void> {
    const { api, messages } = this.#d;
    const m = await messages.page(tabId, info);
    if (!m || m.detail.kind !== 'page' || !api.tabs.sendMessage) return;
    const { danger, reason } = m.detail;
    const why = danger
      ? 'This site is on a malware or phishing list.'
      : reason?.kind === 'site'
        ? 'You blocked this site in your site settings.'
        : 'A filter list blocks this site.';
    const wait = this.#d.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const { style, look } = await this.#d.look();
    // "Details" opens the message in the popup.
    const details = (await messages.prefs()).messages;
    for (let i = 0; i < TRIES; i++) {
      const page = await api.webNavigation?.getFrame?.({ tabId, frameId: 0 }).catch(() => null);
      const host = page && isWeb(page.url) && page.url !== info.url ? hostOf(page.url) : null;
      if (host !== null) {
        const token = newToken();
        this.#tokens.set(token, { tabId, message: m, host });
        while (this.#tokens.size > MAX_TOKENS) this.#tokens.delete(this.#tokens.keys().next().value!);
        const message: PageNoticeMessage = {
          noad: 'page-notice',
          token,
          host: info.host,
          why: `${why} ${then}`,
          danger,
          details,
          style,
          look,
        };
        const sent = await api.tabs.sendMessage(tabId, message, { frameId: 0 }).then(
          (r) => r === true,
          () => false,
        );
        if (sent) return;
        this.#tokens.delete(token);
      }
      await wait(TRY_MS);
    }
    // The page before cannot show it (NoAd has no access there): the button does.
    this.#d.alert?.(tabId, true);
  }

  /** `messages.notice`: a button of the notice. */
  async notice(
    ctx: RpcCallContext,
    token: string,
    action: 'details' | 'proceed',
  ): Promise<{ done: boolean }> {
    const t = this.#tokens.get(token);
    if (!t || ctx.tabId !== t.tabId || ctx.frameId !== 0 || hostOf(ctx.tabUrl ?? ctx.url) !== t.host)
      throw new Error('This notice has expired.');
    const { messages } = this.#d;
    if (action === 'details') return { done: await messages.openPopup(t.tabId, t.message.id, false) };
    this.#tokens.delete(token);
    return messages.proceed(t.message);
  }
}
