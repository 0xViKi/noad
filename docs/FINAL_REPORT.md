# Final implementation report: NoAd 1.0.0

Date: 2026-12-22. Scope: implementation phases 1–10 ([IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)).
This report sums up the release. The detailed, item-by-item record is
[PROJECT_STATUS.md](../PROJECT_STATUS.md); every statement here comes from it or from the test runs
in [TESTING.md](TESTING.md).

NoAd does **not** claim full uBlock Origin parity. What was measured: NoAd's engine agrees with
Ghostery's engine (an independent implementation) on 99.964% of 213,171 requests built from the
bundled lists, with every difference explained ([DIFFERENTIAL.md](DIFFERENTIAL.md)). On Chromium
Standard, only what the browser's rule API (DNR) can express is enforced.

## 1. Features implemented

All are tested; the test for each is named in PROJECT_STATUS.md.

**Filtering**
- Own engine: ABP, uBlock Origin and AdGuard network syntax, hosts and domain lists, `!#if` and
  `!#include`, `$important`, `$badfilter`, `$document`, `$redirect`, `$removeparam`, `$csp`,
  `$denyallow`, `$to`, entities; precedence tiers with an explanation for every decision.
- Three builds: Chromium Standard (DNR, loaded unpacked), Chromium Full (the engine on blocking
  webRequest, installed by browser policy, with DNR rulesets as a backstop), Firefox (the engine).
- Four modes (Light, Medium default, Strong, Aggressive) over 11 bundled open lists; custom lists by
  address or file; remote updates with size, format and sanity checks, held versions, three kept
  versions and rollback; list analysis (overlap, duplicates, invalid, stale, suspicious).
- Cosmetic filtering (specific, generic, procedural, exceptions), uBlock Origin's 99 scriptlets
  and 48 redirect resources (vendored, hash-locked), HTML filtering and CNAME uncloaking (Firefox).
- Custom rules ("My filters") with a CodeMirror editor, lint, explanations and versions; rule
  simulator; temporary allow/block rules from the logger.
- Per-site settings (block scripts, images, frames, third parties; cosmetics on/off; deny; pause
  with expiry), protection and site profiles, Allowlist-only.

**Privacy and security**
- Threat lists (URLhaus, phishing, NoCoin), URL tracking-parameter cleaning, browser privacy
  settings, notification-prompt and fingerprint guards.
- Heuristics with confidence levels (look-alike hosts, login-page checks, redirect chains, risky
  downloads), a site security report and a documented privacy score.
- No telemetry, no account, no backend, no remote code. Lists are data.

**User experience**
- Popup, onboarding, a 16-section dashboard (Simple and Advanced), element picker, request logger,
  blocked page, DNS section, statistics with retention control and an opt-in tracker graph,
  activity log, notifications, command palette, keyboard commands, broken-site hints, list
  recommendations, Reader view, NoAd backups with preview and restore points, uBlock Origin and
  AdGuard backup import, exports as JSON or text.

**Tools and engineering**
- `noad` CLI (validate, inspect, compile, test-url, import, export, diagnose), with the same
  decisions as the extension on a 535-request corpus.
- Developer diagnostics, a performance view with NoAd's own measured cost.
- Reproducible release packages and a release workflow.

## 2. Features partially implemented

The full list, with every limit, is PROJECT_STATUS.md "Partially done". The main ones:

| Feature | What is missing |
|---|---|
| Chromium Standard filtering | Bound by DNR: 24,725 bundled-list rules are enforced; the rest are listed per diagnostic code in FILTER_SYNTAX.md. `$redirect-rule` is not enforced; redirects need all-sites access. |
| Scriptlets | Earliest injection needs "Allow User Scripts" on Chromium (else commit time, which can be late); no `about:blank` frames; custom lists cannot use `trusted-*` scriptlets. |
| Cosmetic filtering | No `about:blank` or `srcdoc` frames; a heavy page may show an ad briefly before it is hidden. |
| Element picker | Top frame only; no specificity slider. |
| Request logger | Records only while open. |
| Reader view | Top frame only; quality measured on a synthetic corpus, not live sites. |
| Fingerprint guard | Canvas, WebGL renderer, CPU cores and memory only. |
| Breakage, anti-adblock and security heuristics | Heuristics: they can be wrong both ways, and say so. |
| Engine start-up in a browser | Restore from cache takes 278–349 ms in Firefox (budget 50 ms, met in Node only). |

