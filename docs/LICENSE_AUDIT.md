# Licence audit

Audit for release 1.0.0 (2026-12-22). It answers the brief's licensing questions (§28): which
licences NoAd ships, whether they are compatible, and how this stays true.

## Result

| Item | Licence | Compatible with GPL-3.0-or-later | Shipped in |
|---|---|---|---|
| NoAd | GPL-3.0-or-later ([ADR-0011](adr/0011-relicense-gpl-3.md)) | — | all |
| React, React DOM, scheduler | MIT | yes | extension |
| valibot | MIT | yes | extension, CLI |
| tldts, tldts-core | MIT | yes | extension, CLI |
| CodeMirror 6 and its packages (`@codemirror/*`, `@lezer/*`, `style-mod`, `w3c-keyname`, `crelt`, `@marijn/find-cluster-break`) | MIT | yes | extension |
| Tailwind CSS base styles (compiled into the CSS) | MIT | yes | extension |
| `@mozilla/readability` | Apache-2.0 | yes (GPLv3 accepts Apache-2.0 code) | extension |
| Inter, JetBrains Mono, Space Grotesk, Orbitron, Chakra Petch, Oxanium, Audiowide (Fontsource; Audiowide has the Reserved Font Name "Audiowide", kept unmodified) | OFL-1.1 | yes (fonts may be bundled with any software; they are not sold alone) | extension |
| uBlock Origin scriptlets and redirect resources (1.77.4, vendored) | GPL-3.0 | yes (same licence) | extension |
| EasyList, EasyPrivacy, Fanboy's Annoyance | GPL-3.0 OR CC-BY-SA-3.0 | yes (taken under GPL-3.0) | extension (data) |
| uBlock filters (uAssets) | GPL-3.0 | yes | extension (data) |
| StevenBlack hosts, NoCoin, DurableNapkin Scam Blocklist | MIT | yes | extension (data) |
| URLhaus and phishing lists (malware-filter) | CC0-1.0 AND MIT | yes | extension (data) |
| HaGeZi's Fake, HaGeZi's Multi PRO | GPL-3.0 | yes (same licence) | extension (data) |
| AdGuard URL Tracking (uBO edition) | GPL-3.0 | yes (same licence) | extension (data) |

Peter Lowe's ad server list (pgl.yoyo.org) was checked and not bundled (2026-12-23): neither the
list nor its site (policy page, main page, formats page) states a licence or terms of use.

Threat lists checked and not bundled (2026-12-22): malware-filter's PUP list (its data is derived
from malware-discoverer "with permission", not under an open licence; its address also returned
404) and HaGeZi's Threat Intelligence Feeds (GPL-3.0, but 125,000 entries is over the 30,000-rule
limit of one DNR ruleset). Both can still be added by address as custom lists.

Development-only tools are not shipped and do not affect the licence of the packages: TypeScript,
Vite, Vitest, ESLint, Prettier, Playwright, web-ext (MPL-2.0), linkedom, fake-indexeddb, axe-core
(MPL-2.0) and Ghostery's adblocker (MPL-2.0, the differential-test oracle).

No proprietary code or assets are used. NoAd's engine, parser, compiler and UI are original work;
uBlock Origin code is used only where vendored with its licence (scriptlets and resources).

## Store requirements

NoAd is self-distributed (ADR-0004). If it is ever published in a store: the Chrome Web Store and
addons.mozilla.org accept GPL-3.0 extensions; AMO requires that the submitted source can rebuild
the package, which `pnpm release` and the deterministic packages allow.

## Obligations when distributing

- Give recipients the source (or a written offer) under the GPL: the release links the tagged
  source.
- Keep the notices. Every extension package contains `LICENSE`, `THIRD_PARTY_NOTICES.md` and the
  full licence text of each third-party component in `licenses/`. The CLI file (`noad-cli-*.mjs`)
  carries the licence texts of the packages it bundles in its header comment.
- Keep list headers: bundled lists keep their original headers, which name their licence.

## How it stays true

- `tests/integration/licenses.test.ts`:
  - computes every third-party package the extension ships from the dependency graph (not a hand
    list), and checks that each is in THIRD_PARTY_NOTICES.md with its licence, that its licence
    text is copied into the package (`SHIPPED_LICENSES` in `scripts/build-extension.ts`), and
    that its licence is one of MIT, Apache-2.0, OFL-1.1, BSD-2-Clause, BSD-3-Clause or ISC;
  - checks the CLI's bundled packages the same way;
  - checks each bundled list's header against the licence the catalogue records.
- `pnpm lists:update` refuses a list whose licence changed until the catalogue is reviewed.
- `pnpm ubo:update` checks the vendored uBlock Origin files against their recorded hashes.

## Finding fixed by this audit

`tldts` and `tldts-core` (MIT) were bundled but missing from THIRD_PARTY_NOTICES.md: the test used
a hand-kept list of transitive dependencies. Both are now listed with their licence texts, and the
test computes the list.
