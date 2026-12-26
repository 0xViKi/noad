# Benchmarks

`node --expose-gc scripts/bench.ts [mode | listId ...]` compares NoAd's engine with Ghostery's
adblocker (an oracle-only dev dependency) on the bundled list snapshots. Each engine runs alone in its own process. With no argument it uses the
Aggressive list set.

The script measures:

- parse time and engine build time;
- retained memory: JS heap plus array buffers, after GC;
- the time per `match`, including request parsing, over the corpus from `docs/DIFFERENTIAL.md`. A
  warm-up pass runs first;
- the Chromium DNR compile, for each list.

## Results

Release 4.0.0, measured 2026-12-26 in a Linux container (x64), Node 22.23. Single runs except the "best
of 3" column, so expect about ±15% noise. Compare runs only on the same machine.

"Restore" is what the extension does at start when a cached snapshot exists: deserialise each list's
segment from IndexedDB and assemble the engine, with no parsing. "Parse + build" happens only when a
list or the engine code changes; its result is then cached.

| Mode (lists) | Network rules | NoAd parse + build | Ghostery parse + build | Snapshot | NoAd restore | NoAd memory | Ghostery memory | NoAd match mean / p99 / p99 best of 3 | Ghostery match mean / p99 / p99 best of 3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Light | 83,101 | 562 ms | 304 ms | 6.6 MiB | 18 ms | 7.8 MiB | 3.8 MiB | 16 / 52 / 32 µs | 21 / 71 / 50 µs |
| Medium (default) | 157,059 | 877 ms | 470 ms | 11.9 MiB | 27 ms | 14.2 MiB | 6.8 MiB | 22 / 68 / 43 µs | 23 / 70 / 57 µs |
| Strong | 164,485 | 1,043 ms | 488 ms | 12.7 MiB | 31 ms | 15.1 MiB | 7.1 MiB | 24 / 87 / 73 µs | 23 / 72 / 57 µs |
| Aggressive | 255,239 | 1,293 ms | 679 ms | 19.2 MiB | 38 ms | 22.8 MiB | 7.9 MiB | 23 / 80 / 70 µs | 20 / 62 / 51 µs |
| EasyList + EasyPrivacy | 113,763 | 576 ms | 368 ms | 8.0 MiB | 19 ms | 9.4 MiB | 4.5 MiB | 12 / 46 / 22 µs | 5 / 24 / 9 µs |

**Correction (2026-12-26).** Until 4.0.0 the script measured both engines in one process, Ghostery
second. That made Ghostery's match time about 4 times too long with uBlock's lists, and this page
wrongly said that NoAd's p99 was about 5× lower. The older Ghostery match times are removed.

The DNR compile of all lists takes about 0.5–1.3 s. It runs at build time.

### Other engines

A one-time comparison on 2026-12-26 with the Strong lists (164,485 rules), each engine in its own Node
process. The scripts for it are not in the repository. Two sets of requests:

- **Browsing**: 36,400 simulated requests (400 pages; about 30% aimed at a rule).
- **Per rule**: 51,631 requests, each aimed at one rule.

| Engine | Browsing mean / p99 | Per rule mean / p99 | Build | Memory |
|---|---:|---:|---:|---:|
| uBlock Origin (`@gorhill/ubo-core` 0.1.30, from 2024) | 6.3 / 32 µs | 4.0 / 28 µs | 1,043 ms | 19 MiB |
| Brave (`adblock-rs` 0.14.0, called from Node) | 9.6 / 30 µs | 5.1 / 18 µs | 364 ms | not comparable (native) |
| **NoAd 4.0.0** | 19 / 60 µs | 23 / 86 µs | 1,022 ms | 16 MiB |
| Ghostery (`@ghostery/adblocker` 2.20.3) | 35 / 114 µs | 24 / 71 µs | 491 ms | 11 MiB |
| AdGuard (`@adguard/tsurlfilter` 7.0.1) | 843 / 1,718 µs | 782 / 1,739 µs | 1,933 ms | 109 MiB |