## 3. Unsupported features and reasons

| Feature | Reason |
|---|---|
| HTML filtering, CNAME uncloaking, TLS details on Chromium | No API in Chromium MV3. |
| `$popup` on Chromium | Not expressible in DNR. |
| Newly-registered-domain warnings | No reliable local data source. |
| Changing system or browser DNS | Out of scope by principle. |
| Local API | After v1 (ADR-0008). |
| Store listings | Personal use first (ADR-0004). AMO unlisted signing is ready in the release workflow; it needs AMO keys. |
| Manifest V2 builds | Chromium removed MV2. |

## 4. Browser compatibility results

| Browser | Version | Build | Result |
|---|---|---|---|
| Chrome for Testing | 158.0.8127.88 | Chromium Standard | 59 of 59 browser tests pass |
| Microsoft Edge | 155.0.4283.62 | Chromium Standard | 59 of 59 browser tests pass |
| Firefox | 162.0 | Firefox | 24 of 24 end-to-end tests pass |
| Chrome (policy install) | Phases 3–5 | Chromium Full | Checked by hand (install, blocking, DNR backstop); not automated |
| Brave, Opera, Vivaldi | — | Chromium Standard | Not tested: no download was reachable from the build machine |
| Firefox 128 ESR (minimum) | — | Firefox | Not tested |

Details and per-feature support: [BROWSER_COMPATIBILITY.md](BROWSER_COMPATIBILITY.md),
[FEATURE_MATRIX.md](FEATURE_MATRIX.md).

## 5. Test results

| Suite | Result |
|---|---|
| Unit, integration, security, regression, performance gates (Vitest) | 736 of 736 pass |
| Differential test against Ghostery | 99.964% agreement over 213,171 requests; every difference explained |
| CLI/extension parity | 535 requests, zero differences on Chromium Standard and Firefox |
| Chromium (Playwright), Chrome for Testing 158 | 59 of 59 pass |
| Chromium (Playwright), Edge 155 | 59 of 59 pass |
| Firefox (WebDriver), Firefox 162 | 24 of 24 pass |
| Accessibility (axe, both themes, every page and section) | no serious or critical violation |
| `web-ext lint` | 0 errors, 11 known warnings (TESTING.md explains each) |
| Release reproducibility | two `pnpm release` runs give identical SHA256SUMS |

## 6. Performance measurements

From [PERFORMANCE.md](PERFORMANCE.md) (Linux container; Medium mode unless stated):

| Metric | Budget | Measured |
|---|---|---|
| Parse + build EasyList + EasyPrivacy | < 1.5 s | 0.71 s ✅ |
| Engine restore from cache | < 50 ms | Node 41 ms ✅; Firefox 278–349 ms ✗ |
| Match p99 | < 50 µs | steady state 37 µs ✅; single cold run 84 µs ✗ |
| Engine memory | < 40 MB | 12.6 MiB (Aggressive 21.3 MiB) ✅ |
| Popup / dashboard first render | < 150 / 600 ms | 46–47 / 62–66 ms (Chrome), 55–60 / 71–76 ms (Edge) ✅ |
| Content script, idle page | < 2 ms Chromium, < 5 ms Firefox, at load | at load 1.2–1.4 ms and 4.2 ms ✅; totals with after-load checks 1.9–2.3 ms and 4.9–5.5 ms (revised gates 3 and 7 ms) |
| Reader activation p95 | < 250 ms | 20.5 ms (Chrome), 24.2 ms (Firefox) ✅ |
| Firefox request handler | — | p50 0.32–0.36 ms, p95 1.6–2.3 ms |

## 7. Security considerations

[SECURITY.md](../SECURITY.md) and [ARCHITECTURE.md](ARCHITECTURE.md) §4 hold the full model. In short:
- Trust boundaries: web pages cannot message NoAd at all; content scripts can call 5 message
  methods and NoAd pages framed in a site 2; every other method is refused by sender kind, and every message is schema-checked (tested for
  all 89 methods). No `externally_connectable`, no remote code, CSP `script-src 'self'`.
