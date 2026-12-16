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
      contentCost: [
        { frameId: 0, url: 'https://a.test/', ms: 1.23, passes: 2 },
        { frameId: 3, url: 'https://ads.test/f', ms: 0.4, passes: 1 },
      ],
    });
    p.report(ctx(undefined, 0), { costMs: 1, passes: 1 });
    p.forgetTab(1);
    expect(p.info(1)).toEqual({ paywall: false, contentCost: [] });
  });

  it('keeps at most 50 frames per tab', () => {
    const p = new PageReports();
    for (let i = 0; i < 60; i++) p.report(ctx(2, i), { costMs: i, passes: 1 });
    expect(p.info(2).contentCost).toHaveLength(50);
    expect(p.info(2).contentCost[0]?.frameId).toBe(59);
  });
});
