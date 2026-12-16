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
