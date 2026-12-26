/**
 * The first setup's protection choices: two ready sets (Recommended, the
 * defaults, and Maximum) and "My choice" for anything else.
 */
import type { Config, PrivacyPatch, ProtectionMode } from '@noad/shared-types';
import { HAGEZI_PRO_LIST_ID, SESSION_RECORDER_LIST_ID } from '@noad/shared-types';

export interface SetupValues {
  mode: ProtectionMode;
  /** HaGeZi Multi PRO. */
  hagezi: boolean;
  recorders: 'off' | 'warn' | 'block';
  /** Scam-page, clipboard and password guards. */
  guards: boolean;
  /** The fingerprint guard and its stronger part. */
  fingerprint: boolean;
  https: boolean;
  /** Block notification prompts. */
  notifications: boolean;
}

export const PRESETS = {
  recommended: {
    mode: 'medium',
    hagezi: false,
    recorders: 'warn',
    guards: true,
    fingerprint: false,
    https: false,
    notifications: false,
  },
  maximum: {
    mode: 'strong',
    hagezi: true,
    recorders: 'block',
    guards: true,
    fingerprint: true,
    https: true,
    notifications: true,
  },
} as const satisfies Record<string, SetupValues>;
export type PresetId = keyof typeof PRESETS | 'custom';

/** The values now in force. A line with several guards is on only when all of them are. */
export function setupValues(config: Config): SetupValues {
  const p = config.privacy;
  const listOn = (id: string) => !config.lists.disabled.includes(id);
  return {
    mode: config.protection.mode,
    hagezi: listOn(HAGEZI_PRO_LIST_ID),
    recorders: listOn(SESSION_RECORDER_LIST_ID)
      ? 'block'
      : p.sessionRecorders === 'block'
        ? 'warn'
        : p.sessionRecorders,
    guards: p.scamGuard && p.clipboardGuard && p.passwordWarning,
    fingerprint: p.fingerprintGuard && p.fingerprintStrong,
    https: p.httpsUpgrade,
    notifications: p.blockNotificationPrompts,
  };
}

const KEYS = Object.keys(PRESETS.recommended) as (keyof SetupValues)[];

/** The ready set these values are, or `custom`. */
export function presetOf(v: SetupValues): PresetId {
  for (const id of ['recommended', 'maximum'] as const)
    if (KEYS.every((k) => PRESETS[id][k] === v[k])) return id;
  return 'custom';
}

/** The settings to write for a change (only what the change names). */
export function setupChanges(patch: Partial<SetupValues>): {
  mode?: ProtectionMode;
  hagezi?: boolean;
  privacy: PrivacyPatch;
} {
  return {
    ...(patch.mode === undefined ? {} : { mode: patch.mode }),
    ...(patch.hagezi === undefined ? {} : { hagezi: patch.hagezi }),
    privacy: {
      ...(patch.recorders === undefined ? {} : { sessionRecorders: patch.recorders }),
      ...(patch.guards === undefined
        ? {}
        : { scamGuard: patch.guards, clipboardGuard: patch.guards, passwordWarning: patch.guards }),
      ...(patch.fingerprint === undefined
        ? {}
        : { fingerprintGuard: patch.fingerprint, fingerprintStrong: patch.fingerprint }),
      ...(patch.https === undefined ? {} : { httpsUpgrade: patch.https }),
      ...(patch.notifications === undefined ? {} : { blockNotificationPrompts: patch.notifications }),
    },
  };
}
