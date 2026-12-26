/**
 * Manifest generator. One manifest per build target; every permission is
 * listed with its justification in docs/PERMISSIONS.md. Keep this file free
 * of package imports (relative imports only): it is executed directly by Node
 * during the build.
 */
import {
  DEFAULT_SELECTION,
  CATALOG,
  GENERATED_LISTS,
  hasRedirectRuleset,
  redirectRulesetId,
  rulesetIdsForMode,
} from '../../packages/catalog/src/index.ts';
import { BRAND } from '../../packages/shared-types/src/brand.ts';
import { DEFAULT_MODE } from '../../packages/shared-types/src/config.ts';
import type { BuildTarget } from '../../packages/shared-types/src/capabilities.ts';

export type Target = BuildTarget;
export const TARGETS: readonly Target[] = ['chromium', 'chromium-full', 'firefox'];

export const MIN_CHROMIUM_VERSION = '128';
export const MIN_FIREFOX_VERSION = '128.0';
export const GECKO_ID = 'noad@noad-extension';

/** Permissions per target. Each must be justified in docs/PERMISSIONS.md. */
export const PERMISSIONS: Readonly<Record<Target, readonly string[]>> = {
  chromium: [
    'storage',
    'activeTab',
    'alarms',
    'scripting',
    'webNavigation',
    // Scriptlets at document start; usable only once the user turns on
    // "Allow User Scripts" for NoAd.
    'userScripts',
    'declarativeNetRequest',
    'declarativeNetRequestFeedback',
  ],
  'chromium-full': [
    'storage',
    'activeTab',
    'alarms',
    'scripting',
    'webNavigation',
    'userScripts',
    'webRequest',
    'webRequestBlocking',
    'declarativeNetRequest',
    'declarativeNetRequestFeedback',
  ],
  firefox: [
    'storage',
    'activeTab',
    'alarms',
    'scripting',
    'webNavigation',
    'webRequest',
    'webRequestBlocking',
    // HTML filtering (filterResponseData), Firefox MV3.
    'webRequestFilterResponse',
    'dns',
  ],
};
export const OPTIONAL_HOST_PERMISSIONS = ['<all_urls>'] as const;

/**
 * Hosts the bundled lists are downloaded from (list updates). Derived from the
 * catalogue so a new list host cannot be added without showing up here.
 */
export function listHostPermissions(): string[] {
  return [...new Set(CATALOG.map((e) => `${new URL(e.url).origin}/*`))].sort();
}

/** Static rulesets declared by the Chromium builds; the default mode's are enabled at install, opt-in lists apart. */
export function ruleResources(): { id: string; enabled: boolean; path: string }[] {
  const enabled = new Set(
    rulesetIdsForMode(DEFAULT_MODE).filter((id) => !DEFAULT_SELECTION.disabled.includes(id)),
  );
  const lists = [...CATALOG.map((e) => e.id), ...GENERATED_LISTS.map((g) => g.id)].map((id) => ({
    id,
    enabled: enabled.has(id),
    path: `rulesets/${id}.json`,
  }));
  // Off until NoAd has all-sites access (the background turns them on).
  const redirects = [...CATALOG.map((e) => e.id), ...GENERATED_LISTS.map((g) => g.id)]
    .filter(hasRedirectRuleset)
    .map((id) => ({
      id: redirectRulesetId(id),
      enabled: false,
      path: `rulesets/${redirectRulesetId(id)}.json`,
    }));
  return [...lists, ...redirects];
}

const ICONS = { '16': 'icons/16.png', '32': 'icons/32.png', '48': 'icons/48.png', '128': 'icons/128.png' };

