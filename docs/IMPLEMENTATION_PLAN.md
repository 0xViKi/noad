# Implementation Plan

Each phase ends with **exit criteria** that are verified by tests or measurement,
not by compilation alone. A phase doesn't start until the previous phase's exit
criteria pass, except for the documentation work noted below.

## Phase 1: Research and Architecture ✅

Deliverables: `ARCHITECTURE.md` (component and data-flow diagrams), `BROWSER_COMPATIBILITY.md`, `FEATURE_MATRIX.md`, `RISK_REGISTER.md`, `RESEARCH.md`, ADRs 0001–0009, this plan, `PROJECT_STATUS.md`, and the repository skeleton (workspace and package manifests, no application code).

Exit: product-owner review of the architecture.

## Phase 2: Project foundation ✅ (exit criteria met for Chromium; Firefox runtime test pending, see PROJECT_STATUS)

1. pnpm workspace, `tsconfig` strict base (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), ESLint flat config, Prettier.
2. `shared-types`: config schema v1, RPC message schemas (valibot), diagnostic code registry.
3. `browser-adapters`: capability probe (DNR constants, `userScripts` availability, `world:'MAIN'`, `dns`, `filterResponseData`, `contentSettings`, permission state), typed messaging with sender-context checks, storage drivers.
4. `storage`: repositories, migration runner, quota accounting.
5. `apps/extension`: manifest generator for the `chromium` and `firefox` targets, a background lifecycle skeleton, the onboarding permission flow, and a minimal popup that shows the capability report (real data only).
6. Build scripts: `pnpm build:chromium`, `pnpm build:firefox`, zip packaging.
7. CI (GitHub Actions): install, lint, format check, typecheck, unit tests, both builds, `pnpm audit`, `web-ext lint`.
8. Browser smoke test: the extension loads in Chromium (Playwright) and Firefox (web-ext), and the capability report renders.

Exit: CI green. The extension installs and runs in Chrome and Firefox. The capability report matches the matrix, and any discrepancies are filed.

## Phase 3: Filtering engine (gate for UI work)

1. `rule-parser`: ABP/uBO/AdGuard network and cosmetic syntax, hosts, DNS lists. Format detection. Diagnostics with codes. `FILTER_SYNTAX.md`.
2. IR plus normalisation, dedupe, `$badfilter`.
3. `filter-engine`: token index, hostname tables, domain conditions, party via `tldts`, the precedence tiers, explanation traces, snapshot serialise and restore.
4. `rule-compiler`: DNR compiler (priority bands, `requestDomains` packing, regex rewriting, budget allocator with exact drop reports), static ruleset generation for bundled lists, dynamic delta computation.
5. Enforcement: Chromium DNR backend, Firefox webRequest backend.
6. Tests: unit tests per syntax feature, a precedence corpus run against the engine **and** the DNR output (executed in Chromium), differential tests against Ghostery and AGTree over EasyList and EasyPrivacy, fuzzing of the parser, and ReDoS guards.
7. Benchmarks in `tests/performance` against the ARCHITECTURE §10 budgets.
8. **Chromium Full-engine flavour (ADR-0012):** first verify that `webRequestBlocking` is granted to a policy-installed MV3 extension (Chromium on Linux; Vivaldi policy support). Then add the `chromium-full` build target, the CRX + update-manifest tooling and per-OS policy install scripts, and run the webRequest backend on Chromium.
9. **Controls and analytics (ADR-0010):** global on/off switch and per-site pause; Light/Medium/Strong/Aggressive modes mapped to list sets and policies; local stats recording (per tab, daily aggregates, top blocked domains) feeding the popup analytics; a dashboard page with an Overview section (switch, mode, stats) and the capability report.

Exit:
- ≥ 99.5% of EasyList and EasyPrivacy lines are parsed without an error diagnostic.
- The precedence corpus passes on the engine and on Chromium DNR.
- Browser tests block ad and tracker fixtures in Chrome and Firefox.
- Budgets are met, or revised with justification.

