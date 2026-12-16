# Project Status

_Last updated: 2026-12-16. Current phase: **5, Advanced blocking: in progress**. P5.1 cosmetic filtering, P5.2 scriptlets and redirect resources, P5.3 the element picker, P5.4 the request logger, P5.5a per-site controls, P5.5b profiles and P5.5c the blocked page, DNS section and CNAME uncloaking are done. Next: HTML filtering on Firefox (P5.5d). Phase 4 (filter-list management) is complete._

## What works today (verified)

| Item | Verification |
|---|---|
| Monorepo: pnpm workspace, strict TypeScript, ESLint (with architecture and security rules), Prettier, Vitest, Playwright | `pnpm check` passes |
| `shared-types`: config schema v6 (custom lists, auto-update, turned-off lists, site settings, temporary pauses, profiles, Allowlist-only, CNAME uncloaking), RPC contract with per-method sender permissions, diagnostic code registry | unit tests |
| `browser-adapters`: typed API facade, capability probe (reads DNR limits, permissions and API presence live), RPC server/client with sender classification and schema validation, storage drivers, permission helpers | unit tests + Chromium browser test |
| `storage`: config repository with migration runner, corruption backup and reset, newer-version read-only protection, serialised writes, bounded backups | unit tests |
| `core`: background wiring (RPC handlers, onboarding on first install) | unit tests + browser test |
| `ui-components`: design tokens (dark and light, cyberpunk-inspired), theme application with OS-follow, Panel / Button / LevelBadge / StatusDot / Wordmark | WCAG AA contrast tests for every text/background pair |
| Extension builds for `chromium` and `firefox` from one manifest generator | `pnpm build` |
| `rule-parser`: uBO/ABP/AdGuard network and cosmetic syntax, hosts and domain lists, `!#if`/`!#include`, diagnostics; parses every bundled list (`docs/FILTER_SYNTAX.md`) | unit tests + real lists + differential test |
| `filter-engine`: indexed matcher with precedence tiers, `$important`, `$badfilter`, `$document`, `$removeparam`, `$csp`, explanations | unit tests; differential test against Ghostery: 99.987% agreement over 213,114 requests, every difference explained (`docs/DIFFERENTIAL.md`); benchmarks in `docs/BENCHMARKS.md` (Medium: 17 µs mean, 34 µs p99 in steady state, 11 MiB) |
| Compact engine: one segment per list in typed arrays, serialised to a snapshot and cached in IndexedDB per list version and engine build; restored in 14–37 ms without parsing, rebuilt per list in the background when a list or the engine changes | unit tests (round trip, cache reuse, version change, corrupt entry); Firefox end-to-end tests run on the cached path |
| `rule-compiler`: DNR static rulesets with hostname packing, budgets and regex acceptance checked against Chromium | unit tests + Chromium acceptance |
| Bundled lists (11 open lists, snapshots + lock file) and four modes: Light, Medium (default), Strong, Aggressive | Chromium browser test |
| Chromium Standard: blocking through static DNR rulesets; mode switch, global on/off, per-site pause | Chromium browser test (real lists, local server) |
| Runtime list updates (`filter-list-manager`): hourly alarm, `! Expires:` schedule with backoff, conditional HTTPS downloads with size cap and timeout, format sniffing, same-directory `!#include`, sanity gates with held versions (accept / discard), three versions per list, rollback (automatic when activation fails), custom lists by URL or file import (up to 20), turning catalogue lists off. RPC `lists.*` | 23 pipeline tests + 18 hostile-input tests + 8 service tests; Chromium browser test: update through the real pipeline (served by the test router), a refused HTML download, rollback, file import, statistics for updated rules; Firefox end-to-end: custom list subscribed over loopback HTTP, refused bad update, removal |
| Chromium list updates as DNR deltas: removed rules disabled in the static ruleset, new rules added as dynamic rules (compiled like the build, regexes checked with the browser, cached per version), allocated within a reserved budget with drops reported; live budget report (`lists.budget`). Chromium Full disables only (its engine enforces the update) | unit tests; Chromium browser test checks the rules work and that the budget report matches `getDynamicRules` / `getDisabledRuleIds` |
| Chromium Full: signed CRX3, policy installers for Linux/Windows/macOS, `docs/INSTALL_FULL.md`; DNR rulesets always on as a backstop next to the engine, DNR matches polled and de-duplicated against the engine's own blocks | Linux: installed by policy on Chrome for Testing 158 (2026-12-16 build): `webRequestBlocking` and DNR granted, engine ready alongside the rulesets, ads and trackers blocked, `gclid` stripped, each block counted once after a worker restart and a DNR poll. Windows/macOS scripts unverified. |
| Firefox / Chromium Full: blocking webRequest with the full engine (block, `$removeparam`, `$csp`, pause) | Firefox 162 end-to-end tests (WebDriver): onboarding, modes, `gclid` stripping, pause, global switch, statistics; Chromium Full verified as above |
| Statistics: per-page counter + toolbar badge, daily aggregates (ads / trackers / other, top domains) kept 30 days with a size budget, clear on demand | unit tests + Chromium browser test (real DNR matches) |
| Popup: global switch, pause/resume this site, mode selector, blocked on this page (ads/trackers/other), today, total, 7-day sparkline, top blocked domain | Chromium browser test |
| Dashboard Overview: protection controls, totals, 30-day stacked chart with table view, top domains, paused sites, clear statistics | Chromium browser test |
| Onboarding page: grant all-sites access, theme choice (persisted), finish setup (persisted), full capability report with live DNR budget | Chromium browser test (except the native permission prompt) |
| Dashboard Filter lists: lists by category with search and filter, on/off, status, version, licence link, update all / one, rollback, held versions (use anyway / discard), auto-update switch, update report, rule budget meter (Chromium), add a list by address (asks for that host only), file import | Chromium browser test |
| List analysis (`lists.intelligence`): distinct rules, rules per list and unique to it, overlap, near-duplicate, invalid-rule, stale, oversized and suspicious-source warnings; cached per list versions | 5 unit tests + service test; on the 11 bundled lists: 311,458 distinct rules, profiled in 1.3 s (Node); Firefox end-to-end; Chromium browser test (Chromium Standard analyses only lists it has downloaded) |
| uBlock Origin / AdGuard backup import: preview with a compatibility report (imported / approximated / unsupported / skipped), lists mapped to the catalogue or subscribed by address, user rules, trusted sites; configuration saved first, undo restores it (`config.backups`, `config.restore`) | 10 parser tests (incl. hostile input) + service and storage tests; Chromium browser test: uBO backup preview, apply, undo |
| Licences: bundled list headers checked against the catalogue (test and `lists:update`); `THIRD_PARTY_NOTICES.md`, `LICENSE` and dependency licence texts in every build | integration test |
| Cosmetic filtering (`cosmetic-engine`, `CosmeticService`): per-list bundles (shipped for bundled versions, compiled and cached for downloads and custom lists), domain-scoped and generic hiding with a class/id surveyor, cross-list exceptions, `$generichide`/`$elemhide`/`$specifichide`, `:style()`, procedural filters re-run on DOM changes; stylesheets injected as user styles; capability report entry | 18 unit tests (stylesheet safety, procedural parser, index semantics, the bundled lists, service); Chromium browser test (specific, EasyList generic, low and high generic, exceptions, false positives, 7 procedural operators, a frame, content added later, un-hiding, pause, global switch); Firefox end-to-end |
| Scriptlets and redirect resources (ADR-0013): uBlock Origin 1.77.4's 99 scriptlets and 48 resources, vendored with a SHA-256 lock checked by every build; `trusted-*` only from uBO's lists. Scriptlets registered as user scripts (document start, sites named by the rules, sharded tables) when the user allows them, else injected at navigation commit; no call runs twice. Redirects: `war/` files via webRequest; on Chromium Standard per-list `-redirects` rulesets enabled only with all-sites access (blocks otherwise). Onboarding step and capability entry for user scripts | 15 scriptlet unit tests (vendor lock, catalogue, injection protocol and dispatcher in `node:vm`, sharding), cosmetic, compiler, DNR-backend and user-script sync tests; Chromium browser test: scriptlet before the page's first inline script on 5 of 5 loads with user scripts, runs without them, `noop.js` served with no server hit, redirect rule blocks without site access (Chromium was measured to neither redirect nor fall back to a block there); Firefox 162 end-to-end: commit-time and user-script paths, redirect via webRequest |
| Element picker: "Hide an element" in the popup; hover highlight, ↑/↓, selector candidates with counts, block-the-request suggestions, editable filter, preview, warnings (whole page refused, main content needs confirmation), save to "My filters", undo; "My filters" panel in Filter lists. UI in an extension-origin frame with a session token; the background checks token, tab, site and filter again (`embedded-page` sender class) | 16 filter-check and helper unit tests, a background test (tokens, tabs, sites, refused rule kinds, save, undo, removal), sender-class test; Chromium browser test: pick by hover and ↑, candidates and network suggestion, refusals, save hides at once and after reload, the static `picker.html` address cannot be framed; Firefox 162 end-to-end: pick, save, hidden after reload |
| Per-site settings (popup "Site settings", Dashboard → Sites): block scripts (inline too, by a page CSP), images, frames, third-party requests; cosmetic filtering on/off; denylist; allowlist (pause) with optional expiry ("Pause for 1 hour"; an alarm ends it); reset. Most specific listed site wins; tier 2, before every list and rule. Engine path on Firefox and Chromium Full; DNR rules at priority 7000 on Chromium Standard (`topDomains`, feature-detected; `initiatorDomains` on older Chromium, reported in the UI). The logger and statistics name the site setting | config migration, repository, site-rule and backend unit tests (DNR rules, scope probe, engine tier 2, CSP); Chromium browser test (script, inline script, image, denylist, timed pause, reset, beats a list exception); Firefox 162 end-to-end |
| Profiles (Dashboard → Profiles): protection profiles save and restore mode, lists and Allowlist-only (applied by hand; "changed since applied" shown, also in the popup); site profiles are named site settings given to sites (popup, Sites), resolved before enforcement; rename, duplicate, delete, JSON export and import as copies. Allowlist-only blocks third-party requests except to trusted hosts (engine path; one DNR rule on Chromium Standard) | 3 profile-service tests (save, apply, modified flag, unique names, assignment, deletion, import validation), site-rule and backend tests; Chromium browser test (both profile kinds, Allowlist-only with a trusted host, a profile change reaching its site, export/import); Firefox 162 end-to-end |
| Blocked page and Dashboard → DNS: a page blocked by a rule or the denylist opens NoAd's blocked page (address, rule, list, Proceed once for that site in that tab); domain check, most-blocked domains, hosts lists; CNAME uncloaking on Firefox (opt-in, `dns.resolve`, 10-minute cache, same-site names ignored, logged as "CNAME: a → b") | unit tests (blocked-page records and their tab scope, proceed, `storage.session` restore, DNR session allow rule, engine redirect and proceed, whole-domain DNR lookup, `dns.check`, CNAME match, cache, off, IP, same-site and failed lookups, logger note); Chromium browser test (custom-list block and denylist open the blocked page with the reason, Proceed once in one tab only, domain check UI); Firefox 162 end-to-end (denylist blocked page, proceed, engine domain check, CNAME switch and capability) |
| Request logger (dashboard → Logger): live requests from every tab while the view is open, memory only (5,000), outcome (blocked / redirected / allowed / no rule), the rule and list with its attribution (observed or inferred), filters by outcome, tab and text, details, rule creation into "My filters" (`myFilters.add`, network rules only), JSON and CSV export (formula-safe). Chromium Standard asks for the optional `webRequest` permission (observe only); capability entry | 11 logger unit tests (capture window, engine and DNR paths, inference, ring overflow, idle clearing, rule check, DNR rule wording), export tests, background RPC test; Chromium browser test: permission granted from the page, a static EasyList block with its DNR rule, a custom-list exception, a passed request, a rule made from an entry that then blocks, CSV and JSON of the filtered rows; Firefox 162 end-to-end: the engine's EasyList rule and line, observed |
| Packaging: `artifacts/noad-chromium-0.1.0.zip`, `artifacts/noad-firefox-0.1.0.zip` (unsigned) | `pnpm package` |
| CI workflow: format, lint, typecheck, unit + integration + differential tests, prod dependency audit, build, package, web-ext lint, Chromium and Firefox end-to-end tests, artifact upload | GitHub Actions, with a manual SHA-256 checkout step |

