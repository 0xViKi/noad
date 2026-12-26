import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@noad/shared-types';
import { PRESETS, presetOf, setupChanges, setupValues } from './setup-presets.ts';

describe('setup presets', () => {
  it('a new installation has the Recommended set', () => {
    expect(setupValues(defaultConfig())).toEqual(PRESETS.recommended);
    expect(presetOf(setupValues(defaultConfig()))).toBe('recommended');
  });

  it('knows Maximum, and calls anything else My choice', () => {
    expect(presetOf(PRESETS.maximum)).toBe('maximum');
    expect(presetOf({ ...PRESETS.maximum, https: false })).toBe('custom');
  });

  it('a line with several guards is on only when all are', () => {
    const c = defaultConfig();
    c.privacy.fingerprintGuard = true;
    expect(setupValues(c).fingerprint).toBe(false);
    c.privacy.fingerprintStrong = true;
    expect(setupValues(c).fingerprint).toBe(true);
    c.lists.disabled = [];
    expect(setupValues(c)).toMatchObject({ hagezi: true, recorders: 'block' });
  });

  it('writes only what a change names', () => {
    expect(setupChanges({ https: true })).toEqual({ privacy: { httpsUpgrade: true } });
    expect(setupChanges(PRESETS.maximum)).toEqual({
      mode: 'strong',
      hagezi: true,
      privacy: {
        sessionRecorders: 'block',
        scamGuard: true,
        clipboardGuard: true,
        passwordWarning: true,
        fingerprintGuard: true,
        fingerprintStrong: true,
        httpsUpgrade: true,
        blockNotificationPrompts: true,
      },
    });
  });
});
