# Feature Implementation Matrix

> Planned support level for every requested feature, per browser family, and
> the phase that delivers it. **Status** tracks what is actually implemented.
> At Phase 1 every status is `planned`. Legend matches
> [`BROWSER_COMPATIBILITY.md`](BROWSER_COMPATIBILITY.md): ✅ full · 🟡 partial ·
> 🔌 optional permission or toggle · ❌ unsupported · 🧩 optional external integration.

| # | Feature | Chromium | Firefox | Mechanism | Phase | Status |
|---|---|---|---|---|---|---|
| **Filtering** |
| 1 | Network filtering (URL, domain, party, type) | ✅ | ✅ | DNR / webRequest + engine | 3 | planned |
| 2 | Exceptions, `$important`, documented precedence | ✅ | ✅ | priority bands / engine tiers | 3 | planned |
| 3 | Regex rules | 🟡 budget 1k, RE2 | ✅ | compiler rewrite where possible | 3 | planned |
| 4 | Redirect rules (bundled resources) | 🟡 needs all-sites access, else blocks | ✅ | uBO resources in `war/`; `<list>-redirects` rulesets | 5 | done (P5.2) |
| 5 | WebSocket filtering | ✅ | ✅ | resource type | 3 | planned |
| 6 | Syntax: ABP/EasyList, uBO, AdGuard subset, hosts, DNS lists | ✅ parse | ✅ parse | `rule-parser` | 3 | planned |
| 7 | Diagnostics for unsupported syntax | ✅ | ✅ | diagnostic codes | 3 | planned |
| 8 | Atomic ruleset activation | ✅ | ✅ | single DNR update / pointer flip | 3–4 | planned |
| **Filter lists** |
| 9 | Remote subscriptions (EasyList, AdGuard, hosts, Git raw URLs) | 🟡 dynamic budget | ✅ | `filter-list-manager` | 4 | done |
| 10 | Local file import (.txt .dat .list .hosts JSON) | 🟡 budget | ✅ | file picker + format sniffing | 4 | done |
| 11 | uBO / AdGuard backup import, with compatibility report | 🟡 | 🟡 | importer + preview | 4 | done |
| 12 | Catalogue (search, categories, metadata, overlap) | ✅ | ✅ | `catalog` manifest | 4 | done |
| 13 | Scheduled, manual and startup updates; retry; pause | ✅ | ✅ | `alarms` | 4 | done |
| 14 | List intelligence (duplicates, overlap, invalid, stale, suspicious) | ✅ | ✅ | IR analysis | 4 | done |
| 15 | Safe update, version retention, rollback | ✅ | ✅ | pipeline §8 | 4 | done |
| **Advanced blocking** |
| 16 | Cosmetic filtering (specific, generic, exceptions) | 🔌 | 🔌 | insertCSS + surveyor | 5 | done (P5.1) |
| 17 | Procedural cosmetic filters | 🔌 | 🔌 | content script | 5 | done (P5.1) |
| 18 | Scriptlet injection | 🔌 🟡 early only with "Allow User Scripts" | 🔌 🟡 early with the userScripts permission | userScripts at `document_start`; `executeScript` at commit otherwise | 5 | done (P5.2) |
| 19 | HTML filtering | ❌ | ✅ | `filterResponseData` | 5 | done (P5.5d) |
| 20 | Element picker (preview, edit, breadth warnings, undo) | ✅ | ✅ | `activeTab` + iframe UI | 5 | done |
| 21 | Website cleanup with functional preservation | 🔌 | 🔌 | reversible CSS, overlay unlock | 5 | done (P5.5e: list-driven removal in Strong, scroll restore, no consent clicks, paywall note) |
| 22 | DNS / hostname list filtering + DNS dashboard | ✅ | ✅ | hostname tables | 5 | done (P5.5c: domain rules, blocked page, DNS section) |
| 23 | CNAME uncloaking | ❌ | ✅ | `dns.resolve` | 5 | done (P5.5c, opt-in) |
| 24 | Per-site controls (scripts, images, 3P, frames, cosmetic, temp exceptions) | ✅ | ✅ | tier-2 policy rules | 5 | done (P5.5a) |
| 25 | Profiles (Standard, Strict, Aggressive, Allowlist-only, Custom, Temp-disable) | ✅ | ✅ | `core` profiles | 5 | done (P5.5b: protection and site profiles, Allowlist-only) |
| 26 | Auto profile selection by site pattern (transparent) | ✅ | ✅ | site profile per site (subdomains included), shown in the popup | 5 | done (P5.5b); activity log in P8 |
| 27 | Network request logger + export + rule creation | 🟡 attribution | ✅ | webRequest observe / engine | 5 | done (temporary allow/block: P9.4, tier 1) |
| **Privacy and security** |
| 28 | Tracker blocking (EasyPrivacy etc.) | ✅ | ✅ | lists | 6 | done |
| 29 | URL / tracking-parameter cleaning | 🟡 names only | ✅ | `$removeparam` + built-in list | 6 | done |
| 30 | Third-party cookie and WebRTC policy controls | 🟡 browser-native | 🟡 browser-native | `privacy` API | 6 | done |
| 31 | Fingerprinting mitigation (opt-in) | 🟡 | 🟡 | MAIN-world page guard | 6 | done |
| 32 | Permission audit (camera, mic, location, notifications) | 🟡 current site | 🟡 current site | Permissions API (content script) | 6 | done (read-only) |
| 33 | Malware, phishing and cryptojacking domain blocking | ✅ | ✅ | open threat feeds | 6 | done |
| 34 | Lookalike / IDN / fake-login heuristics (with confidence) | ✅ | ✅ | `security-engine` | 6 | done |
| 35 | Suspicious redirect detection | 🔌 | ✅ | `onBeforeRedirect` | 6 | done |
| 36 | Dangerous download warnings | 🔌 | 🔌 | `downloads` | 6 | done (dashboard list) |
| 37 | TLS/certificate assistance (no interference) | ❌ | ✅ | `getSecurityInfo` | 6 | done |
| 38 | Newly-registered-domain warnings | ❌ | ❌ | no reliable local data source; unsupported unless a feed is added | n/a | **unsupported (v1)** |
| 39 | Site security dashboard + documented privacy score | ✅ | ✅ | `security-engine` | 6 | done |
| **Reader Mode** |
| 40 | Extraction (title, author, date, body, tables, captions) | ✅ | ✅ | Readability + our layers | 7 | done |
| 41 | Reading UI (themes, fonts, width, spacing, progress, text-only) | ✅ | ✅ | shadow-DOM overlay | 7 | done |
| 42 | Reversible without reload; shortcut; per-site auto-activation | ✅ | ✅ | `commands`, site prefs | 7 | done (auto-open needs site access) |
| **UX** |
| 43a | Popup on/off switch, per-site pause, mode selector, analytics (ADR-0010) | ✅ | ✅ | React + `core` | 3 | done |
| 43 | Popup (remaining: profile picker, reader, temp disable, allowlist) | ✅ | ✅ | React | 8 | done (temporary pause with expiry, profiles, Reader view, "may be broken" hint) |
| 44 | Dashboard, 15 sections, Simple/Advanced, light/dark/system | ✅ | ✅ | React, lazy sections | 8 | done (16 sections; axe: no serious violations) |
| 45 | Analytics charts + tracker relationship graph | ✅ | ✅ | own SVG charts, own force layout | 8 | done (graph opt-in) |
| 46 | Notifications (security, update failures; throttled) | ✅ | ✅ | `notifications` (optional) | 8 | done |
| 47 | Command palette, advanced search | ✅ | ✅ | dashboard | 8 | done |
| 48 | Configurable keyboard shortcuts | 🟡 4 suggested | ✅ | `commands` | 8 | done (6 commands, 4 with keys) |
| **Developer tooling** |
| 49 | Rule editor (highlight, autocomplete, diagnostics, history) | ✅ | ✅ | CodeMirror 6 | 9 | done (P9.3) |
| 50 | Rule simulator, incl. per-browser enforcement notes | ✅ `testMatchOutcome`, or the DNR model for unsaved rules | ✅ | `simulator` (engine + compiler + DNR model) | 9 | done (P9.1, P9.3) |
| 51 | CLI (validate, compile, test-url, import/export, inspect, diagnose) | n/a | n/a | Node | 9 | done (P9.2; parity with the extension on 535 requests) |
| 52 | Developer mode diagnostics | ✅ | ✅ | dashboard | 9 | done (P9.4) |
| 53 | Backup, restore, rollback, import preview | ✅ | ✅ | `storage`, `core` | 9 | done (P9.5) |
| 54 | Local API (localhost, authenticated, native messaging) | 🧩 | 🧩 | companion host | post-v1 | **deferred** |
| 55 | Filter-list recommendations from local browsing (opt-in) | ✅ | ✅ | local counts | 8 | done (consent banners, page languages) |
| 56 | Breakage detection, anti-adblock pattern detection | 🟡 | 🟡 | heuristics | 8 | done (best effort) |
