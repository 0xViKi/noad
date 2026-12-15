# Benchmarks

`node --expose-gc scripts/bench.ts [mode | listId ...]` compares NoAd's engine with Ghostery's
adblocker (an oracle-only dev dependency) on the bundled list snapshots. With no argument it uses the
Aggressive list set.

The script measures:

- parse time and engine build time;
- retained memory: JS heap plus array buffers, after GC;
- the time per `match`, including request parsing, over the corpus from `docs/DIFFERENTIAL.md`. A
  warm-up pass runs first;
- the Chromium DNR compile, for each list.

## Results

These figures come from 2026-12-15, a Linux container (x64), Node 22.23. They are single runs, so
expect about ±15% noise. Compare runs only on the same machine.

| Mode (lists) | Network rules | NoAd parse + build | Ghostery parse + build | NoAd memory | Ghostery memory | NoAd match mean / p99 | Ghostery match mean / p99 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Light (4) | 62,165 | 542 ms | 255 ms | 33 MiB | 2.9 MiB | 28 / 100 µs | 18 / 66 µs |
| Medium (6, default) | 120,423 | 770 ms | 559 ms | 57 MiB | 5.1 MiB | 40 / 129 µs | 101 / 334 µs |
| Strong (10) | 129,531 | 816 ms | 487 ms | 62 MiB | 5.5 MiB | 46 / 146 µs | 106 / 413 µs |
| Aggressive (11) | 220,285 | 1,270 ms | 776 ms | 98 MiB | 6.8 MiB | 42 / 127 µs | 86 / 362 µs |
| EasyList + EasyPrivacy | 110,996 | 588 ms | 497 ms | 48 MiB | 4.5 MiB | 17 / 71 µs | 6 / 24 µs |

The DNR compile of all lists takes about 0.7–0.9 s. It runs at build time and does not affect users.

## Reading the numbers

- **Matching is fast enough.** A page with 100 requests costs NoAd about 4 ms in total. With the uBO
  lists loaded, NoAd's p99 is about 2.5× lower than Ghostery's. Ghostery is faster on EasyList and
  EasyPrivacy alone.
- **Startup.** The engine is built synchronously when the background starts, or when the mode
  changes: about 0.8 s for Medium and 1.3 s for Aggressive.
  - Firefox holds requests that arrive meanwhile until the engine is ready.
  - Chromium Full lets them through, because Chromium needs a synchronous answer and the planned
    DNR backstop is not built yet (ADR-0012).
  - Chromium Standard does not build this engine; it uses static DNR rulesets.
- **Memory is NoAd's weak point.** NoAd keeps every parsed rule as an object, about 300 bytes each,
  so that the logger and explanations can show the source rule. Ghostery serialises its engine into
  compact typed arrays. On Firefox and Chromium Full, NoAd uses about 10× more memory than Ghostery.
  A compact rule store is planned for Phase 4. The targets are under 25 MiB for Medium and an
  engine served from a cached snapshot instead of being re-parsed at start.
