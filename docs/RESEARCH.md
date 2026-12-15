# Phase 1 Research Notes

Sources consulted on 2026-12-15: `@types/chrome` 0.3.10 (DNR constants and
condition fields), `@types/firefox-webext-browser` 143.0.1, npm registry
licence metadata, and published platform documentation. Items marked ⚑ need
runtime confirmation in Phase 2.

## 1. Browser extension API differences that drive the architecture

### Chromium MV3

- **Blocking `webRequest` is gone** for normal installs. Blocking happens declaratively through `declarativeNetRequest`. Observational `webRequest` remains, with host permissions.
  - Exception: `webRequestBlocking` remains available to **policy force-installed** extensions.
- **DNR constants** (verified from type definitions):
  - Static rulesets: `MAX_NUMBER_OF_STATIC_RULESETS = 100` declared, `MAX_NUMBER_OF_ENABLED_STATIC_RULESETS = 50` enabled, `GUARANTEED_MINIMUM_STATIC_RULES = 30000` (more comes from a shared global pool).
  - Dynamic rules: `MAX_NUMBER_OF_DYNAMIC_RULES = 30000`, of which `MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES = 5000`.
  - Session rules: `MAX_NUMBER_OF_SESSION_RULES = 5000`, of which `MAX_NUMBER_OF_UNSAFE_SESSION_RULES = 5000`.
  - `MAX_NUMBER_OF_REGEX_RULES = 1000`, evaluated separately for dynamic and static.
  - `getMatchedRules`: 20 calls per 10 minutes, exempt on user gesture.
- **DNR conditions** available: `urlFilter`, `regexFilter` (RE2), `requestDomains`/`excludedRequestDomains`, `initiatorDomains`/`excludedInitiatorDomains`, `topDomains`/`excludedTopDomains`, `domainType`, `resourceTypes`, `requestMethods`, `tabIds` (session only), `responseHeaders`/`excludedResponseHeaders`. Actions: `block`, `allow`, `allowAllRequests`, `upgradeScheme`, `redirect` (incl. `queryTransform`), `modifyHeaders`.
- **Ordering** at equal priority: allow > allowAllRequests > block > upgradeScheme > redirect. Higher `priority` wins first. Our precedence tiers map onto priority bands.
- `onRuleMatchedDebug` is only delivered to **unpacked** extensions. That's relevant because self-distributed Chromium installs will often be unpacked, which gives the logger observed attribution.
- `updateStaticRules` lets us disable individual static rules. That is the basis for runtime deltas against bundled list snapshots. ⚑ the max-disabled constant was not present in the type package.
- MAIN-world scripts: `scripting.executeScript`/`registerContentScripts` accept `world: 'MAIN'`. For dynamic code, the `userScripts` API needs the user's per-extension "Allow User Scripts" toggle.
- `contentSettings` exposes per-site camera, microphone, location and notification settings (Chromium only).

### Firefox MV3

- Keeps **blocking `webRequest`**, so a full in-memory engine like uBO's is viable.
- Firefox-only APIs verified in the type definitions: `dns.resolve()` (CNAME uncloaking), `webRequest.filterResponseData()` (HTML filtering), `webRequest.getSecurityInfo()` (TLS details).
- Background is an **event page** (non-persistent). Listeners wake it, so snapshot restore speed matters.
- DNR is also implemented. ⚑ limits and feature parity differ from Chromium.
- `privacy.network.webRTCIPHandlingPolicy` and `privacy.websites.cookieConfig` exist.
- ⚑ The host-permission grant behaviour for MV3 at install has changed across versions. The onboarding flow must check `permissions.contains` and never assume.

## 2. uBlock Origin capability analysis (public documentation only)

uBO's public wiki and its filter-syntax documentation describe the capabilities we target:

- static network filters (ABP-compatible plus extensions: `$important`, `$redirect`, `$redirect-rule`, `$removeparam`, `$csp`, `$denyallow`, `$to`, `$from`, `$method`, `$header`, `$badfilter`, `$1p`/`$3p`, `$doc`, `$popup`, entity domains);
- cosmetic filters (generic and specific, exceptions, procedural operators, `:style`, `:remove`), scriptlet injection (`+js`), HTML filtering (Firefox), `$generichide`, `$elemhide`, `$specifichide`;
- **dynamic filtering** (per-site matrix of 1P/3P/script/frame allow and block, plus noop): our tier-2 per-site policy is the equivalent concept;
- the element picker, the logger, per-site switches (no cosmetic filtering, no large media, no remote fonts, no scripting), and hosts-file support.