Status (2026-12-15): done. Changes from the plan:
- The differential test runs against Ghostery only, over all 11 bundled lists (`docs/DIFFERENTIAL.md`). An AGTree differential was not needed: AGTree is a parser, and the end-to-end decision comparison covers parsing too.
- Benchmarks are in `scripts/bench.ts` (`docs/BENCHMARKS.md`). The full engine misses the §10 memory budget. A compact rule store and engine snapshot move to Phase 4, together with ADR-0012's DNR backstop.
- Parser fuzzing and a static ReDoS guard are in `rule-parser`.

## Phase 4: Filter-list management

Catalogue manifest and schema (with a licence field). Subscriptions. The safe update pipeline (size caps, sniffing, sanity gates, atomic swap, retention, rollback). Local file import. uBO and AdGuard backup import with a compatibility report. List intelligence. Licence verification of default lists, and `THIRD_PARTY_NOTICES`.

Exit: integration tests for subscribe, update, failed update and rollback. A malicious-input test suite. Budget-meter accuracy on Chromium.

Progress (2026-12-16):
- P4.1 compact engine and P4.2 startup cache with the Chromium Full backstop: done.
- P4.3 list manager: done. Safe update pipeline, custom lists (URL and file), rollback, Chromium DNR deltas with a reserved budget, `lists.*` RPC, hourly alarm. Exit criteria met for this part: browser tests for update, failed update, rollback and import on Chromium and Firefox; `hostile.test.ts`; the budget report is checked against the browser's own counts.
- P4.4: done. Dashboard Lists section (search, category filter, toggles, update, rollback, held versions, add by address with a per-host request, file import, budget meter), list intelligence, uBO/AdGuard backup import with a compatibility report and undo, licence verification and `THIRD_PARTY_NOTICES`. Phase 4 is complete.

## Phase 5: Advanced blocking

Cosmetic engine (insertCSS, surveyor, procedural evaluator). Scriptlets library and injection backends. Redirect resources. HTML filtering (Firefox). Element picker. DNS filtering views and CNAME uncloaking (Firefox). Per-site policies. Profiles. Request logger (memory ring buffer, observed versus inferred attribution, export to JSON and CSV, rule creation).

Exit: browser fixtures for banners, modals, sticky overlays, SPA navigation and false positives all pass on Chrome and Firefox. Content-script performance is within budget.

Progress:

- P5.1: done. Cosmetic engine (bundles, per-page lookup, cross-list exceptions, `$generichide` & co.), stylesheet safety checks, procedural filters, the surveyor, `scripting.insertCSS` from the background, content script; Chromium and Firefox browser tests.
- P5.2: done (ADR-0013). uBlock Origin 1.77.4's scriptlets and redirect resources, vendored with a hash lock; user scripts at document start when allowed, commit-time injection otherwise; `$redirect` on both engines, with per-list redirect rulesets on Chromium Standard; onboarding step for user scripts.
- P5.3: done. Element picker: page script in a closed shadow root, extension-origin UI frame with a session token, `embedded-page` sender class, filters checked again in the background and saved to "My filters"; popup button and dashboard panel; Chromium and Firefox browser tests.
- P5.4: done. Request logger: memory-only ring buffer recorded while the view reads; engine decisions (observed), DNR backstop blocks explained by the engine (inferred), Chromium Standard through observe-only webRequest (optional permission) and `onRuleMatchedDebug`; dashboard section with filters, details, rule creation into "My filters", JSON and CSV export. Temporary allow/block moves to P8 with the popup's temporary overrides.
- P5.5a: done. Per-site settings (config v4): block scripts (with a page CSP), images, frames, third-party requests; cosmetic toggle; denylist; temporary pauses ended by an alarm; reset. Tier 2 in the engine (Firefox, Chromium Full) and as DNR rules at priority 7000 (Chromium Standard, `topDomains` where supported). Popup "Site settings" and Dashboard → Sites.
- P5.5b: done. Config v5. Protection profiles (mode, lists, Allowlist-only; applied by hand, "changed since applied" shown) and site profiles (named site settings given to sites, resolved before enforcement). Allowlist-only blocks third-party requests except to trusted hosts (engine; one DNR rule at 7000). Dashboard → Profiles, profile choice in Sites and the popup, JSON export and import.
- P5.5c: done. Config v6 (`cnameUncloak`). NoAd's blocked page with the reason and "Proceed once" (engine: redirect; Chromium Standard: swapped in after the browser's error page when NoAd's DNR rule matched; a per-tab session allow rule at priority 8000). Dashboard → DNS: the four layers, a domain check (`dns.check`), most-blocked domains, hosts lists, the CNAME switch. CNAME uncloaking on Firefox (`dns.resolve`, cached, same-site names ignored).
- P5.5d: done. HTML filtering on Firefox: `##^` and AdGuard `$$` rules compiled into the Firefox bundles (format 2), looked up per document, applied with `filterResponseData` and `DOMParser` (inert); exceptions, pause, cosmetic-off sites and `$elemhide`/`$specifichide` respected; charset handling and a 16 MiB cap; logger note. Permission `webRequestFilterResponse`.
- P5.5e: done. Shared fixtures (`tests/fixtures/pages`): cookie banner, newsletter modal, sticky ad, look-alike content, a site's own dialog, SPA navigation, paywall markup, idle and busy pages; Chromium and Firefox tests. Scroll restore after a hidden overlay (Strong, Aggressive). Paywall note in the popup. Content scripts measure and report their own cost (`page.report`, `page.info`); the full rescan at DOMContentLoaded was removed. Budget: Chromium 1.3 ms median (< 2 ms); Firefox 4.0 ms, budget revised to < 5 ms.

