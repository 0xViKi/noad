# Performance report

Release 1.0.0, measured 2026-12-22 on the build machine: a Linux x64 container, Node 22.23,
Chrome for Testing 158, Edge 155, Firefox 162. Shared containers vary: the same engine code
measured 1.3–1.6× faster here in Phase 4. Compare figures only within one table.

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

Single runs; the "best of 3" column repeats each request three times and keeps the fastest.
Ghostery's adblocker is measured on the same lists and requests for comparison.

| Mode (lists) | Network rules | NoAd parse + build | Ghostery parse + build | Snapshot | NoAd restore | NoAd memory | Ghostery memory | NoAd match mean / p99 / p99 best of 3 | Ghostery match mean / p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Light | 80,161 | 609 ms | 423 ms | 6.3 MiB | 25 ms | 7.5 MiB | 3.8 MiB | 21 / 65 / 39 µs | 24 / 79 µs |
| Medium (default) | 138,735 | 1,088 ms | 615 ms | 10.6 MiB | 41 ms | 12.6 MiB | 6.3 MiB | 27 / 84 / 37 µs | 130 / 465 µs |
| Strong | 147,843 | 1,443 ms | 666 ms | 11.4 MiB | 35 ms | 13.6 MiB | 6.7 MiB | 29 / 92 / 54 µs | 128 / 474 µs |
| Aggressive | 238,597 | 1,677 ms | 796 ms | 18.0 MiB | 48 ms | 21.3 MiB | 7.4 MiB | 27 / 80 / 45 µs | 95 / 415 µs |
| EasyList + EasyPrivacy | 110,996 | 714 ms | 466 ms | — | — | 9.2 MiB | 4.5 MiB | 14 / 48 / 25 µs | 7 / 30 µs |

The lists grew since Phase 4 (Medium 120k → 139k rules: the threat lists and the December
snapshots). DNR compile at build time: 0.4 s (Light) to 1.1 s (Aggressive); it does not run on
users' machines except for list updates and custom rules on Chromium Standard.

**p99.** With uBlock's lists NoAd's p99 is about 5× lower than Ghostery's; on EasyList and
EasyPrivacy alone Ghostery is faster. A single cold run is over the 50 µs p99 budget because
garbage collection and JIT warm-up fall inside timed calls; steady state is within it except in
Strong (54 µs on this machine). The budget is therefore met in steady state for three modes of four,
and not in a cold run.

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

- **Dashboard motion** (3.2.0): every animation moves only `transform` or `opacity`, so the
  browser's compositor draws it without painting the page again:
  - Drift (background) moved the whole page's grid with `background-position` (a full repaint
    on every frame). Now the grid is a fixed layer that moves with `transform`.
  - Sweep (panel hover) is a band on its own layer that runs across once; Glow fades in a
    ready-drawn glow layer (before: a `drop-shadow` filter, drawn again on every frame).
  - The sidebar marker moves with `transform` (before: `top` and `height`, a layout per frame).
  - Counting numbers change their text node directly: React draws the number once, not on
    every frame.
  - The effects for turning NoAd on or off use overlay layers with `transform` and `opacity`.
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
