import type { ExtensionApi } from '@noad/browser-adapters';
import { CosmeticIndex, compileListCosmetics } from '@noad/cosmetic-engine';
import { describe, expect, it, vi } from 'vitest';
import { UrlSkipService } from './url-skip.ts';

const LIST = '||r.example/out?$urlskip=?u\n';

function setup(trusted = true, api: object = { tabs: {} }) {
  const index = new CosmeticIndex([compileListCosmetics('ubo-privacy', LIST, 'chromium')]);
  const allowDocument = vi.fn(() => Promise.resolve());
  const onSkipped = vi.fn();
  const t = { now: 0 };
  const s = new UrlSkipService({
    api: api as unknown as ExtensionApi,
    target: (url) => Promise.resolve(index.urlSkip(url, () => trusted)),
    allowDocument,
    onSkipped,
    now: () => t.now,
  });
  return { s, allowDocument, onSkipped, t };
}

describe('UrlSkipService (skip page)', () => {
  it("answers with the target of the tab's last page load", async () => {
    const { s, onSkipped } = setup();
    s.navigated(3, 'https://r.example/out?u=https%3A%2F%2Fa.example%2F');
    expect(await s.resolve(3)).toEqual({
      go: 'https://a.example/',
      original: 'https://r.example/out?u=https%3A%2F%2Fa.example%2F',
      skipped: true,
    });
    expect(onSkipped).toHaveBeenCalledOnce();
    // Used once: a second call has nothing.
    expect(await s.resolve(3)).toEqual({ go: null, original: null, skipped: false });
    expect(await s.resolve(undefined)).toEqual({ go: null, original: null, skipped: false });
  });

  it('without a target, lets the page load once, and stops a loop', async () => {
    const { s, allowDocument } = setup(false);
    s.navigated(4, 'https://r.example/out?u=https://a.example/');
    expect((await s.resolve(4)).go).toBe('https://r.example/out?u=https://a.example/');
    expect(allowDocument).toHaveBeenCalledWith(4, 'r.example');
    s.navigated(4, 'https://r.example/out?u=https://a.example/');
    expect(await s.resolve(4)).toEqual({
      go: null,
      original: 'https://r.example/out?u=https://a.example/',
      skipped: false,
    });
  });

  it('opens the target itself where the browser blocks the skip page (private window)', async () => {
    const page = 'chrome-extension://id/skip.html';
    let failed: (d: { tabId: number; frameId: number; url: string; error: string }) => void = () => undefined;
    const update = vi.fn(() => Promise.resolve());
    const { s } = setup(true, {
      // `use_dynamic_url`: getURL gives another host than the errors.
      runtime: { id: 'id', getURL: (p: string) => `chrome-extension://changes/${p}` },
      tabs: { update },
      webNavigation: { onErrorOccurred: { addListener: (f: typeof failed) => (failed = f) } },
    });
    s.start();
    const blocked = { tabId: 7, frameId: 0, url: page, error: 'net::ERR_BLOCKED_BY_CLIENT' };
    s.navigated(7, 'https://r.example/out?u=https://a.example/');
    // Closed, stopped, another page or a frame: nothing.
    failed({ ...blocked, error: 'net::ERR_ABORTED' });
    failed({ ...blocked, frameId: 2 });
    failed({ ...blocked, url: 'https://a.example/skip.html' });
    failed({ ...blocked, url: 'chrome-extension://other/skip.html' });
    await new Promise((r) => setTimeout(r));
    expect(update).not.toHaveBeenCalled();
    failed(blocked);
    await vi.waitFor(() => expect(update).toHaveBeenCalledWith(7, { url: 'https://a.example/' }));
    // Nothing is known about a second failure: the tab stays.
    failed(blocked);
    await new Promise((r) => setTimeout(r));
    expect(update).toHaveBeenCalledOnce();
  });

  it('forgets old page loads and ignores non-web addresses', async () => {
    const { s, t } = setup();
    s.navigated(5, 'https://r.example/out?u=https://a.example/');
    t.now = 31_000;
    expect((await s.resolve(5)).go).toBeNull();
    s.navigated(6, 'chrome://settings/');
    expect((await s.resolve(6)).original).toBeNull();
  });
});
