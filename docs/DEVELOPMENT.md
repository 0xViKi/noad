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
