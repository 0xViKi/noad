/**
 * Popup → Messages: what NoAd told the user in this browser session (blocked
 * pop-ups, blocked pages, password warnings), each with its reason and its
 * buttons. The list lives in `storage.session`: it is never written to disk
 * and ends with the browser. Messages of a private window are listed only in
 * private windows and are deleted when their tab closes.
 */
import type { ExtensionApi } from '@noad/browser-adapters';
import {
  MESSAGES_MAX,
  type BlockedInfo,
  type MessageAction,
  type MessageDetail,
  type MessageFocus,
  type NoadMessage,
} from '@noad/shared-types';
import { closeTab, openNear } from './tabs.ts';

export const MESSAGES_KEY = 'noad.messages';
/** The popup must ask for its message within this time after NoAd opened it. */
export const FOCUS_MS = 5000;

export interface MessageDeps {
  api: ExtensionApi;
  now?: () => number;
  /** Settings → Messages: what is kept, and whether the popup may open by itself. */
  prefs?(): Promise<{ messages: boolean; openPopup: boolean }>;
  /** The blocked page's list is a threat list. */
  isThreat(listId: string): boolean;
  /** Lets one tab load one host (the blocked page's "Proceed once"). */
  allowPage?(tabId: number, host: string): Promise<void>;
  allowPopups?(host: string): Promise<unknown>;
  knowSite?(site: string): Promise<void>;
  /** The red "!" on a tab's button. */
  alert?(tabId: number, on: boolean): void;
}

/** Two messages about the same thing: the new one takes the old one's place. */
const sameAs = (m: NoadMessage, d: MessageDetail, tabId: number): boolean => {
  const o = m.detail;
  if (o.kind === 'popup' && d.kind === 'popup') return m.tabId === tabId && o.url === d.url;
  if (o.kind === 'page' && d.kind === 'page') return o.url === d.url;
  if (o.kind === 'password' && d.kind === 'password') return o.check === d.check && o.site === d.site;
  return false;
};

export class MessageService {
  readonly #d: MessageDeps;
  #items: NoadMessage[] | null = null;
  /** Reads and changes run one after the other. */
  #queue: Promise<unknown> = Promise.resolve();
  #focus: (MessageFocus & { tabId: number; at: number }) | null = null;

