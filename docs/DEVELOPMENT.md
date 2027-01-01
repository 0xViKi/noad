# Development

## Prerequisites

- Node.js 22 (`.nvmrc`)
- pnpm 10 (`corepack enable` or a standalone install)

```bash
pnpm install
```

## Common commands

| Command | What it does |
|---|---|
| `pnpm build` | Builds `dist/chromium` and `dist/firefox` |
| `pnpm build:dev` | Unminified builds with source maps |
| `pnpm package` | Builds both, then zips them to `artifacts/noad-<target>-<version>.zip` |
| `pnpm check` | Typecheck, lint, format check, unit tests |
| `pnpm test` | Unit and integration tests (Vitest) |
| `pnpm test:browser` | Chromium smoke tests (Playwright). Needs `pnpm build:chromium` first |
| `pnpm lint:firefox` | Mozilla `web-ext lint` on `dist/firefox` |
| `pnpm test:firefox` | Firefox end-to-end tests (needs `NOAD_FIREFOX` and `NOAD_GECKODRIVER`, see TESTING.md) |
| `pnpm build:chromium-full` / `pnpm package:full` | Chromium Full build; package with policy files (needs `keys/noad-full.pem`) |
| `pnpm build:cli` | The `noad` CLI in `dist/cli/noad.mjs` |
| `pnpm release` | Everything a release ships, in `artifacts/` (see [Releasing](#releasing)) |
| `pnpm version:set <x.y.z>` | Sets the version of the extension and the CLI |

## Loading the extension

**Chrome, Edge, Brave, Opera, Vivaldi**
1. `pnpm build:chromium`
2. Open `chrome://extensions` (Edge: `edge://extensions`), enable **Developer mode**.
3. **Load unpacked**, then select `dist/chromium`.

**Firefox** (unsigned, see ADR-0004)
- Any Firefox, temporary until restart: `about:debugging#/runtime/this-firefox`, then **Load Temporary Add-on…**, then pick `dist/firefox/manifest.json`. Or run `npx web-ext run -s dist/firefox`.
- Permanent: Firefox Developer Edition, Nightly or ESR, with `xpinstall.signatures.required` set to `false` in `about:config`. Then install `artifacts/noad-firefox-<version>.zip` from `about:addons` (gear icon, **Install Add-on From File**).

## Repository conventions

- Workspace packages export TypeScript source directly (`"exports": "./src/index.ts"`). Vite, Vitest and `tsc` consume it, so there is no per-package build.
- Relative imports use explicit `.ts`/`.tsx` extensions, and only erasable TypeScript syntax is allowed (`erasableSyntaxOnly`). Build scripts therefore run directly with Node's type stripping (`node scripts/build-extension.ts`).
- ESLint enforces the architecture:
  - only `packages/browser-adapters` may reference `chrome` / `browser`;
  - `eval`, `new Function`, `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `dangerouslySetInnerHTML` are forbidden.
- Colours live in `packages/ui-components/src/tokens.ts`. Contrast is enforced by tests, so add a colour there, never inline.
- Extension icons are generated from `apps/extension/assets/icon.svg` with `node scripts/render-icons.mjs`.

## Git object format

This repository uses Git's **SHA-256** object format (commit IDs are 64 hex characters). `actions/checkout` does not support it, so CI uses a manual checkout step (`.github/workflows/ci.yml`). Local clones need Git 2.29 or newer.

## Releasing

A release is a Git tag `v<x.y.z>`. The version comes from `apps/extension/package.json`.

1. Move the CHANGELOG "Unreleased" entries under `## [x.y.z] - <date>`.
2. `pnpm version:set x.y.z` (extension, CLI and `CLI_VERSION`); commit.
3. Tag `vx.y.z` and push the tag. `.github/workflows/release.yml` then:
   - checks that the tag equals the version and that CHANGELOG has its section;
   - runs `pnpm check`, the dependency audit, and all builds;
   - packages (`scripts/package-extension.ts`, `scripts/package-full.ts`);
   - builds Chromium Full only if the `NOAD_FULL_KEY_PEM` secret is set (the key is written to the
     runner's temporary folder and deleted after use);
   - signs the Firefox build as an unlisted add-on if `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` are set
     (`scripts/sign-firefox.ts`; addons.mozilla.org signs it but does not list it);
   - writes `SHA256SUMS`, `release.json` and `RELEASE_NOTES.md`, and drafts a GitHub release.
4. Review the draft release and publish it.

Local equivalent: `SOURCE_DATE_EPOCH=315532800 pnpm release`. Chromium Full is included when
`keys/noad-full.pem` exists.

### Release files

| File | Content |
|---|---|
| `noad-chromium-<v>.zip` | Chromium Standard (Chrome, Edge, Brave, Opera, Vivaldi): unzip and load unpacked |
| `noad-firefox-<v>.zip` | Firefox (unsigned) |
| `noad-firefox-<v>-signed.xpi` | Firefox, signed by AMO (only when the AMO secrets are set) |
| `noad-full/` | Chromium Full: `noad-full.crx`, `updates.xml`, `policy.json`, install scripts for Linux, macOS and Windows, `extension-id.txt` ([INSTALL_FULL.md](INSTALL_FULL.md)) |
| `noad-cli-<v>.mjs` | The `noad` CLI, one file (Node 22) |
| `SHA256SUMS`, `release.json`, `RELEASE_NOTES.md` | Hashes, build facts (version, commit, Node), and the notes: `docs/releases/<v>.md` with picture links to the tag `v<v>`, else the CHANGELOG section |

### Reproducible packages

The same source and Node version give the same bytes:
- builds have no time stamps or random values (the scriptlet key comes from the build id);
- `scripts/zip.ts` writes ZIP files with sorted entries, a fixed time
  (`SOURCE_DATE_EPOCH`, else 1980-01-01) and fixed file modes, and leaves out `_metadata/` (written by
  Chromium into an unpacked folder) and dot-files;
- the CRX signature (RSA PKCS #1 v1.5) is deterministic.

Check: run `pnpm release` twice and compare `artifacts/SHA256SUMS`.
`tests/integration/release.test.ts` checks the ZIP writer and the package checks
(`scripts/release-lib.ts`): every file the manifest names exists, the manifest equals the source,
and no source maps, keys or `.env` files are packaged.

