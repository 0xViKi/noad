# Testing

## Suites

| Suite | Location | Runner | Runs in CI |
|---|---|---|---|
| Unit | `packages/*/src/**/*.test.ts` | Vitest | yes |
| Integration | `tests/integration` | Vitest | yes (none yet) |
| Regression | `tests/regression` | Vitest | yes (none yet) |
| Browser (Chromium) | `tests/browser/*.chromium.spec.ts` | Playwright | yes |
| Browser (Firefox) | planned: web-ext + Selenium/Marionette | n/a | **not yet** |
| Firefox static checks | `web-ext lint` | web-ext | yes |
| Performance | `tests/performance` | n/a | from Phase 3 |

## Running

```bash
pnpm test
```

```bash
pnpm build:chromium && pnpm test:browser
```

To test another Chromium-family browser, point `NOAD_BROWSER_PATH` at its executable:

```bash
NOAD_BROWSER_PATH=/usr/bin/microsoft-edge pnpm test:browser
```

## Current results (2026-12-15, Linux container)

- Unit: 6 files, 90 tests, all passing (schemas, RPC security, capability probe, migrations, config repository, background wiring, colour contrast).
- Chromium smoke (bundled Chromium 158): 6 tests, all passing. They cover background start, onboarding on install, popup status, the live capability report (DNR limits read from the browser), theme persistence, onboarding persistence, and that web pages have no channel to the extension.
- `web-ext lint` (Firefox build): 0 errors, 4 expected warnings:
  - 2× `data_collection_permissions`: unknown to Firefox 128–139, which ignore the key; it is required for current AMO policy.
  - 2× `UNSAFE_VAR_ASSIGNMENT` inside React DOM's internal code. Our code cannot use `innerHTML`; ESLint forbids it.
- Not yet tested: Firefox runtime, Edge, Brave, Opera, Vivaldi. No Firefox binary is available in the build container. Edge, Brave, Opera and Vivaldi need local runs with `NOAD_BROWSER_PATH`.

## Known gaps in automated coverage

- The "Grant access to all sites" button triggers a native browser permission prompt that Playwright cannot click. The probe logic for granted states is unit-tested with fakes instead.