**uBO Lite** (the MV3 variant) illustrates the Chromium ceiling: static rulesets only, generated at build time, with filtering modes that trade capability for permissions. Our Chromium design extends this with dynamic-rule deltas, user rules and an optional managed full-engine build.

Since the move to GPL-3.0 ([ADR-0011](adr/0011-relicense-gpl-3.md)), uBO's scriptlets and redirect resources may be reused with attribution. The engine remains NoAd's own.

## 3. Open-source library evaluation

| Library | Licence | Role in NoAd | Decision |
|---|---|---|---|
| `@ghostery/adblocker` 2.20 | MPL-2.0 | Mature TypeScript engine with a DNR converter | **Dev-only oracle** for differential tests and benchmarks. Not a runtime dependency ([ADR-0003](adr/0003-own-engine.md)). |
| `@adguard/agtree` 5.0 | MIT | Adblock syntax AST (ABP, uBO, AdGuard) | **Dev-only oracle** for parser differential tests. Could be considered as a runtime parser if ours lags. |
| `@adguard/tsurlfilter`, `@adguard/scriptlets` | GPL-3.0 | Engine and scriptlets | Scriptlets: **candidate for reuse** in Phase 5 (ADR-0011). Engine: reference only; we keep our own (ADR-0003). |
| uBlock Origin | GPL-3.0 | Reference behaviour, scriptlets, redirect resources | Scriptlets and resources: **candidate for reuse** with attribution (Phase 5). Code may be consulted for semantics (ADR-0011). |
| `adblock-rs` (Brave) | MPL-2.0 | Rust engine (WASM possible) | Not adopted. Rust/WASM only if profiling justifies it ([ADR-0002](adr/0002-typescript-engine-no-wasm.md)). |
| `@eyeo/webext-ad-filtering-solution` | GPL-3.0 | ABP engine | Not needed (licence is no longer a barrier). |
| `tldts` 7 | MIT (PSL data MPL-2.0) | Public Suffix List, eTLD+1 | **Adopt** (runtime). |
| `@mozilla/readability` 0.6 | Apache-2.0 | Article extraction | **Adopt** ([ADR-0006](adr/0006-reader-mode-readability-hybrid.md)). |
| `webextension-polyfill` 0.12 | MPL-2.0 | Promise-based `browser.*` | **Probably not**: MV3 Chromium APIs are promise-based already. Thin typed adapters instead. Revisit in Phase 2. |
| `valibot` 1.x | MIT | Schema validation for messages, config and imports | **Adopt**: small and tree-shakable. |
| React 19 / Vite 8 / Tailwind 4 | MIT | UI and build | **Adopt** ([ADR-0005](adr/0005-ui-stack.md)). |
| CodeMirror 6 | MIT | Rule editor | **Adopt**, lazy-loaded. |
| uPlot | MIT | Time-series charts | **Adopt**. |
| `d3-force` | ISC | Tracker graph layout | **Adopt**. |
| Vitest 5 / Playwright 1.66 | MIT / Apache-2.0 | Tests | **Adopt**. |
| `web-ext` 10 | MPL-2.0 (dev tool) | Firefox run, lint, sign | **Adopt** (dev only). |
| WXT | MIT | Extension framework | **Not adopted**: plain Vite and our own manifest generator keep the build transparent. Re-evaluate if build complexity grows. |

All adopted runtime licences (MIT, ISC, Apache-2.0, and MPL-2.0 for PSL data via `tldts`) are compatible with NoAd's GPL-3.0-or-later licence (ADR-0011), with notices.

## 4. Filter-list licensing (to verify per entry in Phase 4)

| List family | Licence (as published, to be re-verified) | Plan |
|---|---|---|
| EasyList / EasyPrivacy / Fanboy | GPLv3 or CC BY-SA 3.0 (dual) | Bundled as separate data, attributed (CC BY-SA) |
| uBO filters | GPLv3 | Download-only unless redistribution terms are confirmed for aggregation |
| AdGuard filters | to verify | Download-only until verified |
| URLhaus (abuse.ch) | CC0 | Bundle / feed |
| Steven Black hosts | MIT (aggregated sources vary) | Download-only, per source |
| Phishing feeds (Phishing Army, OpenPhish community) | to verify (some non-commercial) | Download-only, opt-in |
| HaGeZi DNS lists | GPLv3 | Download-only |

Rule: **a list is bundled in a release package only if its licence explicitly permits redistribution.** Everything else is a catalogue entry that the user's browser downloads after the user opts in.
