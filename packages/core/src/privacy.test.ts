import { describe, expect, it, vi } from 'vitest';
import { memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { defaultConfig } from '@noad/shared-types';
import { ConfigRepository } from '@noad/storage';
import {
  GUARD_PREFIX,
  PrivacyService,
  guardRegistrations,
  pausedSitePatterns,
  type ContentScriptRegistration,
} from './privacy.ts';

function harness(opts: { allSites?: boolean; privacy?: boolean } = {}) {
  let registered: ContentScriptRegistration[] = [{ id: 'other-script' } as ContentScriptRegistration];
  const scripting = {
    registerContentScripts: vi.fn((s: ContentScriptRegistration[]) => {
      registered = [...registered, ...s];
      return Promise.resolve();
    }),
    unregisterContentScripts: vi.fn(({ ids }: { ids: string[] }) => {
      registered = registered.filter((r) => !ids.includes(r.id));
      return Promise.resolve();
    }),
    getRegisteredContentScripts: () => Promise.resolve(registered.map((r) => ({ id: r.id }))),
  };
  const api = createFakeApi({
    manifest: { optional_permissions: ['privacy'] },
    granted: {
      origins: opts.allSites === false ? [] : ['<all_urls>'],
      permissions: opts.privacy ? ['privacy'] : [],
    },
    extra: { scripting },
  });
  const config = new ConfigRepository(memoryStorageArea());
  const setListEnabled = vi.fn((id: string, enabled: boolean) =>
    config.updateLists((l) => ({
      ...l,
      disabled: enabled ? l.disabled.filter((x) => x !== id) : [...l.disabled, id],
    })),
  );
  const service = new PrivacyService({ api, config, setListEnabled });
  return { service, scripting, config, setListEnabled, registered: () => registered };
}

describe('page guards', () => {
  it('registers the guards that are on, in the page world, except on paused sites', () => {
    const c = defaultConfig();
    // On by default: the scam-page and clipboard guards.
    expect(guardRegistrations(c).map((r) => r.id)).toEqual([
      `${GUARD_PREFIX}scam`,
      `${GUARD_PREFIX}clipboard`,
      `${GUARD_PREFIX}copylinks`,
    ]);
    expect(guardRegistrations(c).at(-1)?.world).toBe('ISOLATED');
    c.privacy = { ...c.privacy, scamGuard: false, clipboardGuard: false, cleanCopiedLinks: false };
    expect(guardRegistrations(c)).toEqual([]);
    // The stronger fingerprint guard needs the basic one.
    c.privacy = { ...c.privacy, fingerprintStrong: true };
    expect(guardRegistrations(c)).toEqual([]);
    c.privacy = { ...c.privacy, blockNotificationPrompts: true, fingerprintGuard: true };
    c.protection.pausedSites = ['bank.example'];
    const regs = guardRegistrations(c);
    expect(regs.map((r) => [r.id, r.js, r.world, r.runAt, r.allFrames])).toEqual([
      [`${GUARD_PREFIX}notifications`, ['guards/notifications.js'], 'MAIN', 'document_start', true],
      [`${GUARD_PREFIX}fingerprint`, ['guards/fingerprint.js'], 'MAIN', 'document_start', true],
      [`${GUARD_PREFIX}fingerprint-plus`, ['guards/fingerprint-plus.js'], 'MAIN', 'document_start', true],
    ]);
    expect(regs[0]?.excludeMatches).toEqual(['*://bank.example/*', '*://*.bank.example/*']);
    c.protection.enabled = false;
    expect(guardRegistrations(c)).toEqual([]);
    expect(pausedSitePatterns(['[::1]', 'a.example'])).toEqual(['*://a.example/*', '*://*.a.example/*']);
  });

  it('keeps registrations in step with the settings, and leaves other scripts alone', async () => {
    const h = harness();
    let view = await h.service.update({
      fingerprintGuard: true,
      scamGuard: false,
      clipboardGuard: false,
      cleanCopiedLinks: false,
    });
    expect(view.guardStatus).toEqual({ state: 'active', error: null });
    expect(h.registered().map((r) => r.id)).toEqual(['other-script', `${GUARD_PREFIX}fingerprint`]);
    // Same settings again: nothing re-registered.
    await h.service.syncGuards();
    expect(h.scripting.registerContentScripts).toHaveBeenCalledTimes(1);
    view = await h.service.update({ fingerprintGuard: false });
    expect(view.guardStatus.state).toBe('off');
    expect(h.registered().map((r) => r.id)).toEqual(['other-script']);
  });

  it('says so, and registers nothing, without all-sites access', async () => {
    const h = harness({ allSites: false });
    const view = await h.service.update({ blockNotificationPrompts: true });
    expect(view.guards.blockNotificationPrompts).toBe(true);
    expect(view.guardStatus.state).toBe('needs-access');
    expect(h.scripting.registerContentScripts).not.toHaveBeenCalled();
  });
});

describe('privacy view', () => {
  it('turns URL cleaning off and on as a list', async () => {
    const h = harness();
    expect((await h.service.view()).urlCleaning).toBe(true);
    const off = await h.service.update({ urlCleaning: false });
    expect(h.setListEnabled).toHaveBeenCalledWith('noad-url-cleaning', false);
    expect(off.urlCleaning).toBe(false);
  });

  it('needs the privacy permission for browser settings', async () => {
    const h = harness();
    const view = await h.service.view();
    expect(view.permission).toBe('not-granted');
    expect(view.browser).toEqual([]);
    await expect(h.service.setBrowser('webrtc', 'default_public_interface_only')).rejects.toThrow(
      /permission/,
    );
  });
});