## Partially done

| Item | Gap |
|---|---|
| Firefox coverage | Tested on Firefox 162. Firefox 128 ESR, the minimum, has not been run. |
| Chromium-family coverage | Tested only on bundled Chromium 158. Edge, Brave, Opera and Vivaldi can be run locally with `NOAD_BROWSER_PATH`, but haven't been. |
| Scriptlets | Before the page's own scripts only once the user allows user scripts; otherwise at commit, which can be too late for a page's first inline scripts. Entity rules (`example.*`) and resource scriptlets (`nofab.js`) always use commit time. `about:blank` frames get none. `$document` exceptions in lists do not stop user-script scriptlets (pause does). Custom lists cannot use `trusted-*` scriptlets yet. On a list change, the new rules start a moment later (index rebuild, then registration). |
| Redirect resources | Chromium Standard redirects only with all-sites access; without it, those requests are blocked. `$redirect-rule` is not enforced on Chromium Standard (NOAD-K001). |
| Cosmetic filtering | Works on `http`/`https` frames NoAd has access to; `about:blank` and `srcdoc` frames get nothing yet. Stylesheets are injected when the content script asks at `document_start`, so a heavy page may show an ad for a moment before it is hidden. |
| Dashboard | Overview, Filter lists, Sites, Profiles, DNS and Logger; the other sections arrive with their features. |
| Per-site settings | On a Chromium older than the `topDomains` condition, a setting applies to requests the site's own frames make, not to other sites' frames on its pages (the UI says so). A subdomain listed with cosmetic filtering back on, under a parent with it off, still gets no document-start scriptlets (the commit-time path applies). At most 500 sites with settings. |
| Profiles | A protection profile applies to every site: browsers cannot turn filter lists on for one site only on Chromium Standard, so per-site choices are site profiles (site settings), by design. Allowlist-only also blocks third-party requests that a list exception would allow; trust the host instead. Importing profiles adds copies and applies nothing. |
| Blocked page | Chromium Standard: the browser's error page shows first, then NoAd swaps in its page, only when the browser reports that NoAd's rule matched (true for the unpacked install; a page blocked by another extension keeps the error page). Back from the blocked page returns to the error page. Chromium Full infers the rule from the engine. "Proceed once" lasts for that site in that tab until the tab closes. |
| DNS section | On Chromium Standard the domain check reads only rules on whole domains (not paths or rules tied to a page); it says so. |
| CNAME uncloaking | Firefox only. Tested with a fake DNS API in unit tests; the end-to-end test checks the switch and that pages load, not a real cloaked tracker (the test has no DNS server). The first request to each new host waits for the lookup. Lookups use Firefox's own resolver settings. |
| Request logger | Records only while the Logger view is open, so a page loaded before opening it is not shown (reload it). Chromium Standard shows the DNR rule as compiled (in words), not the list line; a packed Chromium install would get no rule (NoAd is loaded unpacked). Requests a page sends before the service worker wakes may be missed. No temporary allow/block yet (P8). Not yet tested on Chromium Full in policy-installed Chrome. |
| Element picker | Top frame only: elements inside frames cannot be picked. Selector candidates come from ids, classes, `src` and an `nth-of-type` path; there is no slider for specificity yet. On a site without host access the hiding at once uses `activeTab`, which lasts until the tab navigates; the saved filter applies on later loads only where NoAd has access. Selectors on generated class names are left out, so some elements get only the `nth-of-type` path. |
| Chromium Full list updates | Engine refresh and the `disable-only` backstop delta are unit-tested; not yet run in policy-installed Chrome. |
| Engine memory and startup | 11 MiB in Medium and 20 MiB in Aggressive (2–3× Ghostery); 14–37 ms to restore from the cache (`docs/BENCHMARKS.md`). The first start after install, or after a list or engine change, still parses and compiles (0.5–1.1 s in Node, slower in a browser); it now yields between lists, but has not been timed inside a browser yet. Single-run match p99 (51–68 µs) is over the 50 µs budget because of GC; steady state is under it. |
| Chromium Full statistics | Blocks made by the DNR backstop alone (worker asleep or loading) are counted up to ~30 s late, without a domain, and usually not for the page (ADR-0012). The backstop-only path is covered by unit tests; it was not forced in the real-Chrome check. |
| Page counter reset | Resets when the tab starts loading a page; single-page apps that report a load on in-page navigation may reset it early. |

