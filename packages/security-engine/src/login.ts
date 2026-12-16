/** Login-page heuristics. The content script collects the facts; this module judges them. */
import type { Finding } from '@noad/shared-types';
import { parse } from 'tldts';
import { analyzeHostname, type HostnameAnalysis } from './hostname.ts';

export interface LoginForm {
  /** The resolved `form.action` URL, or `null` for a form without one (or script-driven). */
  action: string | null;
  hasPassword: boolean;
}

export interface LoginFacts {
  pageUrl: string;
  forms: readonly LoginForm[];
}

const LOCAL_HOSTS = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

function site(hostname: string): string {
  return parse(hostname, { allowPrivateDomains: true }).domain ?? hostname;
}

function safeUrl(s: string): URL | null {
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

/** Findings for a page with password fields. Returns nothing when the page has none. */
export function analyzeLogin(facts: LoginFacts, host?: HostnameAnalysis): Finding[] {
  const page = safeUrl(facts.pageUrl);
  const forms = facts.forms.filter((f) => f.hasPassword);
  if (!page || forms.length === 0) return [];
  if (page.protocol !== 'http:' && page.protocol !== 'https:') return [];
  const findings: Finding[] = [];
  const analysis = host ?? analyzeHostname(page.hostname);
  const local = LOCAL_HOSTS.test(page.hostname);

  if (page.protocol === 'http:' && !local) {
    findings.push({
      code: 'password-over-http',
      confidence: 'high',
      message: 'This page asks for a password over an unencrypted connection (HTTP).',
      evidence: page.origin,
    });
  }

  const lookalike = analysis.imitates !== null;
  for (const form of forms) {
    const action = form.action === null ? null : safeUrl(form.action);
    if (!action || (action.protocol !== 'http:' && action.protocol !== 'https:')) continue;
    if (action.protocol === 'http:' && page.protocol === 'https:' && !LOCAL_HOSTS.test(action.hostname)) {
      findings.push({
        code: 'password-http-action',
        confidence: 'high',
        message: `A password form sends its data without encryption to ${action.host}.`,
        evidence: action.origin,
      });
      break;
    }
    if (site(action.hostname) !== site(page.hostname)) {
      findings.push({
        code: 'password-cross-origin-action',
        confidence: lookalike ? 'high' : 'low',
        message: `A password form sends its data to another site, ${action.hostname}.`,
        evidence: action.hostname,
      });
      break;
    }
  }

  if (lookalike) {
    findings.push({
      code: 'password-on-lookalike',
      confidence: 'high',
      message: `This page asks for a password on a site that looks like ${analysis.imitates ?? ''}, but ${analysis.imitates ?? ''} does not own it.`,
      evidence: analysis.imitates ?? '',
    });
  } else {
    const weak = analysis.findings.find(
      // A typo name, or a brand look-alike on a common word (low on its own), becomes stronger with a password field.
      (f) => f.code === 'typosquat' || f.code === 'homograph-brand' || f.code === 'brand-with-keyword',
    );
    if (weak) {
      findings.push({
        code: 'password-on-lookalike',
        confidence: 'medium',
        message: `This page asks for a password, and its name is close to ${weak.evidence ?? 'a known brand'}.`,
        evidence: weak.evidence ?? '',
      });
    }
  }

  if (analysis.findings.some((f) => f.code === 'ip-host') && !local) {
    findings.push({
      code: 'password-on-ip',
      confidence: 'medium',
      message: 'This page asks for a password on a bare IP address.',
      evidence: page.hostname,
    });
  }
  return findings;
}