- Lists, imports, backups and page content are untrusted data: size and format limits,
  hostile-input suites, CSS safety checks, no `trusted-*` scriptlets from user lists, redirects
  only to packaged resources, no `eval` or HTML-string sinks (ESLint and a source scan).
- Least privilege: `<all_urls>` is optional on Chromium Standard and Firefox; optional permissions
  are requested by a click; every permission is justified in PERMISSIONS.md (tested).
- Heuristic warnings state their confidence and can be wrong.
- The Chromium Full signing key is never committed; CI uses it only from a secret.
- Third-party code: uBlock Origin resources are vendored with a hash lock; dependencies are
  audited in CI; licences audited ([LICENSE_AUDIT.md](LICENSE_AUDIT.md)).

## 8. Known issues

- Engine restore in Firefox (278–349 ms) is over its 50 ms budget; requests at browser start wait
  for it.
- Single-run match p99 is over 50 µs because of garbage collection; the Strong mode is also over
  in steady state on the build machine (54 µs).
- Content-script budgets were revised to count the checks run 2 s after load; the work at load is
  within the original budgets.
- Brave, Opera, Vivaldi and Firefox 128 ESR were not tested.
- The Firefox package is unsigned: release Firefox installs it only as a temporary add-on.
- The request logger and Chromium Full list updates were not run in a policy-installed Chrome.
- No open functional bugs are known. Bugs fixed in this release work are in
  [tests/regression/README.md](../tests/regression/README.md).

## 9. Installation instructions

[USER_GUIDE.md](USER_GUIDE.md#1-install) for users; [INSTALL_FULL.md](INSTALL_FULL.md) for Chromium
Full; [DEVELOPMENT.md](DEVELOPMENT.md) to build from source. In short:
- **Chrome, Edge, Brave, Opera, Vivaldi:** unzip `noad-chromium-1.0.0.zip`, open the browser's
  extensions page, turn on Developer mode, **Load unpacked**, pick the folder. Then allow user
  scripts in NoAd's details page and grant all-sites access in onboarding.
- **Chromium Full:** run the installer for your system from `noad-full/` (Linux; Windows and macOS
  only on managed machines).
- **Firefox:** `about:debugging` → **Load Temporary Add-on** → the zip; or install it permanently on
  Developer Edition, Nightly or ESR with `xpinstall.signatures.required` set to `false`.
- **CLI:** `node noad-cli-1.0.0.mjs help` (Node 22).

## 10. Release package locations

- Local: `pnpm release` writes `artifacts/` (DEVELOPMENT.md "Releasing"):
  `noad-chromium-1.0.0.zip`, `noad-firefox-1.0.0.zip`, `noad-full/` (CRX, `updates.xml`,
  `policy.json`, installers, `extension-id.txt`), `noad-cli-1.0.0.mjs`, `SHA256SUMS`,
  `release.json`, `RELEASE_NOTES.md`.
- GitHub: pushing the tag `v1.0.0` runs `.github/workflows/release.yml`, which drafts the release
  at https://github.com/0xViKi/noad/releases with the same files. The release is a draft until a maintainer publishes it.
- CI: every push uploads the Chromium and Firefox zips and the CLI as the `noad-packages` artifact.

## 11. Definition of Done (brief §33)

| Item | Status |
|---|---|
| Network filtering, exceptions, syntax validation | ✅ |
| List import, remote updates, rollback | ✅ |
| Cosmetic filtering, custom rules, site rules | ✅ (limits in §2) |
| Popup, dashboard, picker, logger, Reader | ✅ |
| Configuration import/export, profiles, notifications | ✅ |
| No telemetry, no mandatory cloud | ✅ |
| Permissions justified, imports validated, lists cannot run code | ✅ (tested) |
| Warnings qualified | ✅ (confidence levels, "may be") |
| Privacy docs complete | ✅ PRIVACY.md, PERMISSIONS.md, PRIVACY_SCORE.md |
| Unit, integration, browser, regression tests | ✅ (browser: Chrome, Edge, Firefox; not Brave, Opera, Vivaldi) |
| Performance benchmarks documented | ✅ (with the misses in §6) |
| Production builds, release packages generated | ✅ reproducible |
| Docs complete | ✅ the §27 set plus PERFORMANCE, LICENSE_AUDIT and this report |