## Not started

Phases 5 (rest)–10: rule editor and simulator, privacy and security layer, Reader Mode, CLI, backup and restore. Fingerprinting mitigation (planned for Aggressive) is not built; the Aggressive mode does not claim it.

## Unsupported / deferred (by decision or platform limit)

| Feature | Reason |
|---|---|
| Newly-registered-domain warnings | No reliable local data source |
| HTML filtering, CNAME uncloaking, TLS details on Chromium | No API in Chromium MV3 |
| `$popup` on Chromium | Not expressible in DNR |
| Changing system or browser DNS | Out of scope by principle |
| Local API | Post-v1 (ADR-0008) |
| Signed Firefox builds / store listings | Personal use first (ADR-0004) |

## Known limitations

- Bundled lists are December 2026 snapshots; installs update them from their publishers (hourly check, per-list interval). URLhaus and phishing lists aren't bundled yet.
- Chromium Standard enforces 24,725 DNR rules out of the bundled lists; the rest are listed per code in `docs/FILTER_SYNTAX.md`.
- Chromium Standard list updates are bound by the share of the DNR dynamic budget NoAd reserves for them (25,000 rules; 4,000 unsafe; 800 regex; 5,000 disabled static rules). An update far from the bundled snapshot may not fit; what is dropped is reported per list. A changed hostname replaces its whole packed rule.
- Release Firefox cannot permanently install the unsigned build. Use a temporary add-on, or Developer Edition, Nightly or ESR.
- Bundle size is 688 KB per target, of which ~420 KB is fonts. Subsetting is a Phase 8 task.

