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

These figures come from 2026-12-16, a Linux container (x64), Node 22.23, after the Phase 4 compact
engine. Single runs except the "best of 3" column, so expect about ±15% noise. Compare runs only on
the same machine.

"Restore" is what the extension does at start when a cached snapshot exists: deserialise each list's
segment from IndexedDB and assemble the engine, with no parsing. "Parse + build" happens only when a
list or the engine code changes; its result is then cached.

| Mode (lists) | Network rules | NoAd parse + build | Ghostery parse + build | Snapshot | NoAd restore | NoAd memory | Ghostery memory | NoAd match mean / p99 / p99 best of 3 | Ghostery match mean / p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Light (4) | 62,165 | 453 ms | 251 ms | 5.0 MiB | 14 ms | 6.0 MiB | 2.9 MiB | 15 / 51 / 29 µs | 15 / 54 µs |
| Medium (6, default) | 120,423 | 619 ms | 360 ms | 9.2 MiB | 23 ms | 11.0 MiB | 5.1 MiB | 17 / 60 / 34 µs | 96 / 306 µs |
| Strong (10) | 129,531 | 808 ms | 437 ms | 10.1 MiB | 34 ms | 12.0 MiB | 5.5 MiB | 20 / 68 / 39 µs | 99 / 356 µs |
| Aggressive (11) | 220,285 | 1,075 ms | 662 ms | 16.6 MiB | 37 ms | 19.7 MiB | 6.7 MiB | 18 / 57 / 36 µs | 81 / 320 µs |
| EasyList + EasyPrivacy | 110,996 | 455 ms | 356 ms | 7.8 MiB | 19 ms | 9.2 MiB | 4.5 MiB | 11 / 38 / 19 µs | 4 / 18 µs |

Phase 3, for comparison (2026-12-15): Medium used 57 MiB and 770 ms to build at every start, with 40 µs
mean and 129 µs p99; Aggressive used 98 MiB and 1,270 ms.

The DNR compile of all lists takes about 0.4–0.8 s. It runs at build time and does not affect users.

## Reading the numbers

- **Matching is fast.** A page with 100 requests costs NoAd about 2 ms in total. With the uBO lists
  loaded, NoAd's p99 is about 5× lower than Ghostery's. Ghostery is still faster on EasyList and
  EasyPrivacy alone.
- **p99 and the 50 µs budget.** In steady state (best of 3 runs) p99 is 29–39 µs in every mode. A
  single run measures 51–68 µs, because garbage collection and JIT tiering land inside the timed
  calls. The budget is met in steady state, not in a single cold run.
- **Startup.** With a cached snapshot the engine is ready in 14–37 ms. Without one (first install,
  list or engine change), the background parses and compiles each list, yielding to the event loop
  between lists so extension pages stay responsive, and then caches the result.
  - Firefox holds requests that arrive meanwhile until the engine is ready.
  - Chromium Full keeps its DNR rulesets enabled at all times (ADR-0012), so requests made before the
    engine is ready are still filtered by the bundled rulesets.
  - Chromium Standard does not build this engine; it uses static DNR rulesets.
- **Memory.** Rules live in typed arrays and a UTF-8 byte table, one segment per list. A rule is
  decoded only when it matches or is shown, through bounded caches. Memory is 2–3× Ghostery's,
  down from 10×.