Phase 5 exit check (2026-12-16): fixtures for banners, modals, sticky overlays, SPA navigation and false positives pass on Chromium 158 and Firefox 162 ✅ (Chrome itself is covered by the Chromium build; Chrome for Testing was used for Chromium Full in P3/P4). Content-script cost within budget ✅ (Firefox budget revised, recorded in ARCHITECTURE §10). Phase 5 is complete.

## Phase 6: Privacy and security

URL cleaning. Privacy API controls. Permission audit. Threat feeds (URLhaus etc.) through the safe pipeline. Lookalike, IDN and login heuristics with confidence. Redirect-chain analysis. Download checks. TLS info (Firefox). Privacy-score methodology document plus implementation.

Exit: unit tests for heuristics, including a false-positive corpus. The score methodology is documented and every score shows its breakdown.

- P6.1: done. Threat lists (URLhaus and phishing domain editions in every mode, NoCoin from Medium) through the safe update pipeline, a security warning on the blocked page, a "Threats" statistic; NoAd's built-in tracking-parameter list (generated lists), `$removeparam` merged per condition for DNR. Host permission `malware-filter.gitlab.io`.
- P6.2: done. Config v7. Dashboard → Privacy: the browser's own privacy settings with the optional `privacy` permission (locked settings shown, "Browser default"); opt-in notification-prompt blocking and fingerprint guard as MAIN-world scripts registered at `document_start`, not on paused sites.
- P6.3: done. `security-engine`: look-alike host names, login-page, redirect-chain and download heuristics, each finding with a confidence level; an attack corpus and a false-positive corpus of 664 legitimate host names.
- P6.4: done. Site security report (popup card, Dashboard → Security), privacy score with breakdown (`docs/PRIVACY_SCORE.md`), current-site permission audit (Permissions API; `contentSettings` not needed), Firefox TLS details, redirect chains, "Check an address", download checks with the optional `downloads` permission.

Phase 6 exit check (2026-12-16): unit tests for every heuristic, with a false-positive corpus (zero medium or high findings on 664 legitimate hosts) ✅. Score method documented in `docs/PRIVACY_SCORE.md`; every score in the popup and dashboard shows its deductions and the inputs it could not measure ✅. Browser tests on Chromium 158 and Firefox 162 ✅. Phase 6 is complete.

## Phase 7: Reader Mode

Readability integration with pre-pruning, the metadata layer, the shadow-DOM overlay, themes and typography, progress, the keyboard shortcut, per-site preferences and auto-activation.

