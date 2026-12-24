# Third-party notices

NoAd is licensed under GPL-3.0-or-later (`LICENSE`). It ships the third-party components below, each under its own licence. Every build copies this file, NoAd's `LICENSE` and the full licence text of each component into the extension (`licenses/`). `tests/integration/licenses.test.ts` checks that every bundled list and every runtime dependency is listed here with its licence.

## Filter lists

Bundled as data snapshots in `lists/` (Firefox and Chromium Full) and compiled into DNR rulesets in `rulesets/` (Chromium). Each snapshot keeps its original header. Installs update them from the same sources. Licences are checked against each list's own header when snapshots are refreshed (`pnpm lists:update` refuses a changed licence until the catalogue is reviewed).

| List | Authors | Licence | Licence statement | Source |
|---|---|---|---|---|
| EasyList | The EasyList authors | GPL-3.0 OR CC-BY-SA-3.0 | https://easylist.to/pages/licence.html | https://easylist.to/ |
| EasyPrivacy | The EasyList authors | GPL-3.0 OR CC-BY-SA-3.0 | https://easylist.to/pages/licence.html | https://easylist.to/ |
| Fanboy's Annoyance List | The EasyList authors | GPL-3.0 OR CC-BY-SA-3.0 | https://easylist.to/pages/licence.html | https://easylist.to/ |
| uBlock filters – Unbreak | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Quick fixes | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Ads | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Privacy | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Badware risks | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Cookie notices | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Other annoyances | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| uBlock filters – Block outsider intrusion into LAN | uBlock Origin contributors (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE | https://github.com/uBlockOrigin/uAssets |
| AdGuard URL Tracking (tracking parameters) | AdGuard Software Ltd and contributors | GPL-3.0 | https://github.com/AdguardTeam/AdguardFilters/blob/master/LICENSE | https://github.com/AdguardTeam/AdguardFilters |
| StevenBlack unified hosts | Steven Black and the sources it merges | MIT | https://github.com/StevenBlack/hosts/blob/master/license.txt | https://github.com/StevenBlack/hosts |
| Online Malicious URL Blocklist (URLhaus) | Ming Di Leom (malware-filter); data from URLhaus (abuse.ch) | CC0-1.0 AND MIT | https://gitlab.com/malware-filter/urlhaus-filter#license | https://gitlab.com/malware-filter/urlhaus-filter |
| Phishing URL Blocklist (PhishTank, OpenPhish, IPThreat) | Ming Di Leom (malware-filter); data from PhishTank, OpenPhish and IPThreat | CC0-1.0 AND MIT | https://gitlab.com/malware-filter/phishing-filter#license | https://gitlab.com/malware-filter/phishing-filter |
| HaGeZi's Fake (scams, fake shops, traps) | Gerd Hagezi and contributors | GPL-3.0 | https://github.com/hagezi/dns-blocklists/blob/main/LICENSE | https://github.com/hagezi/dns-blocklists |
| HaGeZi's Multi PRO (ads, trackers, telemetry, scams) | Gerd Hagezi and contributors | GPL-3.0 | https://github.com/hagezi/dns-blocklists/blob/main/LICENSE | https://github.com/hagezi/dns-blocklists |
| Scam Blocklist by DurableNapkin | durablenapkin and contributors | MIT | https://github.com/durablenapkin/scamblocklist/blob/master/LICENSE | https://github.com/durablenapkin/scamblocklist |
| NoCoin (cryptomining scripts) | Hosh Sadiq and contributors | MIT | https://github.com/hoshsadiq/adblock-nocoin-list/blob/master/LICENSE | https://github.com/hoshsadiq/adblock-nocoin-list |

NoAd's own lists are not third-party: NoAd – ad domains, NoAd – trackers, NoAd – malware and scams and NoAd – crypto miners (`filters/` in NoAd's repository), GPL-3.0-or-later as NoAd (https://github.com/0xViKi/noad/blob/main/LICENSE). They are listed here because they ship and update the same way as the lists above.

The StevenBlack list states no licence in its header; its repository licence (MIT, checked 2026-12-16) applies. It merges hosts from other projects, which the repository credits in its readme.

The malware-filter lists (URLhaus, phishing) are dedicated to the public domain (CC0-1.0); the scripts that build them are MIT. NoAd bundles their domain-level editions. The full licence texts of the MIT and CC0 lists are in `licenses/list-<id>.txt` (from `apps/extension/lists/licenses/`).

## Software and fonts

| Component | Version | Licence | Copyright |
|---|---|---|---|
| `react` | 19.3 | MIT | Meta Platforms, Inc. and affiliates |
| `react-dom` | 19.3 | MIT | Meta Platforms, Inc. and affiliates |
| `scheduler` (used by React DOM) | 0.28 | MIT | Meta Platforms, Inc. and affiliates |
| `valibot` | 1.6 | MIT | Fabian Hiller |
| `@fontsource-variable/inter` (Inter) | 5.3 | OFL-1.1 | 2016 The Inter Project Authors |
| `@fontsource-variable/jetbrains-mono` (JetBrains Mono) | 5.3 | OFL-1.1 | 2020 The JetBrains Mono Project Authors |
| `@fontsource-variable/space-grotesk` (Space Grotesk) | 5.3 | OFL-1.1 | 2020 The Space Grotesk Project Authors |
| `@fontsource-variable/orbitron` (Orbitron; Appearance font choice) | 5.3 | OFL-1.1 | 2018 The Orbitron Project Authors |
| `@fontsource-variable/oxanium` (Oxanium; Appearance font choice) | 5.3 | OFL-1.1 | 2019 The Oxanium Project Authors |
| `@fontsource/chakra-petch` (Chakra Petch; Appearance font choice) | 5.3 | OFL-1.1 | 2018 The Chakra Petch Project Authors |
| `@fontsource/audiowide` (Audiowide; Appearance font choice) | 5.3 | OFL-1.1 | 2012 Brian J. Bonislawsky DBA Astigmatic (AOETI), Reserved Font Name "Audiowide" |
| `@fontsource-variable/literata` (Literata; Reader view serif, in `reader-fonts/serif.js`) | 5.3 | OFL-1.1 | 2017 The Literata Project Authors |
| `@fontsource-variable/atkinson-hyperlegible-next` (Atkinson Hyperlegible Next; Reader view sans, in `reader-fonts/sans.js`) | 5.3 | OFL-1.1 | 2020-2024 The Atkinson Hyperlegible Next Project Authors |
| `tailwindcss` (base styles compiled into the CSS) | 4 | MIT | Tailwind Labs, Inc. |
| `@mozilla/readability` (Reader view extraction, in `reader.js`) | 0.6 | Apache-2.0 | 2010 Arc90 Inc; Mozilla and contributors |
| `@codemirror/state` | 6.7 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/view` (Rules editor) | 6.44 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/commands` | 6.11 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/language` | 6.13 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/autocomplete` | 6.20 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/lint` | 6.9 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@codemirror/search` | 6.7 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@lezer/highlight` | 1.2 | MIT | 2018 by Marijn Haverbeke and others |
| `@codemirror/streamparser` | 6.0 | MIT | 2018-2021 by Marijn Haverbeke and others |
| `@lezer/common` | 1.5 | MIT | 2018 by Marijn Haverbeke and others |
| `@lezer/lr` | 1.4 | MIT | 2018 by Marijn Haverbeke and others |
| `style-mod` | 4.1 | MIT | 2018 by Marijn Haverbeke and others |
| `w3c-keyname` | 2.2 | MIT | 2016 by Marijn Haverbeke and others |
| `crelt` | 1.0 | MIT | 2020 by Marijn Haverbeke |
| `@marijn/find-cluster-break` | 1.0 | MIT | 2024 by Marijn Haverbeke |
| `tldts` (registrable domains: filter engine, security checks) | 7.6 | MIT | 2017 Thomas Parisot, 2018 Rémi Berson |
| `tldts-core` (used by `tldts`) | 7.6 | MIT | 2017 Thomas Parisot, 2018 Rémi Berson |

## Scriptlets and redirect resources

NoAd's scriptlets (`+js(...)` filters) and redirect resources (`$redirect=`, `$redirect-rule=`) are uBlock Origin's, vendored unmodified from a pinned release: uBlock Origin 1.77.4, Copyright (C) Raymond Hill and contributors, licensed GPL-3.0 (https://github.com/gorhill/uBlock/blob/master/LICENSE.txt). The files are in `vendor/ublock/`, with a SHA-256 for each in `vendor/ublock/ublock.lock.json`; the build checks every hash before it generates `scriptlets/` and `war/` in the extension, and fails if one differs. Its licence text ships as `licenses/ublock-origin.txt`. `pnpm ubo:update` refreshes the vendored files from a release tag.

Tools used only to build or test NoAd (TypeScript, Vite, ESLint, Vitest, Playwright, Ghostery's adblocker as a test oracle, and others) are not shipped and are not listed.
