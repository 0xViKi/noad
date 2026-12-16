/** Redirect-chain analysis. The input is the list of URLs from the first request to the final page. */
import type { Finding } from '@noad/shared-types';
import { parse } from 'tldts';
import { analyzeHostname, type HostnameAnalysis } from './hostname.ts';

/** Public link shorteners. A hop through one hides the real target until you click. */
export const SHORTENERS: ReadonlySet<string> = new Set([
  'bit.ly',
  'bitly.com',
  't.co',
  'tinyurl.com',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  't.ly',
  'rb.gy',
  's.id',
  'tiny.cc',
  'v.gd',
  'bl.ink',
  'short.io',
  'shorte.st',
  'adf.ly',
  'qrco.de',
  'lnkd.in',
  'trib.al',
  'soo.gd',
  'clck.ru',
  'u.to',
]);

export interface RedirectAnalysis {
  hops: number;
  /** Hops whose site (eTLD+1) differs from the previous URL's site. */
  crossSiteHops: number;
  sites: string[];
  final: HostnameAnalysis | null;
  findings: Finding[];
}

function safeUrl(s: string): URL | null {
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

/** Analyses a redirect chain `[first, ..., final]`. */
export function analyzeRedirects(chain: readonly string[]): RedirectAnalysis {
  const urls = chain.map(safeUrl).filter((u): u is URL => u !== null);
  const findings: Finding[] = [];
  const sites = urls.map((u) => parse(u.hostname, { allowPrivateDomains: true }).domain ?? u.hostname);
  const hops = Math.max(urls.length - 1, 0);
  let crossSiteHops = 0;
  for (let i = 1; i < sites.length; i++) if (sites[i] !== sites[i - 1]) crossSiteHops++;
  const last = urls.at(-1);
  const final =
    last && (last.protocol === 'http:' || last.protocol === 'https:') ? analyzeHostname(last.hostname) : null;
  if (hops === 0) return { hops, crossSiteHops, sites, final, findings };

  if (hops >= 5) {
    findings.push({
      code: 'redirect-many-hops',
      confidence: 'low',
      message: `The link went through ${hops} redirects.`,
      evidence: String(hops),
    });
  }
  if (crossSiteHops >= 3) {
    findings.push({
      code: 'redirect-cross-site',
      confidence: 'low',
      message: `The link passed through ${crossSiteHops + 1} different sites.`,
      evidence: [...new Set(sites)].join(' → '),
    });
  }
  const shortener = urls.slice(0, -1).find((u) => SHORTENERS.has(u.hostname.replace(/^www\./, '')));
  if (shortener) {
    findings.push({
      code: 'redirect-shortener',
      confidence: 'low',
      message: `The link used the short-link service ${shortener.hostname}, which hides the real address.`,
      evidence: shortener.hostname,
    });
  }
  for (let i = 1; i < urls.length; i++) {
    const prev = urls[i - 1] as URL;
    const cur = urls[i] as URL;
    if (prev.protocol === 'https:' && cur.protocol === 'http:') {
      findings.push({
        code: 'redirect-downgrade',
        confidence: 'medium',
        message: `A redirect changed the connection from HTTPS to unencrypted HTTP (${cur.hostname}).`,
        evidence: cur.origin,
      });
      break;
    }
  }
  if (final?.imitates && crossSiteHops > 0) {
    findings.push({
      code: 'redirect-lookalike-end',
      confidence: 'high',
      message: `The redirects ended on ${final.registrable}, which looks like ${final.imitates}.`,
      evidence: final.imitates,
    });
  }
  return { hops, crossSiteHops, sites, final, findings };
}
