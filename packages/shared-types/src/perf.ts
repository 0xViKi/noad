/** Dashboard → Performance: NoAd's own measured overhead. Nothing is estimated. */

/** Summary of recent timings, in milliseconds. */
export interface TimingSummary {
  /** Samples in the window (at most the window size). */
  samples: number;
  p50: number;
  p95: number;
  max: number;
}

export interface EngineBuild {
  /** Wall time of the last engine build, including list loading. */
  ms: number;
  lists: number;
  /** Lists restored from the compiled-segment cache (the rest were parsed). */
  cached: number;
  at: number;
}

export interface EnginePerf {
  lastBuild: EngineBuild | null;
  /** Synchronous time in NoAd's request handler (webRequest backends only). */
  requests: TimingSummary | null;
}

export interface PerfReport {
  /** From service-worker / background start to filtering ready, in this run. */
  startupMs: number | null;
  /** When the background started (ms since epoch). */
  startedAt: number;
  /** Null on DNR backends: the browser does the matching and does not report its cost. */
  engine: EnginePerf | null;
  /** Content-script main-thread cost per frame, from open tabs. */
  contentScripts: TimingSummary | null;
  /** Bytes NoAd stores in extension local storage; null if the browser does not say. */
  storageBytes: number | null;
}
