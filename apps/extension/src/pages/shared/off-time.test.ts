import { describe, expect, it } from 'vitest';

import { offText, timeLeft } from './off-time.ts';

const settings = (patch: Record<string, unknown>) =>
  ({ enabled: false, mode: 'medium', pausedSites: [], pauseUntil: {}, sites: [], ...patch }) as never;

describe('Power panel texts', () => {
  it('says how long is left, in minutes and hours', () => {
    expect(timeLeft(60_000 * 15, 0)).toBe('in 15 min');
    expect(timeLeft(60_000 * 15 - 1, 0)).toBe('in 15 min');
    // The clock is rounded down to the second: up to 999 ms more than the real time left.
    expect(timeLeft(60_000 * 15 + 999, 0)).toBe('in 15 min');
    expect(timeLeft(60_000 * 60, 0)).toBe('in 1 h');
    expect(timeLeft(60_000 * 65, 0)).toBe('in 1 h 5 min');
    expect(timeLeft(0, 5)).toBe('in 1 min');
  });

  it('says when NoAd turns on again', () => {
    expect(offText(settings({ enabled: true }), 0)).toBeNull();
    expect(offText(settings({}), 0)).toBe('Off until you turn it on.');
    expect(offText(settings({ offUntil: 'restart' }), 0)).toBe('Turns on again when the browser restarts.');
    expect(offText(settings({ offUntil: 30 * 60_000 }), 0)).toMatch(/^Turns on again at .+ \(in 30 min\)\.$/);
  });
});
