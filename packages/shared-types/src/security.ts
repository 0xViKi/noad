import * as v from 'valibot';

/** Security findings from `@noad/security-engine`. Every finding has a confidence level. */

export type Confidence = 'low' | 'medium' | 'high';

export const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = { low: 1, medium: 2, high: 3 };

export type FindingCode =
  // Hostname
  | 'homograph-brand'
  | 'mixed-script'
  | 'whole-script-confusable'
  | 'brand-in-subdomain'
  | 'brand-with-keyword'
  | 'brand-token'
  | 'typosquat'
  | 'ip-host'
  | 'deep-subdomain'
  // Login
  | 'password-over-http'
  | 'password-cross-origin-action'
  | 'password-http-action'
  | 'password-on-lookalike'
  | 'password-on-ip'
  // Redirects
  | 'redirect-many-hops'
  | 'redirect-cross-site'
  | 'redirect-shortener'
  | 'redirect-downgrade'
  | 'redirect-lookalike-end'
  // Downloads
  | 'download-threat-host'
  | 'download-dangerous-type'
  | 'download-double-extension'
  | 'download-bidi-name'
  | 'download-padded-name'
  | 'download-macro-document'
  | 'download-mime-mismatch'
  | 'download-over-http';

export interface Finding {
  code: FindingCode;
  confidence: Confidence;
  /** One plain sentence for the user. */
  message: string;
  /** The data that caused the finding (a brand, a host, a file name). */
  evidence?: string;
}

/** The highest confidence in a list, or `null` for none. */
export function topConfidence(findings: readonly Finding[]): Confidence | null {
  let top: Confidence | null = null;
  for (const f of findings) {
    if (top === null || CONFIDENCE_RANK[f.confidence] > CONFIDENCE_RANK[top]) top = f.confidence;
  }
  return top;
}

// ------------------------------------------------------------ site report ----

/** Permissions the site report asks `navigator.permissions` about. */
export const AUDITED_PERMISSIONS = [
  'geolocation',
  'notifications',
  'camera',
  'microphone',
  'clipboard-read',
  'persistent-storage',
  'midi',
  'storage-access',
] as const;
export type AuditedPermission = (typeof AUDITED_PERMISSIONS)[number];
export type PermissionStateValue = 'granted' | 'denied' | 'prompt' | 'unsupported';

/** Most third-party hosts one page report may carry. */
export const MAX_REPORTED_HOSTS = 300;
/** Most password forms one page report may carry. */
export const MAX_REPORTED_FORMS = 20;

/** What the top frame's content script reports about its page (part of `page.report`). */
export const SecurityFactsSchema = v.strictObject({
  forms: v.pipe(
    v.array(
      v.strictObject({
        action: v.nullable(v.pipe(v.string(), v.maxLength(2048))),
        hasPassword: v.boolean(),
      }),
    ),
    v.maxLength(MAX_REPORTED_FORMS),
  ),
  /** Hostnames of resources the page loaded (Resource Timing), page host excluded. */
  hosts: v.pipe(v.array(v.pipe(v.string(), v.maxLength(253))), v.maxLength(MAX_REPORTED_HOSTS)),
  /** Resources the HTTPS page loaded over HTTP. */
  mixed: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(100_000)),
  permissions: v.record(
    v.picklist(AUDITED_PERMISSIONS),
    v.picklist(['granted', 'denied', 'prompt', 'unsupported']),
  ),
});
export type SecurityFacts = v.InferOutput<typeof SecurityFactsSchema>;

/** The page's connection (Firefox `webRequest.getSecurityInfo`). */
export interface TlsInfo {
  /** Firefox's verdict: secure, weak (old protocol or cipher), broken or insecure. */
  state: 'secure' | 'weak' | 'broken' | 'insecure';
  protocol: string | null;
  cipher: string | null;
  /** Certificate subject and issuer common names or organisations. */
  subject: string | null;
  issuer: string | null;
  /** Certificate validity end, ms since epoch. */
  validUntil: number | null;
  hsts: boolean;
  /** Firefox's error text when the state is broken or insecure. */
  error: string | null;
}

export interface ScoreItem {
  id: 'connection' | 'mixed-content' | 'trackers' | 'ads' | 'third-parties' | 'permissions' | 'warnings';
  label: string;
  /** Points taken off (0 or more). */
  points: number;
  /** Largest number of points this item can take off. */
  max: number;
  detail: string;
}

export interface PrivacyScore {
  /** 0–100; 100 minus the points of every item. */
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  items: ScoreItem[];
  /** Inputs that were not available and did not count (for example "third parties: no site access"). */
  notMeasured: string[];
}

export interface SiteSecurity {
  url: string;
  host: string;
  /** The hostname with IDN labels decoded. */
  unicodeHost: string;
  registrable: string;
  ownedBy: string | null;
  https: boolean;
  /** Host, login and redirect findings, highest confidence first. */
  findings: Finding[];
  /** `null`: the content script did not report (no site access, or the page is still loading). */
  page: {
    passwordForms: number;
    mixedContent: number;
    thirdPartySites: string[];
    permissions: { name: AuditedPermission; state: PermissionStateValue }[];
  } | null;
  /** `null`: no redirect data (webRequest not available, or no site access). */
  redirects: { chain: string[]; hops: number; crossSiteHops: number } | null;
  /** `null`: not available (only Firefox exposes TLS details), or not seen. */
  tls: TlsInfo | null;
  tlsSupported: boolean;
  blocked: { ads: number; trackers: number; threats: number; other: number };
  score: PrivacyScore;
}

/** One checked download (Dashboard → Security). */
export interface DownloadCheck {
  id: number;
  url: string;
  filename: string;
  mime: string | null;
  time: number;
  findings: Finding[];
}

export interface DownloadsView {
  permission: 'granted' | 'not-granted' | 'unsupported';
  items: DownloadCheck[];
}

/** Dashboard → Security → Check an address. */
export interface AddressCheck {
  url: string;
  host: string;
  unicodeHost: string;
  registrable: string;
  ownedBy: string | null;
  findings: Finding[];
}
