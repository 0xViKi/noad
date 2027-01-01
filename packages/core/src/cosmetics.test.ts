import { createFakeApi } from '@noad/browser-adapters/testing';
import { compileListCosmetics, type CosmeticBundle } from '@noad/cosmetic-engine';
import { defaultConfig, type ProtectionSettings } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { CosmeticService } from './cosmetics.ts';

function setup(frames: Record<number, { url: string; parentFrameId: number }> = {}) {
  const inserted: { tabId: number; frameIds?: number[]; css: string; origin?: string | undefined }[] = [];
  const api = createFakeApi({
    extra: {
      webNavigation: {
        onCommitted: { addListener: () => undefined, removeListener: () => undefined },
        getFrame: (d: { frameId: number }) => Promise.resolve(frames[d.frameId] ?? null),
      },
      scripting: {
        insertCSS: (d: { target: { tabId: number; frameIds?: number[] }; css: string; origin?: string }) => {
          inserted.push({ ...d.target, css: d.css, origin: d.origin });
          return Promise.resolve();
        },
      },
    },
  });
  const loads: string[] = [];
  const texts: Record<string, string> = {
    easylist:
      'example.com##.site-ad\n##.ad-box\n##div[id^="ad-"]\nexample.com##.card:has-text(Ad):style(opacity: 0)',
  };
  const service = new CosmeticService({
    api,
    loadBundle: (id): Promise<CosmeticBundle> => {
      loads.push(id);
      return Promise.resolve(compileListCosmetics(id, texts[id] ?? '', 'chromium'));
    },
  });
  const settings: ProtectionSettings = { ...defaultConfig().protection, mode: 'light' };
  return { service, inserted, loads, settings, texts };
}

const ctx = (url: string, tabUrl = url, frameId = 0) =>
  ({ sender: 'content-script', tabId: 7, frameId, url, tabUrl }) as const;

describe('CosmeticService', () => {
  it('injects the frame stylesheet with user origin and returns procedural work', async () => {
    const { service, inserted, settings } = setup();
    service.configure(settings);
    const r = await service.frame(ctx('https://www.example.com/a'));
    expect(r?.procedural).toHaveLength(1);
    expect(r?.generic).toBe(true);
    expect(r?.token).toMatch(/^noad-[a-z]{8}$/);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ tabId: 7, frameIds: [0], origin: 'USER' });
    expect(inserted[0]?.css).toContain('.site-ad{display:none!important}');
    expect(inserted[0]?.css).toContain('div[id^="ad-"]{display:none!important}');
    expect(inserted[0]?.css).toContain(`[${r?.token}-0]{opacity: 0}`);

    const g = await service.generic(ctx('https://www.example.com/a', undefined, 3), ['.ad-box', '.nothing']);
    expect(g.injected).toBe(1);
    expect(inserted[1]).toMatchObject({ frameIds: [3], css: '.ad-box{display:none!important}\n' });
  });

  it('gives a blank frame the rules of the nearest frame with a site', async () => {
    const { service, inserted, settings } = setup({
      3: { url: 'about:blank', parentFrameId: 2 },
      2: { url: 'about:srcdoc', parentFrameId: 1 },
      1: { url: 'https://www.example.com/widget', parentFrameId: 0 },
    });
    service.configure(settings);
    expect(await service.frame(ctx('about:blank', 'https://news.test/', 3))).not.toBeNull();
    expect(inserted[0]).toMatchObject({ frameIds: [3] });
    expect(inserted[0]?.css).toContain('.site-ad{');
    const g = await service.generic(ctx('about:blank', 'https://news.test/', 3), ['.ad-box']);
    expect(g.injected).toBe(1);
    // Unknown to the browser: the tab's page. A blank tab has no site.
    await service.frame(ctx('about:blank', 'https://news.test/', 9));
    expect(inserted[2]?.css).not.toContain('.site-ad{');
    expect(await service.frame(ctx('about:blank'))).toBeNull();
    // A paused page: its blank frames too.
    service.configure({ ...settings, pausedSites: ['news.test'] });
    expect(await service.frame(ctx('about:blank', 'https://news.test/', 3))).toBeNull();
  });

  it('does nothing when protection is off, the site is paused, or the page is not a web page', async () => {
    const { service, inserted, settings } = setup();
    service.configure({ ...settings, pausedSites: ['example.com'] });
    // Paused by the top-level page, also for its frames on other hosts.
    expect(await service.frame(ctx('https://ads.test/f', 'https://www.example.com/', 2))).toBeNull();
    expect(await service.frame(ctx('chrome-extension://x/popup.html'))).toBeNull();
    service.configure({ ...settings, enabled: false });
    expect(await service.frame(ctx('https://other.test/'))).toBeNull();
    expect(await service.generic(ctx('https://other.test/'), ['.ad-box'])).toEqual({ injected: 0 });
    expect(inserted).toEqual([]);
  });

  it('reloads bundles after a list update and when the lists change', async () => {
    const { service, inserted, loads, settings, texts } = setup();
    service.configure(settings);
    await service.frame(ctx('https://example.com/'));
    const first = loads.length;
    await service.frame(ctx('https://example.com/'));
    expect(loads).toHaveLength(first);
    const light = [...loads];
    expect(light).toContain('easylist');
    expect(light).not.toContain('easyprivacy'); // light mode
    texts['easylist'] = 'example.com##.new-ad';
    service.invalidate(['easylist']);
    await service.frame(ctx('https://example.com/'));
    expect(inserted.at(-1)?.css).toBe('.new-ad{display:none!important}\n');
    service.configure({ ...settings, mode: 'medium' });
    await service.frame(ctx('https://example.com/'));
    expect(loads).toContain('easyprivacy');
  });

  it('reports a list whose bundle cannot be loaded and serves the others', async () => {
    const { service, settings } = setup();
    const broken = new CosmeticService({
      api: createFakeApi({ extra: { scripting: { insertCSS: () => Promise.resolve() } } }),
      loadBundle: (id) =>
        id === 'easyprivacy'
          ? Promise.reject(new Error('missing'))
          : Promise.resolve(compileListCosmetics(id, 'example.com##.x', 'chromium')),
    });
    broken.configure({ ...settings, mode: 'medium' });
    expect(await broken.frame(ctx('https://example.com/'))).not.toBeNull();
    expect(broken.status().error).toContain('easyprivacy');
    expect(service.status().error).toBeNull();
  });
});

