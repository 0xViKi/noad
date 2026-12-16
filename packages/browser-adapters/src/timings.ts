import type { TimingSummary } from '@noad/shared-types';

/** A fixed-size window of recent timings (no allocation per sample). */
export class TimingWindow {
  readonly #buf: Float64Array;
  #next = 0;
  #count = 0;

  constructor(size = 1024) {
    this.#buf = new Float64Array(size);
  }

  add(ms: number): void {
    this.#buf[this.#next] = ms;
    this.#next = (this.#next + 1) % this.#buf.length;
    if (this.#count < this.#buf.length) this.#count++;
  }

  summary(): TimingSummary | null {
    return summarize(this.#buf.subarray(0, this.#count));
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Nearest-rank percentiles of the values; null when there are none. */
export function summarize(values: ArrayLike<number>): TimingSummary | null {
  if (values.length === 0) return null;
  const sorted = Float64Array.from(values).sort();
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
  return {
    samples: sorted.length,
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1]!),
  };
}
