# Project Status

_Last updated: 2026-12-15. Current phase: **2, Project foundation (complete for review)**. Next: Phase 3, Filtering engine._

## What works today (verified)

| Item | Verification |
|---|---|
| Monorepo: pnpm workspace, strict TypeScript, ESLint (with architecture and security rules), Prettier, Vitest, Playwright | `pnpm check` passes |
| `shared-types`: config schema v1, RPC contract with per-method sender permissions, diagnostic code registry | unit tests |
| `browser-adapters`: typed API facade, capability probe (reads DNR limits, permissions and API presence live), RPC server/client with sender classification and schema validation, storage drivers, permission helpers | unit tests + Chromium browser test |
| `storage`: config repository with migration runner, corruption backup and reset, newer-version read-only protection, serialised writes, bounded backups | unit tests |
| `core`: background wiring (RPC handlers, onboarding on first install) | unit tests + browser test |
| `ui-components`: design tokens (dark and light, cyberpunk-inspired), theme application with OS-follow, Panel / Button / LevelBadge / StatusDot / Wordmark | WCAG AA contrast tests for every text/background pair |
| Extension builds for `chromium` and `firefox` from one manifest generator | `pnpm build` |
| Popup: honest status ("Filtering is not active yet"), live site-access state, capability summary | Chromium browser test |
| Onboarding page: grant all-sites access, theme choice (persisted), finish setup (persisted), full capability report with live DNR budget | Chromium browser test (except the native permission prompt) |
| Packaging: `artifacts/noad-chromium-0.1.0.zip`, `artifacts/noad-firefox-0.1.0.zip` (unsigned) | `pnpm package` |
| CI workflow: format, lint, typecheck, unit tests, prod dependency audit, build, package, web-ext lint, Chromium smoke tests, artifact upload | passing on GitHub Actions (run 49553700213), with a manual SHA-256 checkout step |

## Partially done

| Item | Gap |
|---|---|
| Firefox build | Builds and passes `web-ext lint` (0 errors). **Not yet loaded in a real Firefox by an automated test.** No Firefox binary in the build container. A web-ext + Marionette smoke test is planned. |
| Chromium-family coverage | Tested only on bundled Chromium 158. Edge, Brave, Opera and Vivaldi can be run locally with `NOAD_BROWSER_PATH`, but haven't been. |
| Storage drivers | `storage.local`/`session` key-value drivers only. The IndexedDB driver (lists, snapshots, stats) comes with Phase 3/4. |

## Not started

Everything in Phases 3–10. In particular, **NoAd does not block anything yet.**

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

- Chromium runtime list updates will be bound by the DNR dynamic budget (30,000; 5,000 unsafe; 1,000 regex). This was confirmed live in Chromium 158.
- Release Firefox cannot permanently install the unsigned build. Use a temporary add-on, or Developer Edition, Nightly or ESR.
- Bundle size is 688 KB per target, of which ~420 KB is fonts. Subsetting is a Phase 8 task.

## Open bugs

None known.

## Test coverage

90 unit tests and 6 Chromium browser tests, all passing. See `docs/TESTING.md`.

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
