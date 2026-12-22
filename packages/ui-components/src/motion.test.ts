import { describe, expect, it } from 'vitest';
import { hexPosition, shieldSegments } from './motion.tsx';

describe('shield segments', () => {
  it('splits the outline by share, with gaps only between segments', () => {
    const segs = shieldSegments({ ads: 3, trackers: 1, threats: 0, other: 0 });
    expect(segs.map((s) => s.k)).toEqual(['ads', 'trackers']);
    expect(segs[0]).toEqual({ k: 'ads', dash: 75 - 1.2, offset: 0 });
    expect(segs[1]).toEqual({ k: 'trackers', dash: 25 - 1.2, offset: 75 });
    expect(shieldSegments({ ads: 2, trackers: 0, threats: 0, other: 0 })).toEqual([
      { k: 'ads', dash: 100, offset: 0 },
    ]);
  });

  it('draws nothing for zero blocks', () => {
    expect(shieldSegments({ ads: 0, trackers: 0, threats: 0, other: 0 })).toEqual([]);
  });
});

describe('hexPosition', () => {
  it('measures 0–100 clockwise from the top vertex', () => {
    expect(hexPosition(50, 3)).toEqual({ at: 0, distance: 0 });
    expect(hexPosition(50, 101).at).toBeCloseTo(50, 5);
    const right = hexPosition(93, 52);
    expect(right.at).toBeGreaterThan(16);
    expect(right.at).toBeLessThan(34);
    const left = hexPosition(7, 52);
    expect(left.at).toBeGreaterThan(66);
    expect(left.at).toBeLessThan(84);
  });

  it('gives the distance from the outline', () => {
    expect(hexPosition(50, 52).distance).toBeGreaterThan(30);
    expect(hexPosition(97, 52).distance).toBeCloseTo(4, 5);
  });
});
