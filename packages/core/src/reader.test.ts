import { memoryStorageArea } from '@noad/browser-adapters';
import { createFakeApi } from '@noad/browser-adapters/testing';
import { defaultConfig } from '@noad/shared-types';
import { ConfigRepository } from '@noad/storage';
import { describe, expect, it, vi } from 'vitest';
import { ReaderService, readerPrefsFor, webHost } from './reader.ts';

function harness(url = 'https://news.example/story') {
  const calls: { files?: string[]; func?: { name: string }; args?: unknown[] }[] = [];
  let injected = false;
  const fonts = new Set<string>();
  const scripting = {
    executeScript: vi.fn((d: { files?: string[]; func?: { name: string }; args?: unknown[] }) => {
      calls.push(d);
      for (const f of d.files ?? []) {
        if (f === 'reader.js') injected = true;
        else fonts.add(/reader-fonts\/(\w+)\.js/.exec(f)![1]!);
      }
      if (d.func?.name === 'probeReader')
        return Promise.resolve([{ result: { reader: injected, fonts: [...fonts] } }]);
      if (d.func?.name === 'runInPage')
        return Promise.resolve([
          {
            result: {
              active: true,
              title: 'T',
              words: 9,
              ms: 4,
              source: 'readability',
              error: null,
              prefs: (d.args?.[0] as { prefs: unknown }).prefs,
            },
          },
        ]);
      return Promise.resolve([{ result: null }]);
    }),
  };
  const api = createFakeApi({ extra: { scripting } });
  api.tabs.get = () => Promise.resolve({ id: 7, url });
  const config = new ConfigRepository(memoryStorageArea());
  return { service: new ReaderService({ api, config }), calls, config };
}

const ctx = (tabUrl: string, frameId = 0) => ({
  sender: 'content-script' as const,
  tabId: 7,
  frameId,
  url: tabUrl,
  tabUrl,
});

describe('ReaderService', () => {
  it('injects the page script once and passes the site preferences', async () => {
    const h = harness();
    await h.config.updateReaderSite('news.example', { prefs: { theme: 'sepia' }, selector: 'main article' });
    const first = await h.service.run(7);
    expect(first.active).toBe(true);
    expect(h.calls.filter((c) => c.files).length).toBe(1);
    const cfg = h.calls.find((c) => c.func?.name === 'runInPage')!.args![0];
    expect(cfg).toMatchObject({
      action: 'toggle',
      host: 'news.example',
      siteOnly: true,
      selector: 'main article',
      prefs: { theme: 'sepia', fontSize: 19 },
    });
    await h.service.run(7);
    expect(h.calls.filter((c) => c.files).length).toBe(1);
  });

  it('injects the fonts for the preferences before the page script, once', async () => {
    const h = harness();
    await h.config.updateReaderDefaults({ theme: 'cyberpunk', fontFamily: 'sans' });
    await h.service.run(7);
    expect(h.calls.find((c) => c.files)!.files).toEqual([
      'reader-fonts/sans.js',
      'reader-fonts/display.js',
      'reader.js',
    ]);
    await h.config.updateReaderDefaults({ theme: 'dark', fontFamily: 'system' });
    await h.service.run(7);
    expect(h.calls.filter((c) => c.files).length).toBe(1);
  });

  it('injects requested fonts into the sender top frame only', async () => {
    const h = harness();
    await expect(h.service.fonts(ctx('https://news.example/a', 2), ['serif'])).rejects.toThrow(/top frame/);
    expect(await h.service.fonts(ctx('https://news.example/a'), ['mono', 'mono'])).toEqual({ injected: 1 });
    expect(h.calls.at(-1)).toMatchObject({
      target: { tabId: 7, frameIds: [0] },
      files: ['reader-fonts/mono.js'],
    });
  });

  it('refuses pages that are not on the web', async () => {
    const h = harness('chrome://settings/');
    await expect(h.service.run(7)).rejects.toThrow(/http and https/);
    expect(h.calls).toEqual([]);
  });

  it('does not inject to close', async () => {
    const h = harness();
    expect((await h.service.run(7, 'close')).active).toBe(false);
    expect(h.calls.filter((c) => c.files)).toEqual([]);
  });

  it('saves preferences for the sender top frame only', async () => {
    const h = harness();
    const prefs = { ...defaultConfig().reader.defaults, fontSize: 24 };
    await expect(h.service.savePrefs(ctx('https://news.example/a', 3), prefs, true)).rejects.toThrow(
      /top frame/,
    );
    await h.service.savePrefs(ctx('https://news.example/a'), prefs, true);
    let reader = (await h.config.load()).config.reader;
    expect(reader.sites).toEqual([{ host: 'news.example', auto: false, prefs }]);
    expect(reader.defaults.fontSize).toBe(19);
    // Unticking "This site only" moves the change to the defaults and clears the site's own.
    await h.service.savePrefs(ctx('https://news.example/a'), { ...prefs, fontSize: 22 }, false);
    reader = (await h.config.load()).config.reader;
    expect(reader.defaults.fontSize).toBe(22);
    expect(reader.sites).toEqual([]);
  });

  it('changes a parent site entry that covers the page', async () => {
    const h = harness();
    await h.config.updateReaderSite('example.com', { auto: true });
    const prefs = { ...defaultConfig().reader.defaults, width: 'wide' as const };
    await h.service.savePrefs(ctx('https://www.example.com/a'), prefs, true);
    expect((await h.config.load()).config.reader.sites).toEqual([{ host: 'example.com', auto: true, prefs }]);
  });

  it('auto-opens only top frames of sites set to auto', async () => {
    const h = harness();
    await h.service.onCompleted({ tabId: 7, frameId: 0, url: 'https://news.example/a' });
    expect(h.calls).toEqual([]);
    await h.config.updateReaderSite('news.example', { auto: true });
    await h.service.onCompleted({ tabId: 7, frameId: 2, url: 'https://news.example/a' });
    expect(h.calls).toEqual([]);
    await h.service.onCompleted({ tabId: 7, frameId: 0, url: 'https://news.example/a' });
    expect(h.calls.find((c) => c.func?.name === 'runInPage')?.args?.[0]).toMatchObject({ action: 'auto' });
  });

  it('runs the keyboard shortcut on its tab only', async () => {
    const h = harness();
    h.service.onCommand('other', { id: 7 });
    h.service.onCommand('toggle-reader', {});
    expect(h.calls).toEqual([]);
    h.service.onCommand('toggle-reader', { id: 7, url: 'https://news.example/a' });
    await vi.waitFor(() => expect(h.calls.some((c) => c.func?.name === 'runInPage')).toBe(true));
  });
});

describe('helpers', () => {
  it('readerPrefsFor merges the most specific site over the defaults', () => {
    const c = defaultConfig();
    c.reader.sites = [
      { host: 'example.com', auto: true, prefs: { theme: 'dark' } },
      { host: 'a.example.com', auto: false, selector: '#x' },
    ];
    expect(readerPrefsFor(c, 'b.example.com')).toMatchObject({
      auto: true,
      siteOnly: true,
      selector: null,
      prefs: { theme: 'dark' },
    });
    expect(readerPrefsFor(c, 'a.example.com')).toMatchObject({
      auto: false,
      siteOnly: false,
      selector: '#x',
      prefs: { theme: 'auto' },
    });
  });

  it('webHost accepts http(s) only', () => {
    expect(webHost('http://x.example/')).toBe('x.example');
    expect(webHost('file:///etc/passwd')).toBeNull();
    expect(webHost('not a url')).toBeNull();
    expect(webHost(undefined)).toBeNull();
  });
});
