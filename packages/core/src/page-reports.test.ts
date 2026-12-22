import { describe, expect, it } from 'vitest';
import { PageReports } from './page-reports.ts';

const ctx = (tabId: number | undefined, frameId: number, url = 'https://a.test/') =>
  ({ sender: 'content-script', tabId, frameId, url }) as const;

describe('PageReports', () => {
  it('keeps costs per frame, the paywall mark from the top frame only, and forgets a tab', () => {
    const p = new PageReports();
    p.report(ctx(1, 3, 'https://ads.test/f'), { costMs: 0.4, passes: 1, paywall: true });
    expect(p.info(1).paywall).toBe(false); // a frame cannot mark the page
    p.report(ctx(1, 0), { costMs: 1.234, passes: 2, paywall: true });
    expect(p.info(1)).toEqual({
      paywall: true,
      firstPartyBlocks: 0,
      breakage: [],
      recorders: [],
      contentCost: [
        { frameId: 0, url: 'https://a.test/', ms: 1.23, passes: 2 },
        { frameId: 3, url: 'https://ads.test/f', ms: 0.4, passes: 1 },
      ],
    });
    p.report(ctx(undefined, 0), { costMs: 1, passes: 1 });
    p.forgetTab(1);
    expect(p.info(1)).toEqual({
      paywall: false,
      contentCost: [],
      firstPartyBlocks: 0,
      breakage: [],
      recorders: [],
    });
  });

  it('keeps the session recorders the top frame reports, until the next page', () => {
    const p = new PageReports();
    p.recorders(ctx(1, 0), ['hotjar']);
    p.recorders(ctx(1, 2), ['clarity']); // frames do not speak for the page
    p.recorders(ctx(1, 0), ['hotjar', 'fullstory']);
    expect(p.info(1).recorders).toEqual(['hotjar', 'fullstory']);
    p.navigationStart(1, 'https://b.test/');
    expect(p.info(1).recorders).toEqual([]);
  });

  it('keeps at most 50 frames per tab', () => {
    const p = new PageReports();
    for (let i = 0; i < 60; i++) p.report(ctx(2, i), { costMs: i, passes: 1 });
    expect(p.info(2).contentCost).toHaveLength(50);
    expect(p.info(2).contentCost[0]?.frameId).toBe(59);
  });

  it('says a page may be broken: first-party blocks, quick reloads, anti-adblock message', () => {
    let now = 0;
    const p = new PageReports(() => now);
    p.navigationStart(1, 'https://a.test/x');
    p.noteBlock(1, true);
    p.noteBlock(1, false);
    p.noteBlock(1, true);
    expect(p.info(1).breakage).toEqual([]);
    p.noteBlock(1, true);
    expect(p.info(1)).toMatchObject({ firstPartyBlocks: 3, breakage: ['first-party'] });

    // The tab's "loading" signals after navigation start are the same load: blocks stay.
    p.tabLoading(1, 'https://a.test/x');
    expect(p.info(1).firstPartyBlocks).toBe(3);
    // A new page clears the blocks; three loads of one address within a minute count.
    now = 10_000;
    p.navigationStart(1, 'https://a.test/x#top');
    p.tabLoading(1, 'https://a.test/x#top');
    expect(p.info(1).breakage).toEqual([]);
    now = 20_000;
    p.navigationStart(1, 'https://a.test/x');
    expect(p.info(1).breakage).toEqual(['reloads']);
    // Old loads leave the window.
    now = 90_000;
    expect(p.info(1).breakage).toEqual([]);
    // Another address starts again.
    p.navigationStart(1, 'https://a.test/y');
    p.navigationStart(1, 'https://a.test/y');
    expect(p.info(1).breakage).toEqual([]);

    // Only the top frame reports the message.
    p.report(ctx(1, 2), { costMs: 1, passes: 1, antiAdblock: true });
    expect(p.info(1).breakage).toEqual([]);
    p.report(ctx(1, 0), { costMs: 1, passes: 1, antiAdblock: true });
    expect(p.info(1).breakage).toEqual(['anti-adblock']);

    p.tabLoading(2, 'chrome://newtab/');
    p.noteBlock(-1, true);
    expect(p.info(2).breakage).toEqual([]);
    p.forgetTab(1);
    expect(p.info(1).breakage).toEqual([]);
  });

  it('R-0011: a second "loading" signal for one load does not drop the blocks counted so far', () => {
    const p = new PageReports(() => 0);
    p.navigationStart(1, 'https://a.test/x');
    p.tabLoading(1, 'https://a.test/x');
    p.noteBlock(1, true);
    p.noteBlock(1, true);
    // Chromium can report "loading" again for the same load (seen under load in Edge 155).
    p.tabLoading(1, 'https://a.test/x');
    p.tabLoading(1, undefined);
    p.noteBlock(1, true);
    expect(p.info(1)).toMatchObject({ firstPartyBlocks: 3, breakage: ['first-party'] });
  });

  it('uses the tab "loading" signal only for tabs without navigation events', () => {
    let now = 0;
    const p = new PageReports(() => now);
    p.tabLoading(3, 'https://b.test/');
    p.noteBlock(3, true);
    now = 1000;
    p.tabLoading(3, 'https://b.test/');
    expect(p.info(3).firstPartyBlocks).toBe(0);
    p.tabLoading(3, 'https://b.test/');
    expect(p.info(3).breakage).toEqual(['reloads']);
    p.forgetTab(3);
    p.navigationStart(3, 'https://c.test/');
    p.noteBlock(3, true);
    p.tabLoading(3, 'https://c.test/');
    expect(p.info(3).firstPartyBlocks).toBe(1);
  });
});