describe('frames that go away', () => {
  it('treats a frame or tab removed before injection as done, not as an error', async () => {
    for (const message of [
      'Frame with ID 218 was removed.',
      'No tab with id: 7.',
      'No frame with id 3 in tab 7.',
    ]) {
      const service = new CosmeticService({
        api: createFakeApi({ extra: { scripting: { insertCSS: () => Promise.reject(new Error(message)) } } }),
        loadBundle: (id) => Promise.resolve(compileListCosmetics(id, '##.ad\nexample.com##.x', 'chromium')),
      });
      service.configure({ ...defaultConfig().protection, mode: 'light' });
      await expect(service.frame(ctx('https://example.com/'))).resolves.toBeNull();
      await expect(service.generic(ctx('https://example.com/'), ['.ad'])).resolves.toEqual({ injected: 0 });
    }
  });

  it('still reports other injection errors', async () => {
    const service = new CosmeticService({
      api: createFakeApi({
        extra: {
          scripting: { insertCSS: () => Promise.reject(new Error('Cannot access contents of the page.')) },
        },
      }),
      loadBundle: (id) => Promise.resolve(compileListCosmetics(id, '##.ad\nexample.com##.x', 'chromium')),
    });
    service.configure({ ...defaultConfig().protection, mode: 'light' });
    await expect(service.frame(ctx('https://example.com/'))).rejects.toThrow('Cannot access');
  });
});

describe('HTML filters', () => {
  it('serves them on Firefox bundles, and not on paused sites or with cosmetic filtering off', async () => {
    const service = new CosmeticService({
      api: createFakeApi(),
      loadBundle: (id) =>
        Promise.resolve(compileListCosmetics(id, 'example.com##^script:has-text(adblock)', 'firefox')),
    });
    const settings: ProtectionSettings = { ...defaultConfig().protection, mode: 'light' };
    const doc = { tabId: 1, frameId: 0, url: 'https://www.example.com/', tabUrl: 'https://www.example.com/' };
    service.configure(settings);
    expect((await service.htmlFilters(doc)).map((f) => f.key)).toEqual(['script:has-text(adblock)']);
    service.configure({ ...settings, pausedSites: ['example.com'] });
    expect(await service.htmlFilters(doc)).toEqual([]);
    service.configure({
      ...settings,
      sites: [
        {
          host: 'example.com',
          scripts: false,
          images: false,
          frames: false,
          thirdParty: false,
          cosmetic: false,
          deny: false,
        },
      ],
    });
    expect(await service.htmlFilters(doc)).toEqual([]);
    // Chromium bundles leave HTML filters out.
    expect(compileListCosmetics('x', 'example.com##^script', 'chromium').entries).toEqual([]);
  });
});
