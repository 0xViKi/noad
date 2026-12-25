/** When NoAd turns on again after "off on all sites" (Overview → Power, the off banner, the popup). */
import { useSyncExternalStore } from 'react';
import type { ProtectionState } from '@noad/shared-types';

/** "in 12 min", "in 1 h 5 min", at minute precision. */
export function timeLeft(until: number, now: number): string {
  // `now` is rounded down to the second (below), so "15 minutes" can be 15 min and 999 ms away.
  const min = Math.max(1, Math.ceil((until - now - 999) / 60_000));
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `in ${h} h` : `in ${h} h ${m} min`;
}

/** When NoAd turns on again, in words; null while it is on. */
export function offText(settings: ProtectionState['settings'], now: number): string | null {
  if (settings.enabled) return null;
  const until = settings.offUntil;
  if (until === undefined) return 'Off until you turn it on.';
  if (until === 'restart') return 'Turns on again when the browser restarts.';
  const at = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `Turns on again at ${at} (${timeLeft(until, now)}).`;
}

// A clock to the second: React reads it at each render, and the 30 s tick re-renders for the time left.
const nowToSecond = () => Math.floor(Date.now() / 1000) * 1000;
const tick = (notify: () => void) => {
  const t = setInterval(notify, 30_000);
  return () => clearInterval(t);
};

/** The current time (to the second), fresh at each render; updates every 30 s. */
export function useNow(): number {
  return useSyncExternalStore(tick, nowToSecond, nowToSecond);
}
