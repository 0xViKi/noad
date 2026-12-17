import { describe, expect, it } from 'vitest';
import { buildEngine, compileChromium, dnrVerdict, engineVerdict, parseDraft, simulate } from './index.ts';

const LIST = {
  id: 'easylist',
  text: [
    '! Title: test',
    '/adserver.',
    '||ads.test^$third-party',
    '@@||ads.test/ok/',
    '||track.test^$csp=script-src none',
    '||cdn.test^$removeparam=utm_source',
    '!#if env_firefox',
    '||ffonly.test^',
    '!#endif',
    '/banner[0-9]+/$image',
  ].join('\n'),
};

describe('simulate', () => {
  it('blocks and explains', () => {
    const r = simulate({
      sources: [LIST],
      request: { url: 'https://ads.test/x.js', type: 'script', initiator: 'https://news.test/' },
    });
    expect(r.engine.firefox?.action).toBe('block');
    expect(r.engine.firefox?.rule).toMatchObject({
      raw: '||ads.test^$third-party',
      listId: 'easylist',
      line: 3,
      tier: 'block',
    });
    expect(r.engine['chromium-full']?.action).toBe('block');
    expect(r.chromium?.action).toBe('block');
    expect(r.chromium?.source).toBe('model');
    expect(r.notes).toEqual([]);
  });

  it('reports the exception and the overridden block', () => {
    const r = simulate({
      sources: [LIST],
      request: { url: 'https://ads.test/ok/a.js', type: 'script', initiator: 'https://news.test/' },
    });
    expect(r.engine.firefox?.action).toBe('allow');
    expect(r.engine.firefox?.overridden.map((m) => m.raw)).toContain('||ads.test^$third-party');
    expect(r.chromium?.action).toBe('allow');
  });

  it('notes builds that differ (list sections for one browser)', () => {
    const r = simulate({ sources: [LIST], request: { url: 'https://ffonly.test/a', type: 'script' } });
    expect(r.engine.firefox?.action).toBe('block');
    expect(r.engine['chromium-full']?.action).toBe('none');
    expect(r.notes.some((n) => n.target === 'chromium-full' && n.code === 'differs')).toBe(true);
  });

  it('notes what Chromium Standard cannot enforce', () => {
    // A regex Chromium rejects is left out of the DNR rules.
    const r = simulate({
      sources: [LIST],
      request: { url: 'https://img.test/banner12.png', type: 'image' },
      chromium: { regexVerdict: () => false },
    });
    expect(r.engine.firefox?.action).toBe('block');
    expect(r.chromium?.action).toBe('none');
    expect(r.notes.some((n) => n.target === 'chromium-standard' && n.code.startsWith('NOAD-K'))).toBe(true);
    // With the browser's verdict, it is enforced.
    const ok = simulate({
      sources: [LIST],
      request: { url: 'https://img.test/banner12.png', type: 'image' },
      chromium: { regexVerdict: () => true },
    });
    expect(ok.chromium?.action).toBe('block');
  });

  it('reports removeparam and csp', () => {
    const p = simulate({
      sources: [LIST],
      request: { url: 'https://cdn.test/a?utm_source=x', type: 'document' },
    });
    expect(p.engine.firefox?.removeParams).toEqual(['utm_source']);
    const c = simulate({ sources: [LIST], request: { url: 'https://track.test/', type: 'document' } });
    expect(c.engine.firefox?.csp).toEqual(['script-src none']);
  });

  it('tests draft rules without saving: user tier wins', () => {
    const req = { url: 'https://ads.test/x.js', type: 'script' as const, initiator: 'https://news.test/' };
    const r = simulate({
      sources: [LIST],
      request: req,
      draft: '@@||ads.test^\n||x.test^$nonsense-option\n',
    });
    expect(r.engine.firefox?.action).toBe('allow');
    expect(r.engine.firefox?.rule?.tier).toBe('user-exception');
    expect(r.engine.firefox?.rule?.listId).toBe('draft');
    expect(r.chromium?.action).toBe('allow');
    expect(r.chromium?.rule?.rulesetId).toBe('draft');
    expect(r.draft?.rules).toBe(1);
    expect(r.draft?.problems.length).toBeGreaterThan(0);
  });
});

describe('My filters', () => {
  it('are the user tiers: a user exception beats an $important list block', () => {
    const lists = [
      { id: 'easylist', text: '||ads.test^$important' },
      { id: 'custom-myfilters', text: '@@||ads.test^' },
    ];
    const req = { url: 'https://ads.test/a.js', type: 'script' as const, initiator: 'https://n.test/' };
    const v = engineVerdict(buildEngine(lists, 'firefox'), req);
    expect(v).toMatchObject({
      action: 'allow',
      rule: { tier: 'user-exception', listId: 'custom-myfilters' },
    });
    expect(dnrVerdict(compileChromium(lists), req).action).toBe('allow');
  });
});

describe('parts', () => {
  it('build once, ask many times', () => {
    const engine = buildEngine([LIST], 'firefox');
    const dnr = compileChromium([LIST]);
    for (const url of ['https://x.test/adserver.js', 'https://x.test/clean.js']) {
      const req = { url, type: 'script' as const };
      expect(engineVerdict(engine, req).action === 'block').toBe(dnrVerdict(dnr, req).action === 'block');
    }
  });

  it('draft problems carry line numbers', () => {
    const d = parseDraft('||ok.test^\n||x.test^$nonsense-option', 'firefox');
    expect(d.problems[0]?.line).toBe(2);
  });
});
