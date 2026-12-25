import { describe, expect, it } from 'vitest';
import { noticeLook } from './popup-notice.ts';

describe('noticeLook', () => {
  it('takes the accent and the shape, and falls back to lime and Neon', () => {
    expect(noticeLook({ accent: '#ff4fd8', onAccent: '#07080d', shape: 'frame' })).toEqual({
      accent: '#ff4fd8',
      onAccent: '#07080d',
      shape: 'frame',
    });
    const fallback = { accent: '#3dff9a', onAccent: '#07080d', shape: 'neon' };
    expect(noticeLook({})).toEqual(fallback);
    expect(noticeLook({ accent: 'red;}', onAccent: 7, shape: 'round' })).toEqual(fallback);
  });
});
