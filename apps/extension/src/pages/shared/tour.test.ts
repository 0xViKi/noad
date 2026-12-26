import { describe, expect, it } from 'vitest';
import { placeCard } from './tour.tsx';

const popup = { w: 460, h: 480 };
const card = { w: 320, h: 120 };

describe('placeCard', () => {
  it('goes right of a narrow target and below a wide one', () => {
    expect(placeCard({ x: 0, y: 150, w: 44, h: 36 }, card, popup)).toEqual({ x: 56, y: 150 });
    expect(placeCard({ x: 48, y: 8, w: 400, h: 96 }, card, popup)).toEqual({ x: 48, y: 116 });
  });

  it('goes above when there is no room below, and stays in the window', () => {
    expect(placeCard({ x: 200, y: 380, w: 250, h: 80 }, card, popup)).toEqual({ x: 132, y: 248 });
    const p = placeCard({ x: 0, y: 460, w: 44, h: 20 }, card, popup);
    expect(p.y + card.h).toBeLessThanOrEqual(popup.h);
  });

  it('is in the middle without a target', () => {
    expect(placeCard(null, card, popup)).toEqual({ x: 70, y: 180 });
  });
});