Exit: an extraction corpus of 30 or more article fixtures meets agreed quality thresholds. Activation stays within budget. Toggling restores the DOM with no reload (verified by a DOM snapshot diff).

- P7.1: done. `reader-mode`: pruned clone (hidden elements, chrome, ad slots), Readability 0.6 with an element serializer, metadata layer, lead image, title fix, failure reasons, allowlist sanitizer. Corpus: 32 articles in 16 layouts (7 languages, one right to left) and 6 non-article pages, with thresholds in `docs/TESTING.md`.
- P7.2: done. Overlay (closed shadow root, top-layer popover, `inert` body, themes, typography, width, images, progress, Esc and +/− keys), `reader.js` page script, background `ReaderService`, `reader.toggle` / `reader.state` RPCs, `toggle-reader` command (`Alt+Shift+M`), popup button.
- P7.3: done. Config v8 `reader` (defaults, per-site auto-open, selector, own preferences); `reader.savePrefs` from the page (its own site only); auto-open on `webNavigation.onCompleted`, gated by `isProbablyReaderable`; Dashboard → Reader view.
- P7.4: done. Chromium and Firefox tests, Readability licence in the build and notices, docs.

Phase 7 exit check (2026-12-16): the 32-article corpus meets every threshold (title 100%, byline 100%, date 97%, paragraph recall 100% mean and worst, no boilerplate on 100% of pages, media 100%, 6 of 6 non-articles refused) ✅. Activation p95 over the corpus: 14 ms in Chromium 158, 20 ms in Firefox 162, budget 250 ms ✅. On every corpus page in both browsers, closing Reader view gives the same `documentElement.outerHTML` and scroll position as before opening it, with no reload ✅. Phase 7 is complete.

## Phase 8: Dashboard and UX

Design tokens and components (with a contrast test suite), popup, dashboard (15 sections, lazy), analytics, tracker graph, notifications, command palette, search, Simple/Advanced mode, onboarding polish.

Exit: Playwright UI tests. Accessibility checks (axe) with zero serious violations. Popup and dashboard budgets met.

- P8.1: done. Dashboard → Statistics: category share, top domains and tracker domains, blocks per list, 30-day chart with table view; opt-in per-site breakdown and the tracker relationship graph (own force layout, observed solid and inferred dashed, legend, hover, table).
- P8.2: done. Dashboard shell with 16 lazily loaded sections and Simple/Advanced; new Settings, Rules (My filters), Import/Export (NoAd backup format, preview, undo, restore points), Diagnostics (counts and codes only) and Performance sections.
- P8.3: done. Activity log (500 entries), notifications with preferences (optional permission, throttled, security and list failures only), command palette and search, six commands with four suggested keys. Chromium refuses `Alt+Shift+R`, so Reader view moved to `Alt+Shift+M`.
- P8.4: done. "This site may be broken" in the popup (first-party blocks, quick reloads, anti-adblock message) with one-click pause; anti-adblock message detection; opt-in local list recommendations (config v10, counts only); Latin-only woff2 fonts (6 files, 209 KB).
- P8.5: done. axe checks, UI budget test, palette selection fix, link and label fixes from axe, Firefox Phase 8 test, docs. The logger's temporary allow/block moved to P9 (done in P9.4).

Phase 8 exit check (2026-12-16): Playwright UI tests pass, 56 in Chromium 158 and 21 in Firefox 162 ✅. axe finds no serious or critical violation on the popup, onboarding, the blocked page, every dashboard section and the command palette, in both themes ✅. Popup first meaningful render 29 ms median (budget 150 ms) and dashboard 40 ms median (budget 600 ms) ✅. Chromium's content-script cost on the idle page stays within 2 ms (1.6–1.7 ms median) ✅. Phase 8 is complete.

## Phase 9: Developer tooling

Rule editor (CodeMirror language mode, autocomplete, diagnostics, history), rule simulator (engine plus per-browser enforcement notes), CLI commands, developer diagnostics, backup and restore with preview and rollback.

