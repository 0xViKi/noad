/**
 * Site security report (popup card, Dashboard → Security) and download checks.
 *
 * Facts come from three places, each keyed by the page URL so that a late event
 * from an earlier page never mixes in:
 * - the top frame's content script (`page.report`): password forms, third-party
 *   hosts (Resource Timing), mixed content, `navigator.permissions` states;
 * - observe-only webRequest events: the main-frame redirect chain;
 * - Firefox `webRequest.getSecurityInfo`: the TLS connection.
 * Memory only. The judgement is `@noad/security-engine`'s.
 */
import { type ExtensionApi, type RpcCallContext } from '@noad/browser-adapters';
import { registrableDomain } from '@noad/filter-engine';
import {
  analyzeDownload,
  analyzeHostname,
  analyzeLogin,
  analyzeRedirects,
  privacyScore,
} from '@noad/security-engine';
import {
  type AddressCheck,
  AUDITED_PERMISSIONS,
  type BuildTarget,
  CONFIDENCE_RANK,
  type DownloadCheck,
  type DownloadsView,
  type Finding,
  type SecurityFacts,
  type SiteSecurity,
  type StatsSummary,
  type TlsInfo,
} from '@noad/shared-types';

const MAX_TABS = 500;
const MAX_PENDING = 200;
const MAX_CHAIN = 20;
const MAX_DOWNLOADS = 50;

/** URL without the fragment: a `#` change is the same page. */
function pageKey(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}

interface TabRecord {
  facts?: { url: string; facts: SecurityFacts };
  redirects?: { url: string; chain: string[] };
  tls?: { url: string; info: TlsInfo };
}

/** The webRequest events the service observes. */
interface WebRequestDetails {
  requestId: string;
  url: string;
  tabId: number;
  type: string;
  redirectUrl?: string;
}
interface ObserveApi {
  onBeforeRequest: { addListener(cb: (d: WebRequestDetails) => void, filter: object): void };
  onBeforeRedirect: { addListener(cb: (d: WebRequestDetails) => void, filter: object): void };
  onHeadersReceived: {
    addListener(cb: (d: WebRequestDetails) => unknown, filter: object, extra?: string[]): void;
  };
  getSecurityInfo?(requestId: string, options: object): Promise<FirefoxSecurityInfo>;
}

/** The fields of Firefox's SecurityInfo NoAd reads. */
export interface FirefoxSecurityInfo {
  state?: string;
  protocolVersion?: string;
  cipherSuite?: string;
  hsts?: boolean;
  errorMessage?: string;
  certificates?: { subject?: string; issuer?: string; validity?: { end?: number } }[];
}

/** `CN=example.com,O=Example Inc,C=US` → `Example Inc` (organisation first, else common name). */
export function distinguishedName(dn: string | undefined): string | null {
  if (!dn) return null;
  const parts = new Map<string, string>();
  for (const m of dn.matchAll(/(?:^|,)\s*([A-Za-z]+)=("(?:[^"]*)"|[^,]*)/g)) {
    const key = (m[1] ?? '').toUpperCase();
    if (!parts.has(key)) parts.set(key, (m[2] ?? '').replace(/^"|"$/g, '').trim());
  }
  return parts.get('O') || parts.get('CN') || null;
}

export function tlsFromSecurityInfo(s: FirefoxSecurityInfo): TlsInfo {
  const state = s.state === 'secure' || s.state === 'weak' || s.state === 'broken' ? s.state : 'insecure';
  const cert = s.certificates?.[0];
  return {
    state,
    protocol: s.protocolVersion && s.protocolVersion !== 'unknown' ? s.protocolVersion : null,
    cipher: s.cipherSuite ?? null,
    subject: distinguishedName(cert?.subject),
    issuer: distinguishedName(cert?.issuer),
    validUntil: typeof cert?.validity?.end === 'number' ? cert.validity.end : null,
    hsts: s.hsts === true,
    error: s.errorMessage ? s.errorMessage.slice(0, 500) : null,
  };
}