export function buildManifest(target: Target, version: string): Record<string, unknown> {
  const common = {
    manifest_version: 3,
    name: `${BRAND.name} · ${BRAND.fullName}`,
    short_name: BRAND.name,
    version,
    description: `${BRAND.tagline} Ad blocking, privacy, security and control. Local-first, no telemetry.`,
    icons: ICONS,
    action: { default_popup: 'popup.html', default_title: BRAND.name, default_icon: ICONS },
    permissions: [...PERMISSIONS[target]],
    // Runs only where NoAd has host access (all sites once granted at onboarding).
    content_scripts: [
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['content.js'],
        run_at: 'document_start',
        all_frames: true,
      },
      // Blank and srcdoc frames (some video players): only the last click, for the pop-up guard.
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['blank-frame.js'],
        run_at: 'document_start',
        all_frames: true,
        match_about_blank: true,
        match_origin_as_fallback: true,
      },
    ],
    // Redirect resources (uBlock Origin's stand-ins for blocked scripts, images, media).
    web_accessible_resources: [
      {
        resources: ['war/*'],
        matches: ['<all_urls>'],
        // Chromium: a per-session address, so pages cannot probe for NoAd.
        ...(target === 'firefox' ? {} : { use_dynamic_url: true }),
      },
      {
        // NoAd's blocked page: webRequest may redirect a blocked page only to a web-accessible one.
        // skip.html: where a tracking redirect is sent ($urlskip, Chromium DNR).
        resources: ['blocked.html', 'skip.html'],
        matches: ['<all_urls>'],
        ...(target === 'firefox' ? {} : { use_dynamic_url: true }),
      },
    ],
    // Keyboard shortcuts (changeable in the browser's shortcut settings); a shortcut also grants activeTab.
    // Chromium accepts suggested keys for at most four commands; the others start without one.
    // Chromium refuses some Alt+Shift keys outright (R, P and N among them), so these were checked.
    commands: {
      'toggle-reader': {
        suggested_key: { default: 'Alt+Shift+M' },
        description: 'Open or close Reader view',
      },
      'open-dashboard': { suggested_key: { default: 'Alt+Shift+D' }, description: 'Open the NoAd dashboard' },
      'pause-site': {
        suggested_key: { default: 'Alt+Shift+O' },
        description: 'Pause or resume NoAd on this site',
      },
      'start-picker': {
        suggested_key: { default: 'Alt+Shift+E' },
        description: 'Banish: hide an element for good',
      },
      'open-logger': { description: 'Open the request logger' },
      'toggle-protection': { description: 'Turn NoAd on or off everywhere' },
    },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
  };
  const options =
    target === 'firefox'
      ? { options_ui: { page: 'dashboard.html', open_in_tab: true } }
      : { options_page: 'dashboard.html' };
  if (target === 'chromium') {
    return {
      ...common,
      ...options,
      host_permissions: listHostPermissions(),
      optional_host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
      // The request logger observes requests (never blocks them); asked for when the logger is first opened.
      // Privacy: the browser's own privacy settings, asked for in Dashboard → Privacy.
      // Downloads: download checks, asked for in Dashboard → Security.
      // Notifications: security warnings and list failures, asked for in Dashboard → Settings.
      optional_permissions: [
        'webRequest',
        'privacy',
        'downloads',
        'notifications',
        'browsingData',
        'management',
      ],
      minimum_chrome_version: MIN_CHROMIUM_VERSION,
      background: { service_worker: 'background.js' },
      declarative_net_request: { rule_resources: ruleResources() },
    };
  }
  if (target === 'chromium-full') {
    // Installed by enterprise policy (ADR-0012), which grants host access up front.
    return {
      ...common,
      ...options,
      name: `${BRAND.name} Full · ${BRAND.fullName}`,
      host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
      optional_permissions: ['privacy', 'downloads', 'notifications', 'browsingData', 'management'],
      minimum_chrome_version: MIN_CHROMIUM_VERSION,
      background: { service_worker: 'background.js' },
      // Always-on backstop next to the full engine (ADR-0012).
      declarative_net_request: { rule_resources: ruleResources() },
    };
  }
  return {
    ...common,
    ...options,
    host_permissions: listHostPermissions(),
    optional_host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
    // Firefox offers userScripts only as an optional permission (scriptlets at document start).
    optional_permissions: ['userScripts', 'privacy', 'downloads', 'notifications', 'management'],
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: GECKO_ID,
        strict_min_version: MIN_FIREFOX_VERSION,
        // NoAd collects and transmits no user data (docs/PRIVACY.md).
        data_collection_permissions: { required: ['none'] },
      },
    },
  };
}
