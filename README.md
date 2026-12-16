# NoAd

A privacy-first content blocker, privacy and security platform for Chromium-based browsers and Firefox. It combines uBlock Origin-style filtering with filter-list management, DNS-style domain blocking, security protection, Reader Mode and developer tooling.

> **Project status: Phases 1–8 complete.** Network and cosmetic filtering, list management, scriptlets, the element picker, the request logger, per-site settings and profiles, the blocked page and DNS section, (on Firefox) HTML filtering and CNAME uncloaking, threat lists, URL cleaning, browser privacy settings, page guards, the site security report with a documented privacy score, Reader view, and the full dashboard (16 sections, statistics and tracker graph, activity log, notifications, command palette, breakage hints, opt-in list recommendations) work and are tested in Chromium and Firefox. Phases 9–10 (developer tooling, release) are not built yet. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what is verified and what is not.
> Build and load instructions: [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md). See [`PROJECT_STATUS.md`](PROJECT_STATUS.md) for what actually exists.

## Principles

Local-first · no telemetry · no account · no backend · transparent filtering decisions · least privilege · honest capability reporting per browser.

## Documentation

| Document | |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Components, data flows, engine design, precedence, storage, security boundaries |
| [Browser compatibility](docs/BROWSER_COMPATIBILITY.md) | Capability matrix for Chrome, Edge, Brave, Opera, Vivaldi and Firefox |
| [Feature list](docs/FEATURES.md) | Every feature, small ones included: done, planned, limited or not included |
| [Feature matrix](docs/FEATURE_MATRIX.md) | Per-browser support level and mechanism for each feature |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Phases 1–10 with exit criteria |
| [Risk register](docs/RISK_REGISTER.md) | |
| [Research notes](docs/RESEARCH.md) | API research, library and licence evaluation |
| [Decision records](docs/adr/README.md) | |
| [Development](docs/DEVELOPMENT.md) | Build, load and run the extension |
| [Testing](docs/TESTING.md) | Suites and current results |
| [Permissions](docs/PERMISSIONS.md) | Every permission and why |
| [Privacy score](docs/PRIVACY_SCORE.md) | How the site privacy score is computed |
| [Installing NoAd Full](docs/INSTALL_FULL.md) | Policy install of the Chromium full-engine build |

## Quick start

```bash
pnpm install
pnpm build
```

Then load `dist/chromium` unpacked (Developer Mode) or `dist/firefox` as a temporary add-on. For full uBlock Origin-level filtering on Chromium, install NoAd Full through browser policy instead: see [INSTALL_FULL.md](docs/INSTALL_FULL.md).

## Repository layout

`apps/` (extension, dashboard, CLI), `packages/` (one responsibility each, see [Architecture §3.1](docs/ARCHITECTURE.md#31-package-responsibilities)), `tests/`, `docs/`, `scripts/`.

## Licence

[GPL-3.0-or-later](LICENSE) (ADR-0011). Copyright © 2026 the NoAd contributors. Third-party code reused in NoAd keeps its original notices; filter lists keep their own licences.
