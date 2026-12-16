import type { Finding } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { privacyScore, type ScoreInputs } from './score.ts';

const clean: ScoreInputs = {
  https: true,
  tls: null,
  mixedContent: 0,
  trackersBlocked: 0,
  adsBlocked: 0,
  thirdPartySites: 0,
  grantedPermissions: [],
  findings: [],
};
const f = (confidence: Finding['confidence']): Finding => ({
  code: 'mixed-script',
  confidence,
  message: 'x',
});

describe('privacyScore', () => {
  it('gives 100 and A to a clean HTTPS page', () => {
    const s = privacyScore(clean);
    expect(s.score).toBe(100);
    expect(s.grade).toBe('A');
    expect(s.notMeasured).toEqual([]);
    expect(s.items.map((i) => i.id)).toEqual([
      'connection',
      'mixed-content',
      'trackers',
      'ads',
      'third-parties',
      'permissions',
      'warnings',
    ]);
  });

  it('makes the score equal 100 minus the breakdown', () => {
    const s = privacyScore({
      ...clean,
      mixedContent: 3,
      trackersBlocked: 4,
      adsBlocked: 3,
      thirdPartySites: 6,
      grantedPermissions: ['geolocation', 'persistent-storage'],
      findings: [f('medium'), f('low')],
    });
    const pts = Object.fromEntries(s.items.map((i) => [i.id, i.points]));
    expect(pts).toEqual({
      connection: 0,
      'mixed-content': 7,
      trackers: 8,
      ads: 3,
      'third-parties': 4,
      permissions: 7,
      warnings: 10,
    });
    expect(s.score).toBe(100 - 39);
    expect(s.grade).toBe('C');
  });

  it('caps each item at its maximum and the score at 0', () => {
    const s = privacyScore({
      https: false,
      tls: null,
      mixedContent: 50,
      trackersBlocked: 100,
      adsBlocked: 100,
      thirdPartySites: 100,
      grantedPermissions: ['geolocation', 'camera', 'microphone'],
      findings: [f('high'), f('high'), f('high')],
    });
    for (const i of s.items) expect(i.points).toBeLessThanOrEqual(i.max);
    expect(s.items.find((i) => i.id === 'mixed-content')?.points).toBe(0); // HTTP page: the connection item covers it
    expect(s.score).toBe(0);
    expect(s.grade).toBe('F');
  });

  it('uses the TLS state when the browser gives one', () => {
    expect(privacyScore({ ...clean, tls: { state: 'weak' } }).score).toBe(90);
    expect(privacyScore({ ...clean, tls: { state: 'broken' } }).score).toBe(70);
    expect(privacyScore({ ...clean, tls: { state: 'secure' } }).score).toBe(100);
  });

  it('lists inputs it could not measure and leaves them out', () => {
    const s = privacyScore({ ...clean, mixedContent: null, thirdPartySites: null, grantedPermissions: null });
    expect(s.items.map((i) => i.id)).toEqual(['connection', 'trackers', 'ads', 'warnings']);
    expect(s.notMeasured).toHaveLength(3);
  });

  it('sets grade bounds at 90, 75, 60 and 40', () => {
    const grade = (trackers: number) => privacyScore({ ...clean, trackersBlocked: trackers }).grade;
    expect(grade(5)).toBe('A'); // 90
    expect(grade(6)).toBe('B'); // 88
    expect(privacyScore({ ...clean, findings: [f('high')] }).grade).toBe('B'); // 75
    expect(privacyScore({ ...clean, trackersBlocked: 10, findings: [f('high')] }).grade).toBe('D'); // 55
    expect(privacyScore({ ...clean, findings: [f('high'), f('medium'), f('medium')] }).score).toBe(60); // warnings capped at 40
  });
});
