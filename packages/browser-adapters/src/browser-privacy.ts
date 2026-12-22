/**
 * The browser's own privacy settings (the `privacy` API, an optional
 * permission). NoAd stores none of them: the browser keeps the value, and
 * another extension or an administrator's policy may control it, which the
 * browser reports as `levelOfControl`.
 */
import type {
  BrowserPrivacyId,
  BrowserPrivacySetting,
  BrowserPrivacyValue,
  LevelOfControl,
} from '@noad/shared-types';
import type { ExtensionApi } from './api.ts';

interface BrowserSetting {
  get(details: Record<string, never>): Promise<{ value: unknown; levelOfControl: LevelOfControl }>;
  set(details: { value: unknown }): Promise<unknown>;
  clear(details: Record<string, never>): Promise<unknown>;
}

interface Definition {
  id: BrowserPrivacyId;
  label: string;
  detail: string;
  path: readonly [string, string];
  /** Choices; boolean settings have none. */
  choices?: readonly { value: string; label: string }[];
  /** The more private value (what "Use the private setting" sets). */
  privateValue: BrowserPrivacyValue;
  /** Reads a value the API returns as an object (Firefox cookieConfig). */
  read?: (raw: unknown) => BrowserPrivacyValue | null;
  write?: (v: BrowserPrivacyValue) => unknown;
}

const DEFINITIONS: readonly Definition[] = [
  {
    id: 'webrtc',
    label: 'WebRTC IP handling',
    detail:
      'Which network addresses video calls and other WebRTC connections may reveal. "Public address only" hides your local addresses; calls keep working. A mitigation, not a guarantee: a VPN that leaks is not fixed by this.',
    path: ['network', 'webRTCIPHandlingPolicy'],
    choices: [
      { value: 'default', label: 'Browser default (all addresses)' },
      { value: 'default_public_and_private_interfaces', label: 'Public and private interfaces' },
      { value: 'default_public_interface_only', label: 'Public address only' },
      { value: 'disable_non_proxied_udp', label: 'Only through a proxy (may break calls)' },
    ],
    privateValue: 'default_public_interface_only',
  },
  {
    id: 'httpsOnly',
    label: 'HTTPS-Only Mode',
    detail:
      'Firefox: load every site over an encrypted connection, and ask before a site that has none. NoAd’s own HTTPS upgrade (Privacy → HTTPS upgrade) falls back to http without asking.',
    path: ['network', 'httpsOnlyMode'],
    choices: [
      { value: 'never', label: 'Off' },
      { value: 'private_browsing', label: 'In private windows only' },
      { value: 'always', label: 'In all windows' },
    ],
    privateValue: 'always',
  },
  {
    id: 'thirdPartyCookies',
    label: 'Third-party cookies',
    detail: 'Cookies of other sites embedded in a page. Turning them off can break sign-in on some sites.',
    path: ['websites', 'thirdPartyCookiesAllowed'],
    privateValue: false,
  },
  {
    id: 'cookieBehavior',
    label: 'Cookie policy',
    detail: 'Firefox: which cookies sites may set. Total Cookie Protection keeps each site’s cookies apart.',
    path: ['websites', 'cookieConfig'],
    choices: [
      { value: 'reject_trackers_and_partition_foreign', label: 'Total Cookie Protection' },
      { value: 'reject_trackers', label: 'Block tracking cookies' },
      { value: 'reject_third_party', label: 'Block all third-party cookies (may break sites)' },
      { value: 'allow_visited', label: 'Third-party cookies from visited sites only' },
      { value: 'allow_all', label: 'Allow all cookies' },
    ],
    privateValue: 'reject_trackers_and_partition_foreign',
    read: (raw) => {
      const b = (raw as { behavior?: unknown } | null)?.behavior;
      return typeof b === 'string' ? b : null;
    },
    write: (v) => ({ behavior: v }),
  },
  {
    id: 'hyperlinkAuditing',
    label: 'Link-click pings',
    detail: 'Lets pages send a "ping" to a tracker when you click a link (<a ping>).',
    path: ['websites', 'hyperlinkAuditingEnabled'],
    privateValue: false,
  },
  {
    id: 'networkPrediction',
    label: 'Preloading and DNS prefetch',
    detail:
      'The browser connects to links it predicts you will open. Faster, but sites see connections you never made.',
    path: ['network', 'networkPredictionEnabled'],
    privateValue: false,
  },
  {
    id: 'topics',
    label: 'Ad topics (Topics API)',
    detail: 'Chrome: lets sites ask for interest topics the browser works out from your history, for ads.',
    path: ['websites', 'topicsEnabled'],
    privateValue: false,
  },
  {
    id: 'protectedAudience',
    label: 'Site-suggested ads (Protected Audience)',
    detail: 'Chrome: lets sites you visit add you to ad audiences used on other sites.',
    path: ['websites', 'fledgeEnabled'],
    privateValue: false,
  },
  {
    id: 'adMeasurement',
    label: 'Ad measurement',
    detail: 'Chrome: lets sites and advertisers measure ad performance through the browser.',
    path: ['websites', 'adMeasurementEnabled'],
    privateValue: false,
  },
  {
    id: 'trackingProtection',
    label: 'Firefox tracking protection',
    detail: 'Firefox’s own tracker blocking. It works alongside NoAd.',
    path: ['websites', 'trackingProtectionMode'],
    choices: [
      { value: 'always', label: 'Always' },
      { value: 'private_browsing', label: 'Private windows only' },
      { value: 'never', label: 'Never' },
    ],
    privateValue: 'always',
  },
  {
    id: 'resistFingerprinting',
    label: 'Resist fingerprinting',
    detail:
      'Firefox reports common values for many device details (time zone, screen, fonts). Strong, but it changes how some sites look and work.',
    path: ['websites', 'resistFingerprinting'],
    privateValue: true,
  },
];

