import type { ExtensionApi } from '@noad/browser-adapters';
import { defaultConfig, type Config } from '@noad/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForgetService } from './forget.ts';

type Listener = (...a: never[]) => void;

function setup(opts: { granted?: boolean; firefox?: boolean; config?: Config } = {}) {
  const listeners: Record<string, Listener[]> = {};
  const on = (name: string) => ({
    addListener: (l: Listener) => (listeners[name] ??= []).push(l),
  });
  const remove = vi.fn(() => Promise.resolve());
  const session = new Map<string, unknown>();
  const api = {
    permissions: { contains: vi.fn(() => Promise.resolve(opts.granted ?? true)) },
    browsingData: { remove },
    storage: {
      session: {
        get: (k: string) => Promise.resolve({ [k]: session.get(k) }),
        set: (o: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(o)) session.set(k, structuredClone(v));
          return Promise.resolve();
        },
      },
    },
    tabs: { onRemoved: on('removed') },
    webNavigation: { onCommitted: on('committed') },
  } as unknown as ExtensionApi;
  const config = opts.config ?? defaultConfig();
  const onForgotten = vi.fn();
  const s = new ForgetService({
    api,
    firefox: opts.firefox ?? false,
    config: () => Promise.resolve(config),
    onForgotten,
    delayMs: 1000,
  });
  return { s, remove, config, onForgotten, session };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ForgetService', () => {
  it('forgets one site by its origins (Chromium) and refuses without permission', async () => {
    const { s, remove } = setup();
    await s.committed(1, 'https://shop.news.example/a');
    const r = await s.forget('www.news.example');
    expect(r.domain).toBe('news.example');
    const [filter, types] = remove.mock.calls[0] as unknown as [
      { origins: string[] },
      Record<string, boolean>,
    ];
    expect(filter.origins).toEqual(
      expect.arrayContaining([
        'https://shop.news.example',
        'https://news.example',
        'https://www.news.example',
      ]),
    );
    expect(types).toMatchObject({ cookies: true, localStorage: true, indexedDB: true });
    await expect(s.forget('not a site')).rejects.toThrow('Not a site name');
    await expect(setup({ granted: false }).s.forget('news.example')).rejects.toThrow('Allow NoAd');
  });

  it('Firefox: by host names', async () => {
    const { s, remove } = setup({ firefox: true });
    await s.forget('news.example');
    expect((remove.mock.calls[0] as unknown as [{ hostnames: string[] }])[0].hostnames).toContain(
      'news.example',
    );
  });

  it('forgets a site after its last tab closes, only when turned on, not when kept or reopened', async () => {
    const c = defaultConfig();
    c.privacy.forget = { onClose: true, keep: ['bank.example'] };
    const { s, remove, onForgotten } = setup({ config: c });
    await s.committed(1, 'https://a.news.example/');
    await s.committed(2, 'https://news.example/x');
    await s.closed(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(remove).not.toHaveBeenCalled(); // tab 2 still shows the site
    await s.committed(2, 'https://other.example/'); // left for another site
    await vi.advanceTimersByTimeAsync(2000);
    expect(remove).toHaveBeenCalledOnce();
    expect((remove.mock.calls[0] as unknown as [{ origins: string[] }])[0].origins).toContain(
      'https://a.news.example',
    );
    expect(onForgotten).toHaveBeenCalledWith(expect.objectContaining({ domain: 'news.example' }), true);

    // Kept site.
    await s.committed(3, 'https://login.bank.example/');
    await s.closed(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(remove).toHaveBeenCalledOnce();

    // Reopened within the delay.
    await s.closed(2);
    await vi.advanceTimersByTimeAsync(500);
    await s.committed(4, 'https://other.example/');
    await vi.advanceTimersByTimeAsync(2000);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('does nothing by itself when the setting is off', async () => {
    const { s, remove } = setup();
    await s.committed(1, 'https://news.example/');
    await s.closed(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps open tabs across a service-worker restart (session storage)', async () => {
    const c = defaultConfig();
    c.privacy.forget = { onClose: true, keep: [] };
    const first = setup({ config: c });
    await first.s.committed(1, 'https://news.example/');
    const again = new ForgetService({
      api: {
        permissions: { contains: () => Promise.resolve(true) },
        browsingData: { remove: first.remove },
        storage: {
          session: {
            get: (k: string) => Promise.resolve({ [k]: first.session.get(k) }),
            set: () => Promise.resolve(),
          },
        },
        tabs: {},
      } as unknown as ExtensionApi,
      firefox: false,
      config: () => Promise.resolve(c),
      delayMs: 1000,
    });
    await again.closed(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(first.remove).toHaveBeenCalledOnce();
  });
});
