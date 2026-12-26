/**
 * A short tour: one part of the page is lit, the rest is dark, and a small
 * card says what the part is for. Skip or Esc ends it at any step. While it
 * runs, the page under it is inert, so the keyboard stays in the card.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@noad/ui-components';

export interface TourStep {
  /** CSS selectors; the lit area covers all their elements. */
  targets: readonly string[];
  title: string;
  text: string;
  /** Runs when the step opens (for example, to show the view the target is in). */
  show?: () => void;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const PAD = 4;
const GAP = 12;
const EDGE = 8;

function measure(targets: readonly string[], scroll: boolean): Box | null {
  const els = targets.map((s) => document.querySelector(s)).filter((e) => e !== null);
  if (scroll) for (const e of els) e.scrollIntoView({ block: 'nearest' });
  const rects = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  if (rects.length === 0) return null;
  const box = {
    l: Math.min(...rects.map((r) => r.left)),
    t: Math.min(...rects.map((r) => r.top)),
    r: Math.max(...rects.map((r) => r.right)),
    b: Math.max(...rects.map((r) => r.bottom)),
  };
  return {
    x: Math.round(box.l - PAD),
    y: Math.round(box.t - PAD),
    w: Math.round(box.r - box.l + PAD * 2),
    h: Math.round(box.b - box.t + PAD * 2),
  };
}

/** Everything except the lit area, as a clip path. */
function around({ x, y, w, h }: Box): string {
  const px = (...points: [number, number][]) => points.map(([a, b]) => `${a}px ${b}px`).join(', ');
  const hole = px([x, y], [x, y + h], [x + w, y + h], [x + w, y], [x, y]);
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${hole})`;
}

const clamp = (v: number, max: number) => Math.max(EDGE, Math.min(v, max - EDGE));

/** The card goes below the lit area, else to its right, else above it, and never leaves the window. */
export function placeCard(
  box: Box | null,
  card: { w: number; h: number },
  win: { w: number; h: number },
): { x: number; y: number } {
  if (box === null) return { x: (win.w - card.w) / 2, y: (win.h - card.h) / 2 };
  const narrow = box.w < win.w / 3;
  const right = { x: box.x + box.w + GAP, y: clamp(box.y, win.h - card.h) };
  if (narrow && right.x + card.w + EDGE <= win.w) return right;
  const x = clamp(box.x, win.w - card.w);
  if (box.y + box.h + GAP + card.h + EDGE <= win.h) return { x, y: box.y + box.h + GAP };
  if (box.y - GAP - card.h >= EDGE) return { x, y: box.y - GAP - card.h };
  return { x, y: clamp(win.h - card.h, win.h - card.h) };
}

export function Tour({
  steps,
  label,
  onEnd,
}: {
  steps: readonly TourStep[];
  label: string;
  onEnd: () => void;
}) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const step = steps[i]!;
  const last = i === steps.length - 1;
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  const forward = useCallback(() => (last ? end.current() : setI((n) => n + 1)), [last]);

  useEffect(() => {
    const root = document.getElementById('root');
    if (root) root.inert = true;
    const onKey = (e: KeyboardEvent) => {
      // The page's own shortcuts wait until the tour ends.
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      // In the popup, Esc would also close the popup.
      e.preventDefault();
      end.current();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      if (root) root.inert = false;
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, []);

  useLayoutEffect(() => {
    step.show?.();
    next.current?.focus();
    // The target can arrive late (a view that loads) or move (a resize).
    let scroll = true;
    const look = () => {
      const b = measure(step.targets, scroll);
      if (b !== null) scroll = false;
      setBox((old) => (JSON.stringify(old) === JSON.stringify(b) ? old : b));
      const c = card.current;
      if (!c) return;
      const p = placeCard(
        b,
        { w: c.offsetWidth, h: c.offsetHeight },
        { w: window.innerWidth, h: window.innerHeight },
      );
      setAt((old) => (old?.x === p.x && old.y === p.y ? old : p));
    };
    look();
    const timer = setInterval(look, 80);
    return () => clearInterval(timer);
  }, [step]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-describedby="tour-text"
      data-testid="tour"
      data-step={i + 1}
      className="fixed inset-0 z-[100] overflow-hidden"
    >
      <div aria-hidden="true" className="noad-tour-dim" style={{ clipPath: box ? around(box) : undefined }} />
      <div
        aria-hidden="true"
        className="noad-tour-light"
        style={
          box
            ? { transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }
            : { display: 'none' }
        }
      />
      <div
        ref={card}
        className="noad-tour-card border-accent bg-surface text-text absolute top-0 left-0 w-[320px] max-w-[calc(100vw-16px)] border p-3.5"
        style={{
          transform: at ? `translate(${at.x}px, ${at.y}px)` : undefined,
          visibility: at ? undefined : 'hidden',
        }}
      >
        <div aria-live="polite">
          <h2 className="font-display text-accent text-[15px] font-bold" data-testid="tour-title">
            {step.title}
          </h2>
          <p id="tour-text" className="mt-1 text-[13px]">
            {step.text}
          </p>
        </div>
        <div className="mt-3 flex items-center gap-1.5">
          {steps.map((s, n) => (
            <span
              key={s.title}
              aria-hidden="true"
              className={cx('block h-[3px] w-3.5', n <= i ? 'bg-volt' : 'bg-line')}
            />
          ))}
          <span className="sr-only">
            Step {i + 1} of {steps.length}
          </span>
          <span className="flex-1" />
          {!last && (
            <button
              type="button"
              className="text-muted hover:text-text px-2 py-1.5 text-xs font-semibold"
              data-testid="tour-skip"
              onClick={() => end.current()}
            >
              Skip
            </button>
          )}
          <button
            ref={next}
            type="button"
            className="noad-btn-primary chamfer-sm bg-volt text-on-volt px-3.5 py-1.5 text-xs font-bold"
            data-testid="tour-next"
            onClick={forward}
          >
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
