# noad

A privacy-first content blocker, privacy and security platform for Chromium-based browsers and Firefox. It combines uBlock Origin-style filtering with filter-list management, DNS-style domain blocking, security protection, Reader Mode and developer tooling.

> **Project status: Phase 1 (Research and Architecture) complete. No application code yet.**
> Nothing is installable yet. See [`PROJECT_STATUS.md`](PROJECT_STATUS.md) for what actually exists.

## Principles

Local-first · no telemetry · no account · no backend · transparent filtering decisions · least privilege · honest capability reporting per browser.

## Documentation

| Document | |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Components, data flows, engine design, precedence, storage, security boundaries |
| [Browser compatibility](docs/BROWSER_COMPATIBILITY.md) | Capability matrix for Chrome, Edge, Brave, Opera, Vivaldi and Firefox |
| [Feature matrix](docs/FEATURE_MATRIX.md) | Every planned feature with its support level and phase |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Phases 1–10 with exit criteria |
| [Risk register](docs/RISK_REGISTER.md) | |
| [Research notes](docs/RESEARCH.md) | API research, library and licence evaluation |
| [Decision records](docs/adr/README.md) | |

## Repository layout

`apps/` (extension, dashboard, CLI), `packages/` (one responsibility each, see [Architecture §3.1](docs/ARCHITECTURE.md#31-package-responsibilities)), `tests/`, `docs/`, `scripts/`.

## Licence

[Apache-2.0](LICENSE). This is a clean-room implementation. Third-party filter lists keep their own licences.
