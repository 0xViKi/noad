import { describe, expect, it } from 'vitest';
import { defaultConfig, toolLook } from '@noad/shared-types';
import { noticeStyle } from './popup-notice.ts';
import { safeLook } from './tool-look.ts';

describe('the look of the on-page tools', () => {
  it('keeps every value the dashboard can send', () => {
    const look = toolLook({ ...defaultConfig().ui, theme: 'light', accent: 'plasma', shape: 'frame' });
    expect(look).toMatchObject({ theme: 'light', fill: '#ff4fd8', inkLight: '#c20097', shape: 'frame' });
    expect(safeLook(look)).toEqual(look);
  });

  it('falls back to dark, lime and Neon for anything unknown', () => {
    const fallback = toolLook(defaultConfig().ui);
    expect(safeLook(undefined)).toEqual(fallback);
    expect(safeLook({ fill: 'red;}', onFill: 7, inkDark: 'url(x)', shape: 'round', theme: '1' })).toEqual(
      fallback,
    );
  });

  it('knows two notice styles', () => {
    expect([noticeStyle('slim'), noticeStyle('card'), noticeStyle({})]).toEqual(['slim', 'card', 'card']);
  });
});