function byConfidence(a: Finding, b: Finding): number {
  return CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence];
}

export interface SecurityServiceOptions {
  api: ExtensionApi;
  target: BuildTarget;
  /** Blocked counts for a tab's page. */
  summary(tabId: number): Promise<StatsSummary>;
  /** The list that would block this host as a page, if it is a security (threat) list. */
  threatList?(host: string): Promise<string | null>;
  /** Called for each checked download (the activity log). */
  onDownloadCheck?(check: DownloadCheck): void;
}

export class SecurityService {
  readonly #o: SecurityServiceOptions;
  readonly #tabs = new Map<number, TabRecord>();
  /** Main-frame redirect chains in progress, by request id. */
  readonly #pending = new Map<string, string[]>();
  readonly #observed = new WeakSet<object>();
  readonly #downloads: DownloadCheck[] = [];
  #downloadsWatched = false;

  constructor(o: SecurityServiceOptions) {
    this.#o = o;
  }

  #tab(tabId: number): TabRecord {
    let t = this.#tabs.get(tabId);
    if (!t) {
      if (this.#tabs.size >= MAX_TABS) this.#tabs.delete(this.#tabs.keys().next().value as number);
      t = {};
      this.#tabs.set(tabId, t);
    }
    return t;
  }

  /** From `page.report` (top frame only). */
  report(ctx: RpcCallContext, facts: SecurityFacts): void {
    if (ctx.tabId === undefined || ctx.tabId < 0 || ctx.url === undefined || (ctx.frameId ?? 0) !== 0) return;
    this.#tab(ctx.tabId).facts = { url: pageKey(ctx.url), facts };
  }

