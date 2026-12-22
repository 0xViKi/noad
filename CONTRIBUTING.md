# Contributing to NoAd

Thank you for helping. NoAd is a small, careful project: every feature must work, be tested in a
real browser where it can be, and be described honestly. This guide explains how to work on it.

## Ground rules

- **No telemetry, no remote code, least privilege.** A change that sends data, runs downloaded
  code, or adds a permission needs a strong reason, a line in
  [PERMISSIONS.md](docs/PERMISSIONS.md) or [PRIVACY.md](PRIVACY.md), and review.
- **Lists, imports and page content are untrusted data.** Validate them with a schema; never build
  HTML from strings; never evaluate them.
- **No placeholders and no invented numbers.** The UI shows measured data or says that it has
  none. Docs describe what exists; planned work is marked as planned.
- **Tests come with the change.** A bug fix comes with a regression test that fails without it
  (see [tests/regression/README.md](tests/regression/README.md)).
- Be respectful. Disagree about code, not people.

## Set up

Node.js 22 (`.nvmrc`), pnpm 10, Git 2.29 or newer (the repository uses SHA-256 object ids).

```bash
pnpm install
pnpm build
pnpm check
```

[DEVELOPMENT.md](docs/DEVELOPMENT.md) explains loading the extension and the repository
conventions; [ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the design;
[TESTING.md](docs/TESTING.md) explains each test suite.

## Making a change

1. Open an issue first for anything larger than a fix, so the approach can be agreed.
2. Work on a branch. Keep commits focused, with a message that says what changed and why.
3. Run, in this order:
   ```bash
   pnpm format
   pnpm check
   pnpm build
   pnpm test:browser
   ```
   and, when you touched Firefox paths, `pnpm test:firefox` (see TESTING.md for the browser
   paths).
4. Update the docs in the same change: FEATURES.md, PROJECT_STATUS.md, PERMISSIONS.md,
   PRIVACY.md, API.md (`tests/integration/api-doc.test.ts` checks the method table) and
   CHANGELOG.md (under "Unreleased").
5. Open a pull request. CI runs lint, typecheck, format check, unit, integration, security and
   regression tests, the dependency audit, both builds, Firefox lint, and the Chromium and Firefox
   browser suites.

## Code conventions

- TypeScript, strict, with explicit `.ts` import extensions and erasable syntax only.
- Only `packages/browser-adapters` touches `chrome` / `browser`. ESLint enforces this and forbids
  `eval`, `new Function`, `innerHTML` and similar sinks.
- Every package has one responsibility ([ARCHITECTURE §3.1](docs/ARCHITECTURE.md#31-package-responsibilities)).
  The filtering engine must stay testable without a browser.
- New message-API methods: see [API.md §2.4](docs/API.md#24-changing-the-api). Content scripts and
  framed pages get new methods only after a security review.
- UI text: short, plain sentences. Colours come from `packages/ui-components/src/tokens.ts`
  (contrast is tested).

## Filter syntax

NoAd reads ABP, uBlock Origin and AdGuard syntax ([FILTER_SYNTAX.md](docs/FILTER_SYNTAX.md)).
When you add support for an option, add parser tests, engine tests, DNR compile tests if it
affects Chromium Standard, and a line in FILTER_SYNTAX.md. The differential test
(`tests/differential`) must stay within its agreement threshold.

## Third-party code and licences

NoAd is GPL-3.0-or-later. A new runtime dependency must have a compatible licence and be listed
in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and in `SHIPPED_LICENSES`
(`scripts/build-extension.ts`); `tests/integration/licenses.test.ts` checks both. Vendored uBlock
Origin resources are updated only with `pnpm ubo:update`, after reviewing the upstream release.

## Releases

Maintainers only:

1. `pnpm version:set <x.y.z>` and move the "Unreleased" changelog entries under the new version.
2. Commit, then tag `v<x.y.z>` and push the tag.
3. The Release workflow checks, builds and packages everything and drafts a GitHub release with
   the packages, `SHA256SUMS` and `release.json`. Review the draft and publish it.

`pnpm release` does the same locally (artifacts in `artifacts/`). Packages are deterministic: the
same source and Node version give the same bytes.

## Security problems

Report them privately: see [SECURITY.md](SECURITY.md).
