/**
 * The subset of chrome.declarativeNetRequest types NoAd emits, as plain
 * string unions (the @types/chrome enums are not usable from erasable TS).
 */

export type DnrResourceType =
  | 'main_frame'
  | 'sub_frame'
  | 'stylesheet'
  | 'script'
  | 'image'
  | 'font'
  | 'object'
  | 'xmlhttprequest'
  | 'ping'
  | 'csp_report'
  | 'media'
  | 'websocket'
  | 'webtransport'
  | 'webbundle'
  | 'other';

export type DnrRequestMethod =
  'connect' | 'delete' | 'get' | 'head' | 'options' | 'patch' | 'post' | 'put' | 'other';

export interface DnrCondition {
  urlFilter?: string;
  regexFilter?: string;
  isUrlFilterCaseSensitive?: boolean;
  initiatorDomains?: string[];
  excludedInitiatorDomains?: string[];
  requestDomains?: string[];
  excludedRequestDomains?: string[];
  resourceTypes?: DnrResourceType[];
  excludedResourceTypes?: DnrResourceType[];
  requestMethods?: DnrRequestMethod[];
  excludedRequestMethods?: DnrRequestMethod[];
  domainType?: 'firstParty' | 'thirdParty';
  /** Top-level site of the request (newer Chromium only; feature-detected). */
  topDomains?: string[];
  excludedTopDomains?: string[];
  /** Session rules only. */
  tabIds?: number[];
}

export interface DnrHeaderInfo {
  header: string;
  operation: 'append' | 'set' | 'remove';
  value?: string;
}

export type DnrAction =
  | { type: 'block' }
  | { type: 'allow' }
  | { type: 'allowAllRequests' }
  | { type: 'redirect'; redirect: { extensionPath: string } }
  | {
      type: 'redirect';
      redirect: { transform: { query?: string; queryTransform?: { removeParams: string[] } } };
    }
  | { type: 'modifyHeaders'; responseHeaders: DnrHeaderInfo[] };

export interface DnrRule {
  id: number;
  priority: number;
  action: DnrAction;
  condition: DnrCondition;
}