  /** A main-frame request starts (a new navigation, or the next hop of a redirect). */
  mainFrameRequest(d: WebRequestDetails): void {
    if (d.type !== 'main_frame' || d.tabId < 0) return;
    if (!this.#pending.has(d.requestId)) {
      if (this.#pending.size >= MAX_PENDING)
        this.#pending.delete(this.#pending.keys().next().value as string);
      this.#pending.set(d.requestId, [d.url]);
    }
  }

  mainFrameRedirect(d: WebRequestDetails): void {
    if (d.type !== 'main_frame' || d.tabId < 0 || d.redirectUrl === undefined) return;
    const chain = this.#pending.get(d.requestId) ?? [d.url];
    if (chain.length < MAX_CHAIN) chain.push(d.redirectUrl);
    this.#pending.set(d.requestId, chain);
  }

  /** The final response of a main-frame request: its chain belongs to the tab's page now. */
  mainFrameResponse(d: WebRequestDetails): void {
    if (d.type !== 'main_frame' || d.tabId < 0) return;
    const chain = this.#pending.get(d.requestId) ?? [d.url];
    this.#pending.delete(d.requestId);
    this.#tab(d.tabId).redirects = { url: pageKey(d.url), chain: chain.map((u) => u.slice(0, 2048)) };
  }

  setTls(tabId: number, url: string, info: TlsInfo): void {
    if (tabId < 0) return;
    this.#tab(tabId).tls = { url: pageKey(url), info };
  }

  forgetTab(tabId: number): void {
    this.#tabs.delete(tabId);
  }

  /** Registers observe-only listeners (and, on Firefox, the TLS reader) once webRequest is available. */
  observe(): boolean {
    const wr = this.#o.api.webRequest as unknown as ObserveApi | undefined;
    if (!wr?.onBeforeRequest || !wr.onHeadersReceived) return false;
    if (this.#observed.has(wr)) return true;
    this.#observed.add(wr);
    const filter = { urls: ['<all_urls>'], types: ['main_frame'] };
    wr.onBeforeRequest.addListener((d) => this.mainFrameRequest(d), filter);
    wr.onBeforeRedirect.addListener((d) => this.mainFrameRedirect(d), filter);
    const getSecurityInfo = this.#o.target === 'firefox' ? wr.getSecurityInfo?.bind(wr) : undefined;
    if (getSecurityInfo) {
      // getSecurityInfo works only inside a blocking onHeadersReceived listener.
      wr.onHeadersReceived.addListener(
        async (d) => {
          this.mainFrameResponse(d);
          if (!d.url.startsWith('https:')) return undefined;
          try {
            this.setTls(d.tabId, d.url, tlsFromSecurityInfo(await getSecurityInfo(d.requestId, {})));
          } catch {
            // The request ended first: no TLS details for this page.
          }
          return undefined;
        },
        filter,
        ['blocking'],
      );
    } else {
      wr.onHeadersReceived.addListener((d) => this.mainFrameResponse(d), filter);
    }
    return true;
  }

  /** The popup card and Dashboard → Security report for a tab. */
  async site(tabId: number): Promise<SiteSecurity | null> {
    const tab = await this.#o.api.tabs.get?.(tabId).catch(() => undefined);
    const rec = this.#tabs.get(tabId);
    const url = tab?.url ?? rec?.facts?.url ?? rec?.redirects?.url;
    if (url === undefined) return null;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const key = pageKey(url);
    const host = analyzeHostname(parsed.hostname);
    const facts = rec?.facts?.url === key ? rec.facts.facts : null;
    const chain = rec?.redirects?.url === key ? rec.redirects.chain : null;
    const tls = rec?.tls?.url === key ? rec.tls.info : null;
    const findings: Finding[] = [...host.findings];
    if (facts) findings.push(...analyzeLogin({ pageUrl: url, forms: facts.forms }, host));
    let redirects: SiteSecurity['redirects'] = null;
    if (chain) {
      const r = analyzeRedirects(chain);
      redirects = { chain, hops: r.hops, crossSiteHops: r.crossSiteHops };
      // The final page's own host findings are already in the list.
      findings.push(
        ...r.findings.filter((f) => f.code !== 'redirect-lookalike-end' || host.imitates === null),
      );
    }
    findings.sort(byConfidence);

    const page = facts ? this.#pageFacts(parsed.hostname, facts) : null;
    const counts = (await this.#o.summary(tabId).catch(() => null))?.page ?? {
      ads: 0,
      trackers: 0,
      threats: 0,
      other: 0,
    };
    const https = parsed.protocol === 'https:';
    const score = privacyScore({
      https,
      tls,
      mixedContent: page?.mixedContent ?? null,
      trackersBlocked: counts.trackers,
      adsBlocked: counts.ads,
      thirdPartySites: page ? page.thirdPartySites.length : null,
      grantedPermissions: page
        ? page.permissions.filter((p) => p.state === 'granted').map((p) => p.name)
        : null,
      findings,
    });
    return {
      url,
      host: parsed.hostname,
      unicodeHost: host.unicode,
      registrable: host.registrable,
      ownedBy: host.ownedBy,
      https,
      findings,
      page,
      redirects,
      tls,
      tlsSupported: this.#o.target === 'firefox',
      blocked: { ads: counts.ads, trackers: counts.trackers, threats: counts.threats, other: counts.other },
      score,
    };
  }

  #pageFacts(pageHost: string, facts: SecurityFacts): NonNullable<SiteSecurity['page']> {
    const own = registrableDomain(pageHost);
    const sites = new Map<string, number>();
    for (const h of facts.hosts) {
      const d = registrableDomain(h.toLowerCase());
      if (d !== own) sites.set(d, (sites.get(d) ?? 0) + 1);
    }
    return {
      passwordForms: facts.forms.filter((f) => f.hasPassword).length,
      mixedContent: facts.mixed,
      thirdPartySites: [...sites.keys()].sort(),
      permissions: AUDITED_PERMISSIONS.map((name) => ({
        name,
        state: facts.permissions[name] ?? 'unsupported',
      })),
    };
  }

  /** Dashboard → Security → Check an address. */
  checkAddress(input: string): AddressCheck {
    const text = input.trim();
    let url: URL;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    } catch {
      throw new Error('This is not a valid web address.');
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.hostname === '') {
      throw new Error('Enter an http or https address.');
    }
    const a = analyzeHostname(url.hostname);
    const findings = [...a.findings];
    if (url.protocol === 'http:') {
      findings.push({
        code: 'password-over-http',
        confidence: 'low',
        message: 'The address uses unencrypted HTTP. Do not enter a password there.',
        evidence: url.origin,
      });
    }
    return {
      url: url.href,
      host: url.hostname,
      unicodeHost: a.unicode,
      registrable: a.registrable,
      ownedBy: a.ownedBy,
      findings: findings.sort(byConfidence),
    };
  }

