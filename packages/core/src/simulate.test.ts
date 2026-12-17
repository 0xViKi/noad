import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@noad/shared-types';
import { simulateRequest, simulationBefore } from './simulate.ts';

const base = defaultConfig();
const req = {
  url: 'https://cdn.ads.test/a.js',
  type: 'script' as const,
  initiator: 'https://news.test/page',
};

describe('simulationBefore', () => {
  it('is null when nothing applies', () => {
    expect(simulationBefore(base, req)).toBeNull();
  });

  it('reports protection off', () => {
    const c = { ...base, protection: { ...base.protection, enabled: false } };
    expect(simulationBefore(c, req)?.kind).toBe('disabled');
  });

  it('reports a paused site (the page, not the request host)', () => {
    const c = { ...base, protection: { ...base.protection, pausedSites: ['news.test'] } };
    expect(simulationBefore(c, req)?.kind).toBe('paused');
    expect(simulationBefore(c, { url: 'https://news.test/', type: 'document' })?.kind).toBe('paused');
    const other = { ...base, protection: { ...base.protection, pausedSites: ['ads.test'] } };
    expect(simulationBefore(other, req)).toBeNull();
  });

  it('reports a site setting', () => {
    const c = {
      ...base,
      protection: {
        ...base.protection,
        sites: [
          {
            host: 'news.test',
            scripts: true,
            images: false,
            frames: false,
            thirdParty: false,
            cosmetic: true,
            deny: false,
          },
        ],
      },
    };
    expect(simulationBefore(c, req)?.kind).toBe('site-setting');
    expect(simulationBefore(c, { ...req, type: 'image' })).toBeNull();
  });
});

describe('simulateRequest', () => {
  it('adds the rules part from the backend', async () => {
    const r = await simulateRequest(base, req, '||x^', (_r, draft) =>
      Promise.resolve({
        engine: {},
        chromium: null,
        notes: [],
        draft: { rules: draft ? 1 : 0, problems: [] },
      }),
    );
    expect(r.request).toBe(req);
    expect(r.draft?.rules).toBe(1);
    expect(r.before).toBeNull();
  });
});