In Browsing, uBlock Origin, Brave, NoAd and Ghostery each blocked 10,499 requests. AdGuard was measured
on the first 4,000 requests of each set, and possibly not with its best setup. These are engines in
Node, not extensions in a browser: nothing here compares page load time.

NoAd's engine runs only in Firefox and Chromium Full. In Firefox it is a small part of the time NoAd
adds to a request (about 0.02 ms of about 0.4 ms).

### Planned for 4.1

A trial of the engine needed 9.4 µs in Browsing and 17 µs per rule. On about 191,000 requests it gave
the same block, allow and redirect results. It uses about 3 MiB more memory. The changes: a bucket table
and a bit filter in place of binary search, token hashes read once per request without strings, a
character mask for rules without an index key, a literal test before a RegExp is compiled, and
hostname-anchored patterns indexed by host when their token is too common. It must not change the order
of rules of the same tier: that order can decide which redirect resource is used.

## Content-script cost (browser)

Each frame's content script measures its own main-thread time (startup, filtering passes, the
paywall check) and reports it once, 2 s after load (`page.report`; read with `page.info`). The
browser's parsing of `content.js` (9 KB) is not included. Measured 2026-12-16 by the Phase 5
fixture tests on the idle fixture (`tests/fixtures/pages/idle.html`, ~300 elements, Medium mode),
first load then five more:

| Browser | First load | Next five (ms) | Median | Budget |
|---|---:|---|---:|---:|
| Chromium 158 | 2.7 ms | 1.0, 1.2, 1.3, 1.3, 1.4 | 1.3 ms ✅ | < 2 ms |
| Firefox 162 (`privacy.reduceTimerPrecision` off for the test) | 4.1 ms | 3.2, 3.5, 4.0, 4.0, 4.3 | 4.0 ms ✅ | < 5 ms (revised) |

In Firefox the parts were (one load): API setup 0.5–1 ms, the first message 0.4–0.7 ms, setup
0.3 ms, the class and id scan 1.1–1.8 ms, the generic-rule message 0.2–0.5 ms. A scan through one
`outerHTML` read instead of per-element calls made no difference, so the cost is not the number of
DOM calls. The likely reason (not proven) is that Firefox starts content-script code cold on every
page. The budget for Firefox is therefore revised to 5 ms (ARCHITECTURE §10).

A busy feed (`busy.html`: 2,000 posts added in 40 batches over 2 s) costs 13.1 ms over 39 passes
in Chromium (0.34 ms per pass), recorded and not gated.

## Reading the numbers

- **Matching.** 100 requests cost NoAd about 2 ms in total. With the default lists that is about the
  same as Ghostery's engine; uBlock Origin's and Brave's are faster.
- **p99 and the 50 µs budget.** The best of 3 runs is 32 µs (Light) and 43 µs (Medium), but 73 µs
  (Strong) and 70 µs (Aggressive). A single run measures 52–87 µs, because garbage collection and JIT
  tiering land inside the timed calls. The budget is met only in Light and Medium, in steady state.
- **Startup.** With a cached snapshot the engine is ready in 18–38 ms in Node (longer in Firefox: PERFORMANCE.md). Without one (first install,
  list or engine change), the background parses and compiles each list, yielding to the event loop
  between lists so extension pages stay responsive, and then caches the result.
  - Firefox holds requests that arrive meanwhile until the engine is ready.
  - Chromium Full keeps its DNR rulesets enabled at all times (ADR-0012), so requests made before the
    engine is ready are still filtered by the bundled rulesets.
  - Chromium Standard does not build this engine; it uses static DNR rulesets.
- **Memory.** Rules live in typed arrays and a UTF-8 byte table, one segment per list. A rule is
  decoded only when it matches or is shown, through bounded caches. Memory is about 2–3× Ghostery's.