  // ------------------------------------------------------------ downloads ----

  /** Watches downloads once the optional `downloads` permission is granted. */
  watchDownloads(): boolean {
    const dl = this.#o.api.downloads as unknown as DownloadsApi | undefined;
    if (!dl?.onChanged || !dl.search) return false;
    if (this.#downloadsWatched) return true;
    this.#downloadsWatched = true;
    // The file name is known once the browser has chosen it.
    dl.onChanged.addListener((delta) => {
      if (delta.filename?.current === undefined) return;
      void dl
        .search({ id: delta.id })
        .then(([item]) => (item ? this.checkDownload(item) : undefined))
        .catch(() => undefined);
    });
    return true;
  }

  async checkDownload(item: DownloadItemLike): Promise<DownloadCheck | null> {
    const url = item.finalUrl ?? item.url;
    let filename = (item.filename ?? '').replace(/^.*[\\/]/, '');
    if (filename === '' || this.#downloads.some((d) => d.id === item.id)) return null;
    // Saved without an extension (some tools save under a temporary id): judge the name in the address.
    if (!filename.includes('.')) filename = nameFromUrl(url) ?? filename;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      // A data: or blob: download: no host.
    }
    const threat = host !== '' ? await this.#o.threatList?.(host).catch(() => null) : null;
    const check: DownloadCheck = {
      id: item.id,
      url: url.slice(0, 2048),
      filename,
      mime: item.mime ?? null,
      time: item.startTime ? Date.parse(item.startTime) || Date.now() : Date.now(),
      findings: analyzeDownload({
        url,
        filename,
        ...(item.mime ? { mime: item.mime } : {}),
        threatListed: threat !== null && threat !== undefined,
      }).sort(byConfidence),
    };
    this.#downloads.unshift(check);
    if (this.#downloads.length > MAX_DOWNLOADS) this.#downloads.length = MAX_DOWNLOADS;
    this.#o.onDownloadCheck?.(check);
    return check;
  }

  async downloads(): Promise<DownloadsView> {
    const m = this.#o.api.runtime.getManifest();
    const declared = [...(m.optional_permissions ?? []), ...(m.permissions ?? [])].includes('downloads');
    const granted =
      declared && (await this.#o.api.permissions.contains({ permissions: ['downloads'] }).catch(() => false));
    if (granted) this.watchDownloads();
    return {
      permission: !declared ? 'unsupported' : granted ? 'granted' : 'not-granted',
      items: [...this.#downloads],
    };
  }
}

/** The last path segment of a URL, if it looks like a file name (`/files/a.pdf` → `a.pdf`). */
function nameFromUrl(url: string): string | null {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    return /\.[^.]+$/.test(last) ? last.slice(0, 255) : null;
  } catch {
    return null;
  }
}

/** The fields of `downloads.DownloadItem` NoAd reads. */
export interface DownloadItemLike {
  id: number;
  url: string;
  finalUrl?: string;
  filename?: string;
  mime?: string;
  startTime?: string;
}
interface DownloadsApi {
  onChanged: { addListener(cb: (delta: { id: number; filename?: { current?: string } }) => void): void };
  search(query: { id: number }): Promise<DownloadItemLike[]>;
}
