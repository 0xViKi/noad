/** Pure helpers of the popup (no browser API), kept here so they have unit tests. */
import type { SitePolicy, SiteProfile, StatsSummary } from '@noad/shared-types';
import { TRACKING_PARAMS } from '@noad/catalog/tracking-params';
import { SITE_SETTINGS } from './shared/site-settings.tsx';

/** Pause lengths offered in the Pause menu (minutes; null: until resumed). */
export const PAUSE_CHOICES: readonly { minutes: number | null; label: string; id: string }[] = [
  { minutes: 15, label: '15 minutes', id: '15' },
  { minutes: 60, label: '1 hour', id: '60' },
  { minutes: 24 * 60, label: '24 hours', id: '1440' },
  { minutes: null, label: 'Until I resume', id: 'until' },
];

/** "for 1 hour", "for 15 minutes", "" (until resumed): the Undo bar's ending. */
export function pauseSuffix(minutes: number | undefined): string {
  if (minutes === undefined) return '';
  const choice = PAUSE_CHOICES.find((c) => c.minutes === minutes);
  return ` for ${choice ? choice.label : `${minutes} min`}`;
}

const TRACKING = new Set(TRACKING_PARAMS.map((p) => p.toLowerCase()));

/** The address without tracking parameters, and the names removed. */
export function cleanLink(href: string): { url: string; removed: string[] } {
  const url = new URL(href);
  const removed = [...url.searchParams.keys()].filter((k) => TRACKING.has(k.toLowerCase()));
  for (const k of removed) url.searchParams.delete(k);
  let out = url.href;
  if (url.search === '' && out.endsWith('?')) out = out.slice(0, -1);
  return { url: out, removed: [...new Set(removed)] };
}

/** "2 blocking · no profile": the site's settings in short. */
export function settingsSummary(policy: SitePolicy, profile: SiteProfile | undefined): string {
  const eff = profile ? { ...policy, ...profile.settings } : policy;
  const blocking = SITE_SETTINGS.filter((s) => s.blocks && eff[s.key] === true).length;
  const parts: string[] = [];
  if (blocking > 0) parts.push(`${blocking} blocking`);
  if (eff.cosmetic === false) parts.push('cosmetic off');
  if (parts.length === 0) parts.push('defaults');
  parts.push(profile ? `profile ${profile.name}` : 'no profile');
  return parts.join(' · ');
}

/** Today against the average of the six days before it, in percent (null without a base). */
export function versusAverage(last7: StatsSummary['last7']): number | null {
  if (last7.length < 2) return null;
  const before = last7.slice(0, -1);
  const avg = before.reduce((n, d) => n + d.blocked, 0) / before.length;
  if (avg === 0) return null;
  return Math.round(((last7.at(-1)!.blocked - avg) / avg) * 100);
}
