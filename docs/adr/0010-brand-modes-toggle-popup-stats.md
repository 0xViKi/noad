# ADR-0010: Brand, protection modes, on/off controls and popup analytics

- Status: Accepted (product owner, 2026-12-15)

## Brand

- Product name **NoAd**, full name **Not One Ad Displayed**.
- Tagline: "No ads. No trackers. No compromises."
- Pillars: AD BLOCKING · PRIVACY · SECURITY · CONTROL.
- The wordmark is the split "NO|AD", with AD on a volt-yellow chip.
- Lowercase `noad` remains only in code identifiers: package scope `@noad/*`, the CLI command, the Firefox add-on ID `noad@noad-extension` and the repository name.
- Strings live in `packages/shared-types/src/brand.ts`.

## On/off controls

- **Global switch** (popup and dashboard): turns all filtering on or off.
  - Chromium: disables our static rulesets and dynamic rules (the rules stay stored).
  - Firefox: the blocking listener short-circuits to allow.
- **Per-site pause** (popup): turns filtering off for the current site only. This is precedence tier 0 (`allowAllRequests` for the site's frames on Chromium). Sites can be resumed from the popup and the dashboard.
- A switch never changes silently. Every change is recorded in the activity history.

## Protection modes

These are a single 4-stop selector in the popup and dashboard. Custom and Allowlist-only modes are offered in the dashboard on top of these.

| Mode | Network lists and policies | Arrives |
|---|---|---|
| Light | Ads (EasyList) | Phase 3 |
| Medium (default) | Light + trackers (EasyPrivacy) | Phase 3 |
| Strong | Medium + annoyances, cookie notices, social widgets; malware and phishing domain lists | lists in Phase 3/4; cosmetic and scriptlet parts in Phase 5 |
| Aggressive | Strong + third-party scripts and frames blocked by default, hosts/DNS lists, fingerprint mitigation | 3P policy in Phase 3; fingerprinting in Phase 6 |

Each mode's description in the UI lists what is *active now* separately from what is *pending a later phase*. URL tracking-parameter removal (originally proposed for Medium) needs `$removeparam` support, which comes with the compiler in Phase 3 where DNR allows it.

## Popup analytics

All values come from real, locally recorded blocking events:
- blocked on this page (split into ads and trackers, classified by the matching list's category);
- blocked today and in total;
- a 7-day sparkline;
- the top blocked third-party domain on this page.

Before any data exists, the popup shows an empty state, never sample numbers.

## Sequencing

All three features ship **with Phase 3**, so they control and count real filtering from their first release.