## Open bugs

None known. The differential test found three parser bugs, all now fixed: `host>>` cosmetic lines, cosmetic lines with invalid domains, and lines over 8 KiB. See `docs/DIFFERENTIAL.md`.

## Test coverage

426 unit and integration tests (including the differential test, parser fuzzing, the ReDoS guard and hostile list input), 24 Chromium browser tests and 14 Firefox end-to-end tests, all passing (`pnpm check`, `pnpm test:browser`, `pnpm test:firefox`). See `docs/TESTING.md`.

## Product-owner decisions after Phase 2 review (2026-12-15)

- Renamed to **NoAd** (Not One Ad Displayed), with the new tagline and pillars. Done: manifest, popup, setup page and docs.
- Relicensed to **GPL-3.0-or-later** (ADR-0011) so uBlock Origin / AdGuard scriptlets and resources can be reused.
- Two Chromium flavours in Phase 3: **Standard** (unpacked) and **Full-engine** (policy-installed, uBlock Origin level where the OS allows) (ADR-0012).
- Daily use on Linux, Windows and macOS with Vivaldi, Chrome/Edge, Brave and Firefox.
- On/off switch (global + per-site pause), Light/Medium/Strong/Aggressive modes and popup analytics: scheduled **with Phase 3** so they work from day one (ADR-0010).

## Product-owner answers (2026-12-15)

1. Minimum versions: Chromium 128+, Firefox 128 ESR+.
2. No AMO account: personal use first; Firefox runs unsigned.
3. Managed Chromium build: originally post-v1; moved into Phase 3 as the Full-engine flavour (ADR-0012).