function settingOf(api: ExtensionApi, def: Definition): BrowserSetting | null {
  const ns = (api.privacy as Record<string, Record<string, unknown> | undefined> | undefined)?.[def.path[0]];
  const s = ns?.[def.path[1]] as Partial<BrowserSetting> | undefined;
  return s?.get && s.set && s.clear ? (s as BrowserSetting) : null;
}

function valueOf(def: Definition, raw: unknown): BrowserPrivacyValue | null {
  if (def.read) return def.read(raw);
  if (def.choices) return typeof raw === 'string' ? raw : null;
  return typeof raw === 'boolean' ? raw : null;
}

/** Every privacy setting this browser offers, with its current value. Empty without the permission. */
export async function readBrowserPrivacy(api: ExtensionApi): Promise<BrowserPrivacySetting[]> {
  const out: BrowserPrivacySetting[] = [];
  for (const def of DEFINITIONS) {
    const s = settingOf(api, def);
    if (s === null) continue;
    try {
      const { value, levelOfControl } = await s.get({});
      const v = valueOf(def, value);
      if (v === null) continue;
      out.push({
        id: def.id,
        label: def.label,
        detail: def.detail,
        value: v,
        privateValue: def.privateValue,
        choices: def.choices ? [...def.choices] : null,
        levelOfControl,
      });
    } catch {
      // The browser lists the setting but cannot read it (unsupported here): leave it out.
    }
  }
  return out;
}

/** Sets a browser privacy setting, or gives control back to the browser (`null`). */
export async function writeBrowserPrivacy(
  api: ExtensionApi,
  id: BrowserPrivacyId,
  value: BrowserPrivacyValue | null,
): Promise<void> {
  const def = DEFINITIONS.find((d) => d.id === id);
  const s = def ? settingOf(api, def) : null;
  if (!def || !s) throw new Error('This browser does not offer that setting, or NoAd may not change it.');
  if (value === null) {
    await s.clear({});
    return;
  }
  if (def.choices ? !def.choices.some((c) => c.value === value) : typeof value !== 'boolean') {
    throw new Error('Not a value this setting accepts.');
  }
  const { levelOfControl } = await s.get({});
  if (levelOfControl === 'not_controllable' || levelOfControl === 'controlled_by_other_extensions') {
    throw new Error(
      levelOfControl === 'not_controllable'
        ? 'Your browser or an administrator policy controls this setting.'
        : 'Another extension controls this setting.',
    );
  }
  await s.set({ value: def.write ? def.write(value) : value });
}