  constructor(d: MessageDeps) {
    this.#d = d;
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  /** Runs `f` on the list, newest first; stores the list `f` returns. */
  #run<T>(f: (items: NoadMessage[]) => { items?: NoadMessage[]; result: T }): Promise<T> {
    const run = this.#queue.then(async () => {
      const session = this.#d.api.storage.session;
      if (this.#items === null) {
        const got: Record<string, unknown> | undefined = await session
          ?.get(MESSAGES_KEY)
          .catch(() => undefined);
        const stored = got?.[MESSAGES_KEY];
        this.#items = Array.isArray(stored) ? (stored as NoadMessage[]) : [];
      }
      const { items, result } = f(this.#items);
      if (items !== undefined) {
        this.#items = items;
        await session?.set({ [MESSAGES_KEY]: items }).catch(() => undefined);
      }
      return result;
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** The user's settings; both are on until the settings say otherwise. */
  async prefs(): Promise<{ messages: boolean; openPopup: boolean }> {
    return (await this.#d.prefs?.()) ?? { messages: true, openPopup: true };
  }

  /**
   * Adds a message; null when its tab is gone (nobody knows if it was private).
   * With Messages off it is made (a notice needs it) but not kept.
   */
  async add(
    tabId: number,
    host: string,
    detail: MessageDetail,
    waiting = false,
  ): Promise<NoadMessage | null> {
    const tab = await this.#d.api.tabs.get?.(tabId).catch(() => undefined);
    if (tab === undefined) return null;
    const keep = (await this.prefs()).messages;
    return this.#run((items) => {
      const isPrivate = tab.incognito === true;
      const old = keep ? items.find((m) => m.private === isPrivate && sameAs(m, detail, tabId)) : undefined;
      const at = this.#now();
      const message: NoadMessage = {
        id: old?.id ?? items.reduce((n, m) => Math.max(n, m.id), 0) + 1,
        at,
        tabId,
        host,
        private: isPrivate,
        fresh: true,
        count: detail.kind === 'popup' ? (old?.count ?? 0) + 1 : 1,
        waiting: waiting || (old?.waiting === true && old.tabId === tabId),
        detail,
      };
      if (!keep) return { result: message };
      return {
        items: [message, ...items.filter((m) => m !== old)].slice(0, MESSAGES_MAX),
        result: message,
      };
    });
  }

  page(tabId: number, info: BlockedInfo, waiting = false): Promise<NoadMessage | null> {
    const list = info.reason?.listId ?? null;
    const danger = list !== null && this.#d.isThreat(list);
    return this.add(tabId, info.host, { kind: 'page', url: info.url, reason: info.reason, danger }, waiting);
  }

  /** `messages.list`: a normal window does not show a private window's messages. */
  list(isPrivate: boolean): Promise<NoadMessage[]> {
    return this.#run((items) => ({ result: items.filter((m) => isPrivate || !m.private) }));
  }

  read(id: number): Promise<void> {
    return this.#run((items) => ({
      items: items.map((m) => (m.id === id ? { ...m, fresh: false } : m)),
      result: undefined,
    }));
  }

  /** Messages was turned off: nothing stays. */
  forgetAll(): Promise<void> {
    return this.#run(() => ({ items: [], result: undefined }));
  }

  /** Deletes the messages the asking window shows. */
  clear(isPrivate: boolean): Promise<void> {
    return this.#run((items) => ({ items: items.filter((m) => !isPrivate && m.private), result: undefined }));
  }

  /** A tab closed: its private messages go with it. */
  async forgetTab(tabId: number): Promise<void> {
    if (this.#focus?.tabId === tabId) this.#focus = null;
    await this.#run((items) => {
      const left = items.filter((m) => m.tabId !== tabId || !m.private);
      return left.length === items.length ? { result: undefined } : { items: left, result: undefined };
    });
    await this.#settle(tabId);
  }

  /** A page loaded in a tab: the browser's error page is gone. */
  async #settle(tabId: number): Promise<void> {
    await this.#run((items) =>
      items.some((m) => m.tabId === tabId && m.waiting)
        ? {
            items: items.map((m) => (m.tabId === tabId ? { ...m, waiting: false } : m)),
            result: undefined,
          }
        : { result: undefined },
    );
  }

  async loaded(tabId: number): Promise<void> {
    if (this.#focus?.tabId === tabId) this.#focus = null;
    this.#d.alert?.(tabId, false);
    await this.#settle(tabId);
  }

  /**
   * Opens NoAd's popup on a message. False when the browser does not let it
   * open by itself; the "!" on the button then leads to the same message.
   */
  async openPopup(tabId: number, id: number, countdown: boolean): Promise<boolean> {
    const { action, tabs } = this.#d.api;
    const tab = await tabs.get?.(tabId).catch(() => undefined);
    if (!action?.openPopup || tab?.windowId === undefined || tab.active !== true) return false;
    this.#focus = { id, countdown, tabId, at: this.#now() };
    try {
      await action.openPopup({ windowId: tab.windowId });
      return true;
    } catch {
      this.#focus = null;
      return false;
    }
  }

  /**
   * `messages.focus`: the message the popup opens on, once. Without one that
   * NoAd just opened: the blocked page the tab still shows, with no countdown.
   */
  async focus(tabId: number): Promise<MessageFocus | null> {
    const f = this.#focus;
    if (f?.tabId === tabId) {
      this.#focus = null;
      if (this.#now() - f.at < FOCUS_MS) return { id: f.id, countdown: f.countdown };
    }
    return this.#run((items) => {
      const m = items.find((x) => x.tabId === tabId && x.waiting);
      return { result: m ? { id: m.id, countdown: false } : null };
    });
  }

  /** "Proceed once" of a notice: works with Messages off too. */
  proceed(m: NoadMessage): Promise<{ done: boolean }> {
    return this.#act(m, 'proceed');
  }

  /** `messages.act`: a button of a message. */
  async act(id: number, action: MessageAction): Promise<{ done: boolean }> {
    const m = await this.#run((items) => ({ result: items.find((x) => x.id === id) }));
    if (!m) throw new Error('This message is no longer there.');
    return this.#act(m, action);
  }

  async #act(m: NoadMessage, action: MessageAction): Promise<{ done: boolean }> {
    const { api } = this.#d;
    const d = m.detail;
    if (action === 'close' && d.kind === 'page' && m.waiting) return { done: await closeTab(api, m.tabId) };
    if (action === 'open' && d.kind === 'popup' && d.url !== '') {
      await openNear(api, m.tabId, d.url);
    } else if (action === 'allow' && d.kind === 'popup' && this.#d.allowPopups) {
      await this.#d.allowPopups(d.opener);
    } else if (action === 'known' && d.kind === 'password' && d.check !== 'insecure' && this.#d.knowSite) {
      await this.#d.knowSite(d.site);
    } else if (action === 'proceed' && d.kind === 'page' && this.#d.allowPage && api.tabs.update) {
      const open = await api.tabs.get?.(m.tabId).catch(() => undefined);
      const tabId = open ? m.tabId : ((await api.tabs.create({})) as { id?: number } | undefined)?.id;
      if (tabId === undefined) return { done: false };
      await this.#d.allowPage(tabId, m.host);
      await api.tabs.update(tabId, { url: d.url });
    } else return { done: false };
    await this.read(m.id);
    return { done: true };
  }
}
