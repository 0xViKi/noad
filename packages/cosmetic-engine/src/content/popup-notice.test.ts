import { describe, expect, it } from 'vitest';
import { defaultConfig, toolLook } from '@noad/shared-types';
import { pageNoticeData } from './page-notice.ts';
import { passwordNoticeData } from './password-notice.ts';
import { noticeStyle } from './popup-notice.ts';
import { safeLook } from './tool-look.ts';

describe('the look of the on-page tools', () => {
  it('keeps every value the dashboard can send', () => {
    const look = toolLook({ ...defaultConfig().ui, theme: 'light', accent: 'plasma', shape: 'frame' });
    expect(look).toMatchObject({ theme: 'light', fill: '#ff4fd8', inkLight: '#c40098', shape: 'frame' });
    expect(safeLook(look)).toEqual(look);
  });

  it('falls back to dark, lime and Neon for anything unknown', () => {
    const fallback = toolLook(defaultConfig().ui);
    expect(safeLook(undefined)).toEqual(fallback);
    expect(safeLook({ fill: 'red;}', onFill: 7, inkDark: 'url(x)', shape: 'round', theme: '1' })).toEqual(
      fallback,
    );
  });

  it('takes only a complete password warning, with safe values', () => {
    const m = {
      noad: 'password-notice',
      token: 't',
      kind: 'lookalike',
      site: 'paypa1.com',
      imitates: 'PayPal',
    };
    expect(passwordNoticeData({ ...m, style: 'x' })).toEqual({
      token: 't',
      kind: 'lookalike',
      site: 'paypa1.com',
      imitates: 'PayPal',
      style: 'card',
      look: safeLook(null),
    });
    for (const bad of [null, {}, { ...m, kind: 'other' }, { ...m, site: 1 }, { ...m, noad: 'popup-notice' }])
      expect(passwordNoticeData(bad)).toBeNull();
  });

  it('takes only a complete blocked-page notice, with safe values', () => {
    const m = { noad: 'page-notice', token: 't', host: 'bad.test', why: 'On a list.' };
    expect(pageNoticeData({ ...m, danger: 'yes', style: 'x' })).toEqual({
      token: 't',
      host: 'bad.test',
      why: 'On a list.',
      danger: false,
      details: false,
      style: 'card',
      look: safeLook(null),
    });
    for (const bad of [null, {}, { ...m, host: 1 }, { ...m, why: undefined }, { ...m, noad: 'popup-notice' }])
      expect(pageNoticeData(bad)).toBeNull();
  });

  it('knows two notice styles', () => {
    expect([noticeStyle('slim'), noticeStyle('card'), noticeStyle({})]).toEqual(['slim', 'card', 'card']);
  });
});
