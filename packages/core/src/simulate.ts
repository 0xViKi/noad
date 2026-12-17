/**
 * Dashboard → Rules → Simulator (P9.1): what this NoAd build does with one
 * request. The rules part comes from the background (live engine, or
 * Chromium's own `testMatchOutcome`); this module adds what applies before
 * any list: protection off, a paused site, a site setting.
 */
import { describeSiteBlock, isSitePaused, siteBlockFor } from '@noad/browser-adapters';
import { type Config, type SimRequest, type SimulationResult, resolveSitePolicies } from '@noad/shared-types';

export type SimulateRules = (
  request: SimRequest,
  draft: string | undefined,
  model: boolean,
) => Promise<Omit<SimulationResult, 'request' | 'before'>>;

function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '') || null;
  } catch {
    return null;
  }
}

/** What decides before the lists do, as the backends apply it. */
export type TempDecider = (req: SimRequest) => { action: 'allow' | 'block'; filter: string } | null;

export function simulationBefore(
  config: Config,
  req: SimRequest,
  temporary?: TempDecider,
): SimulationResult['before'] {
  const p = config.protection;
  if (!p.enabled) return { kind: 'disabled', text: 'Protection is off: NoAd lets every request through.' };
  const host = hostOf(req.url);
  if (host === null) return null;
  const initiatorHost = req.type === 'document' ? null : hostOf(req.initiator);
  const topHost = req.type === 'document' ? host : initiatorHost;
  if (topHost !== null && isSitePaused(p.pausedSites, topHost)) {
    return { kind: 'paused', text: `NoAd is paused on ${topHost}: the request is allowed.` };
  }
  const temp = temporary?.(req);
  if (temp) {
    return {
      kind: 'temporary',
      text: `Temporary rule ${temp.filter} (until the browser closes): the request is ${temp.action === 'allow' ? 'allowed' : 'blocked'}.`,
    };
  }
  const block = siteBlockFor(
    resolveSitePolicies(p.sites, config.profiles.site),
    { host, type: req.type, initiatorHost, topHost },
    p.allowlistOnly,
  );
  if (block) return { kind: 'site-setting', text: `${describeSiteBlock(block)}: the request is blocked.` };
  return null;
}

export async function simulateRequest(
  config: Config,
  request: SimRequest,
  draft: string | undefined,
  rules: SimulateRules,
  model = false,
  temporary?: TempDecider,
): Promise<SimulationResult> {
  return {
    request,
    before: simulationBefore(config, request, temporary),
    ...(await rules(request, draft, model)),
  };
}
