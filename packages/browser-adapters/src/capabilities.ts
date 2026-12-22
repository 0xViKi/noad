import type {
  BrowserInfo,
  BuildTarget,
  CapabilityEntry,
  CapabilityId,
  CapabilityReport,
  DnrLimits,
  SupportLevel,
} from '@noad/shared-types';
import type { ExtensionApi, ManifestLike } from './api.ts';
import { getHostAccess, getPermissionState, type PermissionState } from './permissions.ts';

export interface UserAgentEnv {
  userAgent?: string;
  /** `navigator.userAgentData.brands` where available (Chromium). */
  brands?: ReadonlyArray<{ brand: string; version: string }>;
}

export interface ProbeOptions {
  api: ExtensionApi;
  target: BuildTarget;
  env: UserAgentEnv;
  now?: () => number;
}

/** Chromium brands in preference order; generic "Chromium" and GREASE brands are fallbacks. */
const KNOWN_BRANDS = ['Microsoft Edge', 'Brave', 'Opera', 'Vivaldi', 'Google Chrome', 'Chromium'];

export async function detectBrowser(api: ExtensionApi, env: UserAgentEnv): Promise<BrowserInfo> {
  if (api.runtime.getBrowserInfo) {
    try {
      const info = await api.runtime.getBrowserInfo();
      const v = parseMajor(info.version);
      return { name: info.name, majorVersion: v, engineVersion: v };
    } catch {
      // fall through to UA-based detection
    }
  }
  const brands = env.brands ?? [];
  const ua = env.userAgent ?? '';
  // The engine: the "Chromium" brand, else the Chrome/NNN token (brands with
  // their own numbering, like Vivaldi or Opera, still send it).
  const engineVersion =
    parseMajor(brands.find((b) => b.brand === 'Chromium')?.version) ??
    parseMajor(/Chrome\/(\d+)/.exec(ua)?.[1]) ??
    parseMajor(/Firefox\/(\d+)/.exec(ua)?.[1]);
  const result = (name: string, version: string | undefined): BrowserInfo => {
    const majorVersion = parseMajor(version);
    return { name, majorVersion, engineVersion: engineVersion ?? majorVersion };
  };
  for (const known of KNOWN_BRANDS) {
    const hit = brands.find((b) => b.brand === known);
    if (hit) return result(known, hit.version);
  }
  const vivaldi = /Vivaldi\/(\d+)/.exec(ua);
  if (vivaldi) return result('Vivaldi', vivaldi[1]);
  const edge = /Edg\/(\d+)/.exec(ua);
  if (edge) return result('Microsoft Edge', edge[1]);
  const opr = /OPR\/(\d+)/.exec(ua);
  if (opr) return result('Opera', opr[1]);
  const chrome = /Chrome\/(\d+)/.exec(ua);
  if (chrome) return result('Chromium-based', chrome[1]);
  const firefox = /Firefox\/(\d+)/.exec(ua);
  if (firefox) return result('Firefox', firefox[1]);
  return { name: 'Unknown', majorVersion: null, engineVersion: null };
}

function parseMajor(version: string | undefined): number | null {
  if (version === undefined) return null;
  const n = Number.parseInt(version, 10);
  return Number.isFinite(n) ? n : null;
}

