# Performance report

Release 1.0.0, measured 2026-12-22 on the build machine: a Linux x64 container, Node 22.23,
Chrome for Testing 158, Edge 155, Firefox 162. Shared containers vary: the same engine code
measured 1.3–1.6× faster here in Phase 4. Compare figures only within one table.

The Summary and Browser sections are from 1.0.0. The Engine section was measured again for 4.0.0.

Budgets come from [ARCHITECTURE §10](ARCHITECTURE.md#10-performance-budgets-to-be-enforced-in-ci-from-phase-3).
How each figure is measured, and older results, are in [BENCHMARKS.md](BENCHMARKS.md).

## Summary

| Metric (brief §25) | Budget | 1.0.0 measurement | Result |
|---|---|---|---|
| Parse + compile EasyList + EasyPrivacy | < 1.5 s | 0.71 s (Node) | ✅ |
| Engine restore from cache (start-up) | < 50 ms | Node: 25–48 ms (Light–Aggressive), 41 ms Medium. Firefox 162 (Medium, 10 lists): 278–349 ms | Node ✅, Firefox ✗ |
| Engine match, p99 per request | < 50 µs | Medium: steady state 37 µs ✅; single cold run 84 µs ⚠ | partly met |
| Engine memory, default lists | < 40 MB | 12.6 MiB (Medium), 21.3 MiB (Aggressive) | ✅ |
| Popup first render | < 150 ms | median over two runs: 46–47 ms (Chrome), 55–60 ms (Edge) | ✅ |
| Dashboard first meaningful render | < 600 ms | median over two runs: 62–66 ms (Chrome), 71–76 ms (Edge) | ✅ |
| Content-script cost, idle page | < 2 ms Chromium, < 5 ms Firefox | Chrome 1.9 ms median run alone, 2.2 ms with other specs in parallel; Edge 2.2–2.3 ms; Firefox 4.9–5.5 ms (4.2 ms at load) | within the revised budgets (2 ms / 5 ms at load ✅; totals gated at 3 ms / 7 ms, ARCHITECTURE §10) |
| Reader activation (typical article) | < 250 ms | p95 over the 32-article corpus: Chrome 20.5 ms, Firefox 24.2 ms | ✅ |
| Firefox request handler (time NoAd adds per request) | — (not budgeted) | Firefox 162: p50 0.32–0.36 ms, p95 1.6–2.3 ms over 367 requests (includes the engine, `$removeparam`, logging and statistics) | recorded |
| Local storage | — (not budgeted) | `storage.local`: 2–10 KB after the Firefox suite (settings, statistics). IndexedDB holds the compiled segments (10.6 MiB for Medium) and downloaded list versions; the browser does not report its size to the extension | recorded |
| Package size | — | Chromium 5.3 MB zip (28 MB unpacked, 12 MB of DNR rulesets); Firefox 6.8 MB zip (26 MB, 13 MB of lists) | recorded |

Chromium Standard does not run NoAd's engine: the browser matches requests against DNR rules and
does not report the cost. The engine figures apply to Firefox and Chromium Full.

## Engine (Node, `node --expose-gc scripts/bench.ts <mode>`)

Release 4.0.0, measured 2026-12-26 (Node 22.23, Linux x64 container). Single runs; "best of 3" repeats
each request three times and keeps the fastest. Each engine runs alone in its own process, on the same
lists and requests: about one request aimed at each rule, which is harder than ordinary browsing.

| Mode (lists) | Network rules | NoAd parse + build | Ghostery parse + build | Snapshot | NoAd restore | NoAd memory | Ghostery memory | NoAd match mean / p99 / p99 best of 3 | Ghostery match mean / p99 / p99 best of 3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Light | 83,101 | 562 ms | 304 ms | 6.6 MiB | 18 ms | 7.8 MiB | 3.8 MiB | 16 / 52 / 32 µs | 21 / 71 / 50 µs |
| Medium (default) | 157,059 | 877 ms | 470 ms | 11.9 MiB | 27 ms | 14.2 MiB | 6.8 MiB | 22 / 68 / 43 µs | 23 / 70 / 57 µs |
| Strong | 164,485 | 1,043 ms | 488 ms | 12.7 MiB | 31 ms | 15.1 MiB | 7.1 MiB | 24 / 87 / 73 µs | 23 / 72 / 57 µs |
| Aggressive | 255,239 | 1,293 ms | 679 ms | 19.2 MiB | 38 ms | 22.8 MiB | 7.9 MiB | 23 / 80 / 70 µs | 20 / 62 / 51 µs |
| EasyList + EasyPrivacy | 113,763 | 576 ms | 368 ms | 8.0 MiB | 19 ms | 9.4 MiB | 4.5 MiB | 12 / 46 / 22 µs | 5 / 24 / 9 µs |

DNR compile at build time: 0.5 s (Light) to 1.3 s (Aggressive); it does not run on users' machines
except for list updates and custom rules on Chromium Standard.

**Correction (2026-12-26).** Earlier versions of this page said that NoAd's p99 is about 5× lower than
Ghostery's with uBlock's lists. That was wrong. The benchmark ran both engines in one process, Ghostery
second, and that made Ghostery about 4 times slower than it is alone (104 µs instead of 23 µs mean in
Strong). NoAd's own figures were not affected.

**What the figures say.** With the default lists the two engines need about the same time for one
request. NoAd is a little faster in Light; Ghostery is a little faster in Strong and Aggressive, more
than twice as fast on EasyList and EasyPrivacy alone, builds faster, and uses about half the memory or
less. Comparison with more engines: [BENCHMARKS.md](BENCHMARKS.md#other-engines).

**p99.** A single run is over the 50 µs p99 budget in every mode, because garbage collection and JIT
warm-up fall inside timed calls. The best of 3 runs is within it in Light and Medium, and not in Strong
(73 µs) and Aggressive (70 µs).

## Browser

- **Popup and dashboard** (`tests/browser/budgets.chromium.spec.ts`, five loads each):
  - Chrome: popup 45, 46, 47, 48, 51 ms and 43, 44, 46, 61, 62 ms; dashboard 58, 61, 62, 64, 70 ms
    and 60, 62, 66, 70, 75 ms.
  - Edge: popup 50, 54, 55, 60, 76 ms and 53, 58, 60, 68, 77 ms; dashboard 65, 67, 71, 73, 82 ms
    and 62, 74, 76, 78, 81 ms.
- **Content script** (`overlays.chromium.spec.ts`, idle page, first load then five):
  - Chrome alone: first 3.7–5.2 ms, then 1.4–2.3 ms, median 1.9 ms. The code is unchanged since
    Phase 8, which measured 1.6–1.7 ms; the difference is the machine.
  - Edge: first 4.6–5 ms, then 2.0–2.8 ms, median 2.2–2.3 ms.
  - Split (Chrome, three runs with the deferred checks left out): 1.2–1.4 ms median at load. The
    top-frame checks that run once, 2 s after load, add 0.6–0.8 ms: anti-adblock message
    0.3–0.5 ms, security facts 0.1–0.4 ms, paywall 0–0.3 ms, consent and language ≤ 0.2 ms.
  - Busy feed (2,000 posts added over 2 s): 18.5–19.8 ms over 37–38 passes in Chrome (about
    0.5 ms per pass), recorded, not gated.
- **Reader view**: activation over the 32-article corpus: Chrome median 7.7 ms, p95 20.5 ms,
  max 38.1 ms; Firefox median 16.6 ms, p95 24.2 ms.
- **Firefox** (`tests/firefox/blocking.firefox.ts`, Phase 10 test, from NoAd's own Performance
  data, two runs):
  - start-up to filtering ready after install, with no cache (every list parsed): 1.6–1.7 s;
  - engine restore from the cache (Medium, 10 lists, after a mode change): 278–349 ms. Before
    Phase 10 the lists were read one after another: 528 ms. The rest is Firefox's IndexedDB
    reading 10.6 MiB of segments; the Node figure (41 ms) is not reached in a
    browser. While a new engine is restored, the previous one keeps filtering; at browser start,
    Firefox holds requests until the engine is ready;
  - request handler: p50 0.32–0.36 ms, p95 1.6–2.3 ms;
  - content script, idle page: first load 5.6 ms, then 4.5–6.3 ms, median 4.9–5.5 ms; of which
    4.2 ms median at load (measured with the deferred top-frame checks left out).

- **Release 4.0.1, Chromium Standard, Medium mode** (2026-12-26, headless Chromium in a Linux container
  with **no graphics card**, so the processor also draws; a normal computer should need less):
  - Size: 8.2 MB zip, 31 MB unpacked, and about 18 MB for the rule index that Chromium makes.
  - Memory of NoAd's extension process (PSS, much of it the browser's own cost per process): 130–160 MB
    with the background awake, 75–90 MB after 60–90 s with nothing of NoAd open (why the process stays
    was not studied), about 140 MB with the popup, 140–220 MB with the dashboard.
  - Processor, all browser processes, 100 % = one core: idle page under 1 %, dashboard in a background
    tab about 2 %. With Motion Full, while it plays → at rest (after 6 s; the sweep after 8 s): popup
    25 % → 1 %, Overview 93 % → 0 %, Filter lists 47 % → 0 %. Before, it never rested: popup 26 %,
    Overview 93–98 %, Filter lists 53–56 %. 60 frames per second, no long tasks.
  - Popup filled with data, eight openings each: 0.08 s with the background awake (as before); with the
    background asleep 0.15–0.21 s (before: 0.47–0.60 s). An ad on a page that loads while the background
    is asleep is hidden after 0.23–0.31 s (before: 0.44–0.62 s).
  - Why: the hiding index and the scriptlet registrations are built in slices of 8 ms at background
    priority (`packages/core/src/slices.ts`), and the registrations only when user scripts are allowed.
- **Dashboard motion** (3.2.0; the sweep's lit grid lines, added later, moved `background-position` until
  4.0.1; the power buttons also move strokes): every animation moves only `transform` or `opacity`, so the
  browser's compositor draws it without painting the page again:
  - Drift (background) moved the whole page's grid with `background-position` (a full repaint
    on every frame). Now the grid is a fixed layer that moves with `transform`.
  - Sweep (panel hover) is a band on its own layer that runs across once; Glow fades in a
    ready-drawn glow layer (before: a `drop-shadow` filter, drawn again on every frame).
  - The sidebar marker moves with `transform` (before: `top` and `height`, a layout per frame).
  - Counting numbers change their text node directly: React draws the number once, not on
    every frame.
  - The effects for turning NoAd on or off use overlay layers with `transform` and `opacity` (since 4.0.1 only in the popup).
  - Endless animations stop while the dashboard tab is hidden.
  - Main thread over 3 s on Overview with the pointer moving over panels (Chromium, headless,
    two runs each; `Performance.getMetrics`): still + glow 149–187 ms (3.1.1: 142–177 ms);
    drift + sweep 198–220 ms (3.1.1: 133–164 ms). Headless Chromium does not run CSS
    animations, so these figures show no regression in script and style work only; frame
    times and paint were not measured (see Not measured).

## Gates

| Gate | Where | Limit |
|---|---|---|
| Medium lists: parse + build, restore, match mean and p50, DNR compile | `tests/performance/engine-budgets.test.ts` (every `pnpm check` and CI run) | 5 s, 250 ms, 150 µs and 100 µs, 5 s: three to five times the measured values, so that only real regressions fail on shared runners |
| Popup, dashboard, Statistics section | `budgets.chromium.spec.ts` | the budgets above |
| Content script, Chromium | `overlays.chromium.spec.ts` | 3 ms in total locally (2 ms at load is the target), 4 ms on CI |
| Content script, Firefox; Reader activation | Firefox suite and `reader.*.spec.ts` | 7 ms in total locally (5 ms at load is the target), 10 ms on CI; 250 ms p95 |
| Firefox engine restore and request handler | Firefox suite (Phase 10 test) | 500 ms; 5 ms p95 |

## Not measured

- Memory of the whole extension in a browser (the engine is measured in Node; browsers do not
  report an extension's memory to itself).
- Chromium Full in a policy-installed Chrome (needs a policy install, done by hand).
- Battery or CPU over a browsing session.
- Frame times and paint cost of the dashboard animations: headless Chromium does not run CSS
  animations, and a headed browser did not start in the test container.
