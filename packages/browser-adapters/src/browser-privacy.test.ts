import { describe, expect, it } from 'vitest';
import type { LevelOfControl } from '@noad/shared-types';
import { readBrowserPrivacy, writeBrowserPrivacy } from './browser-privacy.ts';
import { createFakeApi } from './testing.ts';

function setting(value: unknown, levelOfControl: LevelOfControl = 'controllable_by_this_extension') {
  const s = {
    value,
    levelOfControl,
    sets: [] as unknown[],
    cleared: 0,
    get: () => Promise.resolve({ value: s.value, levelOfControl: s.levelOfControl }),
    set: ({ value: v }: { value: unknown }) => {
      s.sets.push(v);
      s.value = v;
      return Promise.resolve();
    },
    clear: () => {
      s.cleared++;
      return Promise.resolve();
    },
  };
  return s;
}

describe('browser privacy settings', () => {
  const firefoxLike = () => {
    const webrtc = setting('default');
    const cookies = setting({ behavior: 'reject_trackers', nonPersistentCookies: false });
    const rfp = setting(false, 'not_controllable');
    const pings = setting(true, 'controlled_by_other_extensions');
    const api = createFakeApi({
      extra: {
        privacy: {
          network: { webRTCIPHandlingPolicy: webrtc },
          websites: { cookieConfig: cookies, resistFingerprinting: rfp, hyperlinkAuditingEnabled: pings },
        },
      },
    });
    return { api, webrtc, cookies, rfp, pings };
  };

  it('reads only the settings the browser offers, with who controls them', async () => {
    const { api } = firefoxLike();
    const list = await readBrowserPrivacy(api);
    expect(list.map((s) => [s.id, s.value, s.levelOfControl])).toEqual([
      ['webrtc', 'default', 'controllable_by_this_extension'],
      ['cookieBehavior', 'reject_trackers', 'controllable_by_this_extension'],
      ['hyperlinkAuditing', true, 'controlled_by_other_extensions'],
      ['resistFingerprinting', false, 'not_controllable'],
    ]);
    expect(list[0]?.privateValue).toBe('default_public_interface_only');
    expect(await readBrowserPrivacy(createFakeApi())).toEqual([]);
  });

  it('sets values, maps the cookie policy object, and gives control back', async () => {
    const { api, webrtc, cookies } = firefoxLike();
    await writeBrowserPrivacy(api, 'webrtc', 'default_public_interface_only');
    expect(webrtc.sets).toEqual(['default_public_interface_only']);
    await writeBrowserPrivacy(api, 'cookieBehavior', 'reject_trackers_and_partition_foreign');
    expect(cookies.sets).toEqual([{ behavior: 'reject_trackers_and_partition_foreign' }]);
    await writeBrowserPrivacy(api, 'webrtc', null);
    expect(webrtc.cleared).toBe(1);
  });

  it('refuses values the setting does not take, and settings others control', async () => {
    const { api } = firefoxLike();
    await expect(writeBrowserPrivacy(api, 'webrtc', 'everything')).rejects.toThrow(/Not a value/);
    await expect(writeBrowserPrivacy(api, 'webrtc', true)).rejects.toThrow(/Not a value/);
    await expect(writeBrowserPrivacy(api, 'resistFingerprinting', true)).rejects.toThrow(/administrator/);
    await expect(writeBrowserPrivacy(api, 'hyperlinkAuditing', false)).rejects.toThrow(/Another extension/);
    await expect(writeBrowserPrivacy(api, 'topics', false)).rejects.toThrow(/does not offer/);
  });
});
