# NoAd

A privacy-first content blocker, privacy and security platform for Chromium-based browsers and Firefox. It combines uBlock Origin-style filtering with filter-list management, DNS-style domain blocking, security protection, Reader Mode and developer tooling.

> **Version 1.0.0. Phases 1–10 complete.** Network and cosmetic filtering, list management, scriptlets, the element picker, the request logger with temporary rules, per-site settings and profiles, the blocked page and DNS section, (on Firefox) HTML filtering and CNAME uncloaking, threat lists, URL cleaning, browser privacy settings, page guards, the site security report, Reader view, the full dashboard, the rule editor with its simulator, the `noad` CLI, developer diagnostics and backup/export work, and are tested in Chromium, Edge and Firefox. Release packages are reproducible. What is limited or not done is listed in [PROJECT_STATUS.md](PROJECT_STATUS.md); the [final report](docs/FINAL_REPORT.md) sums up the release.
>
> NoAd does not claim full uBlock Origin parity. Its engine agrees with an independent engine on 99.987% of 213,114 test requests ([DIFFERENTIAL.md](docs/DIFFERENTIAL.md)); Chromium Standard enforces only what the browser's rule API can express ([FILTER_SYNTAX.md](docs/FILTER_SYNTAX.md)).

## Principles

Local-first · no telemetry · no account · no backend · transparent filtering decisions · least privilege · honest capability reporting per browser.

## Documentation

**Using NoAd**

| Document | |
|---|---|
| [User guide](docs/USER_GUIDE.md) | Install, first start, popup, dashboard, common tasks, shortcuts |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Ads still show, broken sites, lists, logger, Reader view, backups |
| [Installing NoAd Full](docs/INSTALL_FULL.md) | Policy install of the Chromium full-engine build |
| [Browser compatibility](docs/BROWSER_COMPATIBILITY.md) | What works in Chrome, Edge, Brave, Opera, Vivaldi and Firefox, and what was tested |
| [Filter syntax](docs/FILTER_SYNTAX.md) | Supported rule syntax, per build, with every diagnostic code |
| [Privacy](PRIVACY.md) | What NoAd stores, what it sends (only list downloads), how to delete it |
| [Security](SECURITY.md) | Reporting a vulnerability, trust boundaries, what is tested |
| [Permissions](docs/PERMISSIONS.md) | Every permission and why |
| [Privacy score](docs/PRIVACY_SCORE.md) | How the site privacy score is computed |
| [Changelog](CHANGELOG.md) | Changes per version |

**Working on NoAd**

| Document | |
|---|---|
| [Contributing](CONTRIBUTING.md) | Ground rules, set-up, conventions, releases |
| [Development](docs/DEVELOPMENT.md) | Build, load, run and release |
| [Architecture](docs/ARCHITECTURE.md) | Components, data flows, engine design, precedence, storage, security boundaries |
| [API](docs/API.md) | CLI commands and the extension's internal message API |
| [Testing](docs/TESTING.md) | Suites and current results |
| [Performance](docs/PERFORMANCE.md) and [benchmarks](docs/BENCHMARKS.md) | Measured budgets and engine benchmarks |
| [Differential test](docs/DIFFERENTIAL.md) | Agreement with an independent engine |
| [Licence audit](docs/LICENSE_AUDIT.md) | Licences of everything NoAd ships |
| [Feature list](docs/FEATURES.md) and [feature matrix](docs/FEATURE_MATRIX.md) | Every feature and its support per browser |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Phases 1–10 with exit criteria |
| [Final report](docs/FINAL_REPORT.md) | Release 1.0.0: what is done, partial, unsupported, tested and measured |
| [Risk register](docs/RISK_REGISTER.md), [research notes](docs/RESEARCH.md), [decision records](docs/adr/README.md) | |

## Quick start

```bash
pnpm install
pnpm build
```

`pnpm build` also builds the command-line tool: `node dist/cli/noad.mjs help` (validate lists, compile to DNR, test URLs, import and export, diagnose; see [apps/cli/README.md](apps/cli/README.md)).

Release packages are in [GitHub releases](https://github.com/0xViKi/noad/releases); `pnpm release` makes the same files locally. Install steps for each browser: [USER_GUIDE.md](docs/USER_GUIDE.md#1-install).

Or load `dist/chromium` unpacked (Developer Mode) or `dist/firefox` as a temporary add-on. For the full filtering engine on Chromium (every list rule, not only what DNR can express), install NoAd Full through browser policy instead: see [INSTALL_FULL.md](docs/INSTALL_FULL.md).

## Repository layout

`apps/` (extension, dashboard, CLI), `packages/` (one responsibility each, see [Architecture §3.1](docs/ARCHITECTURE.md#31-package-responsibilities)), `tests/`, `docs/`, `scripts/`.

## Licence

[GPL-3.0-or-later](LICENSE) (ADR-0011). Copyright © 2026 the NoAd contributors. Third-party code reused in NoAd keeps its original notices; filter lists keep their own licences.
