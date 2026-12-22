import type { ExtensionApi } from '@noad/browser-adapters';
import { defaultConfig } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { HTTPS_RULE_ID, HttpsUpgrade, UPGRADE_REGEX } from './https-upgrade.ts';

type Listener = (d: { tabId: number; frameId: number; url: string; error?: string }) => void;

function setup() {
  const data = new Map<string, unknown>();
  const session = new Map<number, unknown>();
  const on: Record<string, Listener[]> = { before: [], commit: [], error: [] };
  const updated: { tabId: number; url: string }[] = [];
  const ev = (k: string) => ({ addListener: (f: Listener) => on[k]?.push(f) });
  const api = {
    storage: {
      local: {
        get: (k: string) => Promise.resolve(data.has(k) ? { [k]: data.get(k) } : {}),
        set: (o: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(o)) data.set(k, v);
          return Promise.resolve();
        },
        remove: (k: string) => {
          data.delete(k);
          return Promise.resolve();
        },
      },
    },
    permissions: { contains: () => Promise.resolve(true) },
    declarativeNetRequest: {
      updateSessionRules: (o: { addRules?: { id: number }[]; removeRuleIds?: number[] }) => {
        for (const id of o.removeRuleIds ?? []) session.delete(id);
        for (const r of o.addRules ?? []) session.set(r.id, r);
        return Promise.resolve();
      },
    },
    webNavigation: {
      onBeforeNavigate: ev('before'),
      onCommitted: ev('commit'),
      onErrorOccurred: ev('error'),
    },
    tabs: {
      update: (tabId: number, p: { url: string }) => {
        updated.push({ tabId, ...p });
        return Promise.resolve();
      },
    },
  } as unknown as ExtensionApi;
  const config = defaultConfig();
  const fell: string[] = [];
  const h = new HttpsUpgrade({ api, config: () => Promise.resolve(config), onFallback: (s) => fell.push(s) });
  h.start();
  const fire = (k: string, d: Parameters<Listener>[0]) => on[k]?.forEach((f) => f(d));
  return { h, config, session, fire, updated, fell };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('HTTPS upgrade', () => {
  it('upgrades public host names only', () => {
    const re = new RegExp(UPGRADE_REGEX, 'i');
    for (const u of ['http://example.com/', 'http://www.example.co.uk:8080/a?b', 'http://a-b.example.org']) {
      expect(re.test(u), u).toBe(true);
    }
    for (const u of [
      'https://example.com/',
      'http://localhost:3000/',
      'http://192.168.1.1/',
      'http://[::1]/',
      'http://router/',
      'http://10.0.0.1:8080/x',
    ]) {
      expect(re.test(u), u).toBe(false);
    }
  });

  it('adds the rule only when on, and removes it when off', async () => {
    const { h, config, session } = setup();
    await h.sync();
    expect(session.has(HTTPS_RULE_ID)).toBe(false);
    config.privacy.httpsUpgrade = true;
    await h.sync();
    expect(session.get(HTTPS_RULE_ID)).toMatchObject({
      action: { type: 'upgradeScheme' },
      condition: { resourceTypes: ['main_frame'] },
    });
    expect((await h.view()).active).toBe(true);
    config.protection.enabled = false;
    await h.sync();
    expect(session.has(HTTPS_RULE_ID)).toBe(false);
  });

  it('falls back to http for a site whose https page fails, and can try again', async () => {
    const { h, config, session, fire, updated, fell } = setup();
    config.privacy.httpsUpgrade = true;
    await h.sync();
    fire('before', { tabId: 4, frameId: 0, url: 'http://www.old.example/page' });
    fire('error', {
      tabId: 4,
      frameId: 0,
      url: 'https://www.old.example/page',
      error: 'net::ERR_SSL_PROTOCOL_ERROR',
    });
    await settle();
    await h.view();
    await settle();
    expect(fell).toEqual(['old.example']);
    expect(updated).toEqual([{ tabId: 4, url: 'http://www.old.example/page' }]);
    expect(
      (session.get(HTTPS_RULE_ID) as { condition: { excludedRequestDomains: string[] } }).condition
        .excludedRequestDomains,
    ).toContain('old.example');
    // A user stop (aborted) or a block is not a failure of https.
    fire('before', { tabId: 5, frameId: 0, url: 'http://new.example/' });
    fire('error', { tabId: 5, frameId: 0, url: 'https://new.example/', error: 'net::ERR_ABORTED' });
    await settle();
    expect((await h.view()).fallbacks).toEqual(['old.example']);
    expect((await h.clear()).fallbacks).toEqual([]);
  });
});
