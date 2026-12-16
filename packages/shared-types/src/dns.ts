import type { BlockReason } from './blocked.ts';

/** What NoAd would do with one domain (Dashboard → DNS). */
export interface DnsVerdict {
  /** `blocked`, `allowed` (an exception or the user's allowlist), or `none` (no rule). */
  outcome: 'blocked' | 'allowed' | 'none';
  reason: BlockReason | null;
}

export interface DnsCheck {
  host: string;
  /** Opening the domain as a page. */
  page: DnsVerdict;
  /** The domain loaded by another site (a script from it). */
  thirdParty: DnsVerdict;
  /**
   * How exact the answer is: `engine` (NoAd's engine, exact), or `dnr`
   * (Chromium Standard: whole-domain rules only; rules on paths are not checked).
   */
  method: 'engine' | 'dnr';
  /** The user paused this site (allowlist). */
  paused: boolean;
}
