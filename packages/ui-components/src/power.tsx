import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PowerStyle } from '@noad/shared-types';
import { PowerArt } from './power-art.tsx';
import { wakeMotion } from './rest.ts';

/** The power-down: the movement slows for this long, then the picture is off (ms). */
const SLOW_MS = 700;
const DOWN_MS = 850;
/** The start sequences are over by then (ms). */
const START_MS = 2600;

const moves = (): boolean =>
  document.documentElement.dataset['motion'] === 'full' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Shows `on` in the picture. The state (role, text) changes at once; the
 * picture follows: `lit` plays the start and then runs, `dn` is the
 * power-down. A click in the middle starts the other way cleanly. When it
 * opens already on, the start is skipped. Off the screen, everything waits.
 */
function usePicture(on: boolean, look: PowerStyle) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<{ on: boolean; look: PowerStyle } | null>(null);

  useLayoutEffect(() => {
    const face = ref.current;
    if (!face) return;
    const before = shown.current;
    shown.current = { on, look };
    const list = face.classList;
    if (before === null || before.look !== look || !moves()) {
      list.toggle('lit', on);
      list.remove('dn');
      if (on && before === null)
        for (const a of face.getAnimations?.({ subtree: true }) ?? []) a.currentTime = START_MS;
      return;
    }
    if (before.on === on) return;
    if (on) {
      list.remove('lit', 'dn');
      void face.offsetWidth; // start again from the beginning
      list.add('lit');
      return;
    }
    list.add('dn');
    const endless = face
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getTiming().iterations === Infinity);
    const t0 = performance.now();
    let frame = 0;
    const slow = (now: number) => {
      const left = Math.max(0.02, 1 - (now - t0) / SLOW_MS);
      for (const a of endless) a.playbackRate = left;
      if (now - t0 < SLOW_MS) frame = requestAnimationFrame(slow);
    };
    frame = requestAnimationFrame(slow);
    const timer = setTimeout(() => list.remove('lit', 'dn'), DOWN_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [on, look]);

  useLayoutEffect(() => {
    const face = ref.current;
    if (!face || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver((entries) => {
      face.classList.toggle('pw-wait', entries.at(-1)?.isIntersecting === false);
    });
    seen.observe(face);
    return () => seen.disconnect();
  }, []);
  return ref;
}

/**
 * The big "NoAd on all sites" switch (Overview → Power), in one of six looks
 * (Appearance → Dashboard → Power button). One `role="switch"` in every look:
 * the same name, state, keyboard use (Space or Enter) and text (ON / OFF).
 */
export function PowerButton({
  on,
  onChange,
  look = 'hex',
  label,
  disabled = false,
  testId,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  look?: PowerStyle;
  label: string;
  disabled?: boolean;
  testId?: string;
}) {
  const face = usePicture(on, look);
  useEffect(() => wakeMotion(), [on, look]);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      data-look={look}
      data-testid={testId}
      onClick={() => onChange(!on)}
      className="noad-power"
      data-wakes=""
    >
      <span ref={face} aria-hidden="true" data-look={look} className="noad-power-face">
        <PowerArt key={look} look={look} />
        <span className="noad-power-text">{on ? 'ON' : 'OFF'}</span>
      </span>
    </button>
  );
}

/** A small picture of a look, turned on. It moves only while the pointer (or the focus) is on its card. */
export function PowerSample({ look }: { look: PowerStyle }) {
  return (
    <span aria-hidden="true" data-look={look} className="noad-power-face noad-power-sample lit">
      <PowerArt look={look} />
    </span>
  );
}