function readNumber(ns: Record<string, unknown> | undefined, key: string): number | null {
  const value = ns?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function readDnrLimits(api: ExtensionApi): DnrLimits | null {
  const dnr = api.declarativeNetRequest;
  if (dnr === undefined) return null;
  return {
    maxStaticRulesets: readNumber(dnr, 'MAX_NUMBER_OF_STATIC_RULESETS'),
    maxEnabledStaticRulesets: readNumber(dnr, 'MAX_NUMBER_OF_ENABLED_STATIC_RULESETS'),
    guaranteedMinimumStaticRules: readNumber(dnr, 'GUARANTEED_MINIMUM_STATIC_RULES'),
    maxDynamicRules:
      readNumber(dnr, 'MAX_NUMBER_OF_DYNAMIC_RULES') ??
      readNumber(dnr, 'MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES'),
    maxUnsafeDynamicRules: readNumber(dnr, 'MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES'),
    maxSessionRules: readNumber(dnr, 'MAX_NUMBER_OF_SESSION_RULES'),
    maxRegexRules: readNumber(dnr, 'MAX_NUMBER_OF_REGEX_RULES'),
  };
}

const has = (ns: object | undefined, key: string): boolean =>
  ns !== undefined && (ns as Record<string, unknown>)[key] !== undefined;

const fmt = (n: number | null): string => (n === null ? '?' : n.toLocaleString('en-US'));

function entry(id: CapabilityId, label: string, level: SupportLevel, detail: string): CapabilityEntry {
  return { id, label, level, detail };
}

/** Maps a permission state to a level when the API itself is available. */
function gated(
  state: PermissionState,
  apiPresent: boolean,
  notRequestedDetail: string,
): { level: SupportLevel; detail: string } | null {
  if (state === 'not-declared') return { level: 'not-requested', detail: notRequestedDetail };
  if (state === 'optional-not-granted')
    return { level: 'needs-permission', detail: 'Optional permission not granted.' };
  if (!apiPresent)
    return { level: 'unsupported', detail: 'Permission declared, but the browser does not expose the API.' };
  return null;
}

/**
 * Builds the capability report from live browser state.
 *
 * Every value is derived from the running browser (API presence, manifest,
 * permissions, DNR constants). The report distinguishes "the browser can't do
 * this" from "this build hasn't requested it yet".
 */
export async function probeCapabilities(opts: ProbeOptions): Promise<CapabilityReport> {
  const { api, target, env } = opts;
  const manifest: ManifestLike = api.runtime.getManifest();
  const [browser, hostAccess] = await Promise.all([detectBrowser(api, env), getHostAccess(api)]);
  const perm = (p: string): Promise<PermissionState> => getPermissionState(api, manifest, p);
  const isFirefox = target === 'firefox';
  // API availability follows the engine, not the browser's own version number.
  const v = browser.engineVersion;
  const entries: CapabilityEntry[] = [];

  // Declarative Net Request
  const dnrLimits = readDnrLimits(api);
  if (dnrLimits === null) {
    entries.push(
      entry('dnr', 'Declarative network filtering', 'unsupported', 'declarativeNetRequest is not available.'),
    );
  } else if (isFirefox) {
    entries.push(
      entry(
        'dnr',
        'Declarative network filtering',
        'partial',
        'Available, but on Firefox NoAd enforces list rules with blocking webRequest (more expressive).',
      ),
    );
  } else {
    entries.push(
      entry(
        'dnr',
        'Declarative network filtering',
        'full',
        `Rule budget: ${fmt(dnrLimits.maxDynamicRules)} dynamic (${fmt(dnrLimits.maxUnsafeDynamicRules)} unsafe), ` +
          `${fmt(dnrLimits.maxRegexRules)} regex, ${fmt(dnrLimits.guaranteedMinimumStaticRules)} guaranteed static.`,
      ),
    );
  }

  // Rule-match attribution (logger)
  {
    const g = gated(
      await perm('declarativeNetRequestFeedback'),
      dnrLimits !== null,
      'Declared by the Chromium builds (statistics, later the logger).',
    );
    entries.push(
      g
        ? entry('dnr.ruleMatchedDebug', 'Exact rule attribution (DNR)', g.level, g.detail)
        : has(api.declarativeNetRequest, 'onRuleMatchedDebug')
          ? entry(
              'dnr.ruleMatchedDebug',
              'Exact rule attribution (DNR)',
              'full',
              'Unpacked install: every match is observable.',
            )
          : entry(
              'dnr.ruleMatchedDebug',
              'Exact rule attribution (DNR)',
              'partial',
              'Packed install: attribution is inferred, getMatchedRules is rate-limited.',
            ),
    );
  }

  // Blocking webRequest
  if (!isFirefox) {
    if (target === 'chromium-full') {
      const active = (await perm('webRequestBlocking')) === 'granted' && has(api, 'webRequest');
      entries.push(
        active
          ? entry(
              'webRequest.blocking',
              'Blocking webRequest',
              'full',
              'Policy-installed: the full engine is active, with the DNR rulesets as an always-on backstop.',
            )
          : entry(
              'webRequest.blocking',
              'Blocking webRequest',
              'unsupported',
              'Not policy-installed, so Chromium ignores webRequestBlocking and nothing is blocked. Install with the policy script (docs/INSTALL_FULL.md).',
            ),
      );
    } else {
      entries.push(
        entry(
          'webRequest.blocking',
          'Blocking webRequest',
          'unsupported',
          'Chromium MV3 allows blocking webRequest only for policy-installed extensions (NoAd Full).',
        ),
      );
    }
    entries.push(
      entry(
        'webRequest.filterResponseData',
        'HTML filtering (response bodies)',
        'unsupported',
        'Chromium has no response-body filtering API.',
      ),
    );
    entries.push(
      entry(
        'webRequest.securityInfo',
        'TLS certificate details',
        'unsupported',
        'Chromium does not expose TLS details to extensions.',
      ),
    );
  } else {
    const blocking = await perm('webRequestBlocking');
    const g = gated(
      blocking,
      has(api, 'webRequest'),
      'Requested with the Firefox filtering backend (Phase 3).',
    );
    entries.push(
      g
        ? entry('webRequest.blocking', 'Blocking webRequest', g.level, g.detail)
        : entry('webRequest.blocking', 'Blocking webRequest', 'full', 'Full in-memory engine possible.'),
    );
    const fr = gated(
      await perm('webRequestFilterResponse'),
      has(api.webRequest, 'filterResponseData'),
      'webRequestFilterResponse is not declared.',
    );
    entries.push(
      fr
        ? entry('webRequest.filterResponseData', 'HTML filtering (response bodies)', fr.level, fr.detail)
        : entry(
            'webRequest.filterResponseData',
            'HTML filtering (response bodies)',
            'full',
            'HTML filters (##^) remove elements from documents before they are parsed.',
          ),
    );
    const si = gated(blocking, has(api.webRequest, 'getSecurityInfo'), 'Not used by this build.');
    entries.push(
      si
        ? entry('webRequest.securityInfo', 'TLS certificate details', si.level, si.detail)
        : entry('webRequest.securityInfo', 'TLS certificate details', 'full', 'getSecurityInfo available.'),
    );
  }

  // DNS
  if (!isFirefox) {
    entries.push(
      entry(
        'dns.resolve',
        'DNS resolution (CNAME uncloaking)',
        'unsupported',
        'Chromium has no extension DNS API.',
      ),
    );
  } else {
    const g = gated(await perm('dns'), has(api.dns, 'resolve'), 'Requested with CNAME uncloaking (Phase 5).');
    entries.push(
      g
        ? entry('dns.resolve', 'DNS resolution (CNAME uncloaking)', g.level, g.detail)
        : entry('dns.resolve', 'DNS resolution (CNAME uncloaking)', 'full', 'dns.resolve available.'),
    );
  }

  // Cosmetic filtering: content scripts plus insertCSS, both need site access.
  {
    const g = gated(await perm('scripting'), has(api, 'scripting'), 'Requested with cosmetic filtering.');
    entries.push(
      g
        ? entry('cosmetic', 'Cosmetic filtering (element hiding)', g.level, g.detail)
        : hostAccess.allSites
          ? entry('cosmetic', 'Cosmetic filtering (element hiding)', 'full', 'Runs on every site.')
          : entry(
              'cosmetic',
              'Cosmetic filtering (element hiding)',
              'needs-permission',
              hostAccess.origins.length > 0
                ? 'Runs only on the sites NoAd has access to. Grant all-sites access to hide ads everywhere.'
                : 'Needs site access: grant all-sites access to hide ads on pages.',
            ),
    );
  }

  // Scriptlets: uBlock Origin's, injected into the page's MAIN world when a
  // frame commits (scripting + webNavigation + site access).
  {
    const minVersion = isFirefox ? 128 : 111;
    const versionOk = v !== null && v >= minVersion;
    const name = 'Scriptlets (page-context scripts)';
    const g =
      gated(await perm('scripting'), has(api, 'scripting'), 'Requested with scriptlets.') ??
      gated(await perm('webNavigation'), has(api, 'webNavigation'), 'Requested with scriptlets.');
    entries.push(
      g
        ? entry('scripting.mainWorld', name, g.level, g.detail)
        : !versionOk
          ? entry(
              'scripting.mainWorld',
              name,
              'unknown',
              `Needs world: 'MAIN' (v${minVersion}+); browser version could not be confirmed.`,
            )
          : hostAccess.allSites
            ? entry('scripting.mainWorld', name, 'full', "Runs on every site, in the page's own context.")
            : entry(
                'scripting.mainWorld',
                name,
                'needs-permission',
                hostAccess.origins.length > 0
                  ? 'Runs only on the sites NoAd has access to.'
                  : 'Needs site access: grant all-sites access to run scriptlets.',
              ),
    );
  }

  // userScripts: scriptlets registered ahead of navigation, run at document start.
  {
    const name = 'Scriptlets at document start (userScripts)';
    const minVersion = isFirefox ? 136 : 120;
    const state = await perm('userScripts');
    // Chromium hides the namespace until the user allows user scripts, and some
    // Chromium browsers show it before calls work: a call is the only proof.
    const available = await (async (): Promise<boolean> => {
      try {
        const us = (api as unknown as { userScripts?: { getScripts?: () => Promise<unknown> } }).userScripts;
        if (typeof us?.getScripts !== 'function') return false;
        await us.getScripts();
        return true;
      } catch {
        return false;
      }
    })();
    const fallback =
      'Until then, scriptlets are injected when a page commits and can miss its first scripts.';
    entries.push(
      state === 'not-declared'
        ? entry('userScripts', name, 'not-requested', 'Not requested by this build.')
        : v !== null && v < minVersion
          ? entry('userScripts', name, 'unsupported', `Needs version ${minVersion} or later. ${fallback}`)
          : state === 'optional-not-granted'
            ? entry('userScripts', name, 'needs-permission', `Grant the user scripts permission. ${fallback}`)
            : available
              ? entry('userScripts', name, 'full', "Scriptlets run before the page's own scripts.")
              : entry(
                  'userScripts',
                  name,
                  'needs-permission',
                  `Turn on "Allow User Scripts" on NoAd's details page in the browser's extension settings. ${fallback}`,
                ),
    );
  }

  // Request logger
  {
    const name = 'Request logger';
    if (target !== 'chromium') {
      entries.push(
        entry(
          'logger',
          name,
          'full',
          "Every request passes NoAd's engine: the logger shows the rule that decided.",
        ),
      );
    } else {
      const state = await perm('webRequest');
      const exact = has(api.declarativeNetRequest, 'onRuleMatchedDebug');
      const attribution = exact
        ? "Rules come from Chromium's rule-match reports (unpacked install)."
        : 'Packed install: blocks are shown without the rule.';
      entries.push(
        state === 'granted' && has(api, 'webRequest')
          ? entry(
              'logger',
              name,
              exact ? 'full' : 'partial',
              `Observes requests (never changes them). ${attribution}`,
            )
          : state === 'optional-not-granted'
            ? entry(
                'logger',
                name,
                'needs-permission',
                'Allow NoAd to observe requests: the Logger section asks.',
              )
            : entry('logger', name, 'not-requested', 'Not requested by this build.'),
      );
    }
  }

  // Site permission audit
  if (isFirefox) {
    entries.push(
      entry(
        'contentSettings',
        'Site permission settings',
        'unsupported',
        "Firefox has no contentSettings API. NoAd checks the current site's permissions with the page's Permissions API instead (Dashboard → Security).",
      ),
    );
  } else {
    const g = gated(
      await perm('contentSettings'),
      has(api, 'contentSettings'),
      "Not needed: NoAd checks the current site's permissions with the page's Permissions API instead (Dashboard → Security).",
    );
    entries.push(
      g
        ? entry('contentSettings', 'Site permission settings', g.level, g.detail)
        : entry(
            'contentSettings',
            'Site permission settings',
            'full',
            'Per-site camera/mic/location/notification settings readable.',
          ),
    );
  }

  for (const [id, label, phase] of [
    ['privacy', 'Browser privacy settings (WebRTC, cookies)', 'Dashboard → Privacy'],
    ['downloads', 'Download checks', 'Dashboard → Security'],
    ['notifications', 'Notifications', 'Phase 8'],
  ] as const) {
    const g = gated(await perm(id), has(api, id), `Requested with this feature (${phase}).`);
    entries.push(g ? entry(id, label, g.level, g.detail) : entry(id, label, 'full', 'Available.'));
  }

  // Host access
  entries.push(
    hostAccess.allSites
      ? entry('hostAccess', 'Site access', 'full', 'Granted for all sites.')
      : hostAccess.origins.length > 0
        ? entry(
            'hostAccess',
            'Site access',
            'partial',
            `Granted for ${hostAccess.origins.length} site pattern(s).`,
          )
        : entry(
            'hostAccess',
            'Site access',
            'needs-permission',
            isFirefox
              ? 'Not granted. On Firefox, network blocking needs site access.'
              : 'Not granted. Network blocking works without it; cosmetic filtering and the logger need it.',
          ),
  );

  return {
    generatedAt: (opts.now ?? Date.now)(),
    target,
    extensionVersion: manifest.version,
    browser,
    dnrLimits,
    hostAccess,
    entries,
  };
}
