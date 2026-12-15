# Risk Register

Scale: Likelihood (L) and Impact (I) are each 1 (low) to 5 (high). Score = L × I.
Reviewed at the end of every phase.

| ID | Risk | L | I | Score | Mitigation | Owner phase |
|---|---|---|---|---|---|---|
| R1 | **The DNR rule budget is too small** for users who add many custom lists on Chromium (30k dynamic, 5k unsafe, 1k regex). | 5 | 4 | 20 | Pack host rules via `requestDomains`. Rewrite regexes to `urlFilter`. Bundle the default lists as static rulesets. Apply runtime deltas only. Show a budget meter and an exact report of dropped rules. Optional managed build with `webRequestBlocking`. | 3–4 |
| R2 | **Static rulesets go stale** between releases, because Chromium can't update them at runtime. | 4 | 3 | 12 | Delta updates (disable removed static rules + add to dynamic). Frequent automated snapshot releases from CI. | 4, 10 |
| R3 | **Self-distribution friction:** Chrome and Edge only allow unpacked or policy installs off-store; Firefox needs AMO unlisted signing. | 5 | 3 | 15 | Document installation paths. Sign Firefox builds through the AMO API in CI (needs an API key secret). Provide a policy template and update manifest for managed Chromium. Keep the code store-compatible so a listing remains possible later. | 2, 10 |
| R4 | **Filter-list licensing:** bundling lists in packages is redistribution (EasyList: GPLv3 / CC BY-SA 3.0; some feeds are non-commercial). | 3 | 4 | 12 | The catalogue records each list's licence. Only bundle lists whose licence permits redistribution as separate data, with notices in `THIRD_PARTY_NOTICES`. Others are download-only on user opt-in. | 4, 10 |
| R5 | **Compatibility gaps vs uBO syntax** cause breakage or missed blocking. | 4 | 4 | 16 | Differential testing against `@ghostery/adblocker` and `@adguard/agtree` (MIT) over full real lists. Diagnostics for every unsupported option. A test corpus of public syntax examples. | 3 |
| R6 | **Late scriptlet injection on Chromium** without the `userScripts` toggle, so anti-adblock and other scriptlets are ineffective. | 4 | 3 | 12 | Use `registerContentScripts` MAIN world for static scriptlets. Onboarding explains the toggle. The capability matrix and popup show "scriptlets: limited". | 5 |
| R7 | **Background cold-start latency** (MV3 service worker or Firefox event page) delays logger and stats, or misses early Firefox requests. | 3 | 4 | 12 | Binary snapshots and lazy restore with a budget of < 50 ms. Investigate Firefox DNR as a startup fallback. | 3, 10 |
| R8 | **Performance regressions** from content scripts (MutationObserver) on heavy SPAs. | 3 | 4 | 12 | One observer per frame, rAF batching, per-frame time budget, CI perf tests with SPA fixtures. | 5, 10 |
| R9 | **Cosmetic over-blocking** breaks sites (hidden content, scroll lock). | 3 | 4 | 12 | Hide-not-remove, reversible ops, content guard for user rules, a quick per-site toggle, false-positive report export. | 5 |
| R10 | **Malicious list or import input** (ReDoS regexes, huge files, parser bugs). | 3 | 5 | 15 | Size caps, streaming with abort, regex complexity checks (reject nested quantifiers and backreferences; RE2-compatible subset), chunked parsing, fuzz tests. | 3–4 |
| R11 | **Compromised renderer forging content-script messages** to change config. | 2 | 5 | 10 | Context-scoped RPC method sets. Privileged picker UI in an extension-origin iframe. Schema validation and sender checks. | 2, 5 |
| R12 | **Threat-feed false positives** harm legitimate sites. | 3 | 3 | 9 | Show source and confidence. "Proceed once" and permanent override. Feeds are opt-in per category. No age-based verdicts. | 6 |
| R13 | **Cyberpunk visual style hurts legibility or accessibility.** | 3 | 3 | 9 | Token-level WCAG AA tests, glow and motion only on interaction, reduced-motion support, Simple mode defaults. | 8 |
| R14 | **Firefox automated testing complexity** (web-ext + Marionette vs Playwright). | 4 | 2 | 8 | Engine logic is covered browser-agnostically in Node. A slim Firefox e2e suite for enforcement, cosmetics and reader. | 2, 10 |
| R15 | **Interference from built-in blockers** (Brave Shields, Opera, Vivaldi, Edge Tracking Prevention) skews counts and confuses users. | 4 | 2 | 8 | "Blocked by another component" detection and per-browser notes. | 5, 8 |
| R16 | **Scope:** the overall feature set is very large. | 5 | 4 | 20 | Strict phase gates. The engine must pass its exit criteria before substantial UI work. `PROJECT_STATUS.md` keeps it honest. Defer the local API. | all |
| R17 | **Tracker classification data** with an incompatible licence (several entity databases are CC BY-NC-SA). | 3 | 3 | 9 | Classify by list category (EasyPrivacy = tracker) and label it inferred. Evaluate entity DBs per licence before adoption. | 6 |
| R18 | **API drift:** browser APIs change (e.g. DNR limits, `userScripts` toggle UX). | 3 | 3 | 9 | Runtime capability probe and a version-gated feature table. Pin type packages and review on upgrade. | 2 |
