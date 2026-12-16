# @noad/scriptlets

uBlock Origin's scriptlets and redirect resources for NoAd (ADR-0013), and the code that delivers them.

- **Source:** `vendor/ublock/` holds uBlock Origin 1.77.4's files, unmodified, with `ublock.lock.json` (a SHA-256 per file). `pnpm ubo:update [tag]` refreshes them on purpose; builds never download anything and refuse a file whose hash differs.
- **Generation** (`src/generate.ts`, run by the extension build): one file per scriptlet, `scriptlets/<name>.js`, holding uBO's function and its dependencies and registering it under `<per-build key>:<name>`; resources copied to `war/`. `pnpm scriptlets:generate` rewrites the checked-in catalogue (`src/catalog.generated.ts`).
- **Catalogue** (`src/catalog.ts`): name and alias resolution (`ubo-` prefix, `.js` suffix), `+js(...)` and AdGuard `//scriptlet(...)` parsing, uBO's argument splitting, trust (`trusted-*` only from trusted lists), redirect resource maps for the DNR compiler.
- **Injection:** `runScriptlets` (`src/run.ts`) is the order-independent call protocol used at navigation commit; `buildUserScripts` (`src/user-scripts.ts`) turns a list plan into user-script registrations with an in-page dispatcher.

Licence: GPL-3.0 (uBlock Origin, Raymond Hill and contributors); see `THIRD_PARTY_NOTICES.md`.