Exit: the CLI and the extension produce identical decisions on a shared corpus. Import and export round-trip tests.

- P9.1: done. `@noad/simulator`: one engine/DNR verdict path for the extension and the CLI; a DNR matching model (priority, action order, `requestDomains`, `urlFilter`, `regexFilter`, initiator and type conditions) and `rules.simulate` with per-build notes and draft rules.
- P9.2: done. `noad` CLI (validate, inspect, compile, test-url, import, export, diagnose); a shared 535-request parity corpus; My filters became the user tiers (3–4) in every build.
- P9.3: done. Rules editor (CodeMirror 6): highlighting, completion, lint with the save checks, explanations, `!## ` groups, find/replace, comments, undo/redo, 20 saved versions; the simulator panel with unsaved rules.
- P9.4: done. Temporary allow/block (tier 1): DNR session rules at priority 8200–8600 on Chromium Standard, a session engine on Firefox and Chromium Full; developer diagnostics (engine and compile state, debug log, settings inspector).
- P9.5: done. Export variants in the dashboard, NoAd backup import report (changes, added, removed, conflicts, duplicates), restore points before profile changes, a My filters version before a backup import, round-trip tests, docs.

Phase 9 exit check (2026-12-17): the CLI and the extension decide the 535-request corpus alike: Chromium Standard (Chromium's own `testMatchOutcome` against `noad test-url --target chromium-standard --no-site-access`) and Firefox (live engine against `--target firefox` with the extension's own backup), zero differences ✅. Round trips: uBO backup → NoAd backup → export → equal (CLI unit test); export everything → parse → compare reports no difference, every part and format writes a file (unit); dashboard export → import → undo (Chromium) ✅. Phase 9 is complete.

## Phase 10: Production hardening ✅

Full browser matrix (Chrome, Edge, Brave, Opera, Vivaldi, Firefox), security tests (message boundaries, malicious imports, DOM injection), performance report, regression suite, the complete documentation set, licence audit, release pipeline (Chromium zip, policy package, AMO unlisted signing), `CHANGELOG`.

Exit: the Definition of Done in the product brief, and the final implementation report.

- P10.1: done. `tests/security` (message boundaries for every method and sender kind, hostile lists, imports and configs, unsafe URLs, manifest least privilege, DOM-sink scan) and `tests/regression` (index of fixed bugs with their tests).
- P10.2: done, partly. Chrome for Testing 158, Edge 155 and Firefox 162 run the whole suites. Brave, Opera and Vivaldi could not be downloaded on the build machine. Found and fixed: the Edge extensions page needed its own "Allow User Scripts" locator; a duplicate tab "loading" signal dropped first-party block counts (R-0011).
- P10.3: done. `docs/PERFORMANCE.md`; engine gates in `tests/performance`; engine restore measured inside Firefox for the first time (528 ms, then 278–349 ms after reading cached lists in parallel); content-script budgets revised to count the checks run after load (ARCHITECTURE §10).
- P10.4: done. Version 1.0.0; deterministic ZIP writer and reproducible builds; package checks against the manifest definition; `pnpm release`; `release.yml` (tag check, CHANGELOG section, Full package with a secret key, AMO unlisted signing with secrets, checksums, draft release).
- P10.5: done. CONTRIBUTING, SECURITY, PRIVACY, CHANGELOG, USER_GUIDE, API, TROUBLESHOOTING, PERFORMANCE, LICENSE_AUDIT and FINAL_REPORT; README, DEVELOPMENT, TESTING, BROWSER_COMPATIBILITY, PERMISSIONS, FEATURES and FEATURE_MATRIX brought up to date. The licence audit found `tldts` missing from the notices; fixed.

Phase 10 exit check (2026-12-22): Definition of Done reviewed item by item in `docs/FINAL_REPORT.md` §11. Met, with stated exceptions: Brave, Opera and Vivaldi untested; engine restore in Firefox over its 50 ms budget; single-run match p99 over budget; content-script budgets revised. Phase 10 is complete.

## Post-v1

Local API (native messaging companion), side panel logger.
