/**
 * Dashboard → Activity: what NoAd did that is worth knowing about later
 * (list updates, security warnings, settings changes). Ordinary blocks are
 * not activity: they are counted in statistics. Kept on this device only.
 */
export const ACTIVITY_MAX = 500;

export type ActivityKind =
  'list-update' | 'list-failure' | 'threat-blocked' | 'download-warning' | 'settings' | 'protection';

export type ActivityLevel = 'info' | 'warning' | 'critical';

export interface ActivityEntry {
  id: number;
  at: number;
  kind: ActivityKind;
  level: ActivityLevel;
  title: string;
  detail: string;
}

export const ACTIVITY_KINDS: readonly ActivityKind[] = [
  'list-update',
  'list-failure',
  'threat-blocked',
  'download-warning',
  'settings',
  'protection',
];

export type NotificationPermission = 'granted' | 'not-granted' | 'unsupported';
