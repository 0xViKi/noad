# Vendored from uBlock Origin

Unmodified files from [uBlock Origin](https://github.com/gorhill/uBlock) 1.77.4 (commit `107ff911f2c091fb38ef9b3d3c7e84e2d0eb18fa`),
Copyright (C) Raymond Hill and contributors, GPL-3.0 (see `LICENSE.txt`).

- `src/js/resources/`: scriptlets (`##+js(...)`), with the helpers they import.
- `src/web_accessible_resources/`: redirect resources (`$redirect=`), listed in
  `src/js/redirect-resources.js`.

Refreshed only on purpose with `node scripts/update-ubo-resources.ts <tag>`.
The build checks every file against `ublock.lock.json` and turns them into
injectable files (`scripts/build-scriptlets.ts`); nothing here is edited.
