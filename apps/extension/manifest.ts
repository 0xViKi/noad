/**
 * Manifest generator. One manifest per build target; every permission is
 * listed with its justification in docs/PERMISSIONS.md. Keep this file free
 * of package imports (relative imports only): it is executed directly by Node
 * during the build.
 */
import { BRAND } from '../../packages/shared-types/src/brand.ts';

export type Target = 'chromium' | 'firefox';

export const MIN_CHROMIUM_VERSION = '128';
export const MIN_FIREFOX_VERSION = '128.0';
export const GECKO_ID = 'noad@noad-extension';

/** Permissions requested by this build. Each must be justified in docs/PERMISSIONS.md. */
export const PERMISSIONS = ['storage', 'declarativeNetRequest'] as const;
export const OPTIONAL_HOST_PERMISSIONS = ['<all_urls>'] as const;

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
    permissions: [...PERMISSIONS],
    optional_host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
  };
  if (target === 'chromium') {
    return {
      ...common,
      minimum_chrome_version: MIN_CHROMIUM_VERSION,
      background: { service_worker: 'background.js' },
    };
  }
  return {
    ...common,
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
