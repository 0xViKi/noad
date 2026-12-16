/**
 * Manifest generator. One manifest per build target; every permission is
 * listed with its justification in docs/PERMISSIONS.md. Keep this file free
 * of package imports (relative imports only): it is executed directly by Node
 * during the build.
 */
import { CATALOG, AGGRESSIVE_RULES, rulesetIdsForMode } from '../../packages/catalog/src/index.ts';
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
    'declarativeNetRequest',
    'declarativeNetRequestFeedback',
  ],
  'chromium-full': [
    'storage',
    'activeTab',
    'alarms',
    'scripting',
    'webRequest',
    'webRequestBlocking',
    'declarativeNetRequest',
    'declarativeNetRequestFeedback',
  ],
  firefox: ['storage', 'activeTab', 'alarms', 'scripting', 'webRequest', 'webRequestBlocking'],
};
export const OPTIONAL_HOST_PERMISSIONS = ['<all_urls>'] as const;

/**
 * Hosts the bundled lists are downloaded from (list updates). Derived from the
 * catalogue so a new list host cannot be added without showing up here.
 */
export function listHostPermissions(): string[] {
  return [...new Set(CATALOG.map((e) => `${new URL(e.url).origin}/*`))].sort();
}

/** Static rulesets declared by the Chromium builds; the default mode's are enabled at install. */
export function ruleResources(): { id: string; enabled: boolean; path: string }[] {
  const enabled = new Set(rulesetIdsForMode(DEFAULT_MODE));
  return [...CATALOG.map((e) => e.id), AGGRESSIVE_RULES.id].map((id) => ({
    id,
    enabled: enabled.has(id),
    path: `rulesets/${id}.json`,
  }));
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
    ],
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
