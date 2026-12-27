<div align="center">

<img src="docs/assets/banner.png" alt="NoAd: Not One Ad Displayed. No ads. No trackers. No compromises. Ad blocking, privacy, security, control." width="100%">

<br>

<a href="CHANGELOG.md"><img src="docs/assets/badges/version.svg" alt="Version 4.0.5 ZENITH"></a>
<a href="LICENSE"><img src="docs/assets/badges/licence.svg" alt="Licence GPL-3.0-or-later"></a>
<a href="docs/BROWSER_COMPATIBILITY.md"><img src="docs/assets/badges/chromium.svg" alt="Chromium MV3, 128 or later"></a>
<a href="docs/BROWSER_COMPATIBILITY.md"><img src="docs/assets/badges/firefox.svg" alt="Firefox 128 or later"></a>
<a href="PRIVACY.md"><img src="docs/assets/badges/telemetry.svg" alt="Telemetry: none"></a>

**A privacy-first content blocker for Chromium-based browsers and Firefox.**<br>
Its own filtering engine, uBlock Origin–style lists and scriptlets, site security checks,<br>
Reader view and developer tools. Local-first, with no account, no server and no telemetry.

[**Install**](#-install) · [**Features**](#-features) · [**Help test NoAd**](#-help-test-noad) · [**Modes**](#-modes) · [**Builds**](#-three-builds) · [**Docs**](#-documentation) · [**Develop**](#-develop) · [**Credits**](#-credits)

</div>

<br>

<img src="docs/assets/popup.png" alt="Three NoAd popups on the same page, 8 requests blocked: the Simple view in lime, the Advanced Page view in cyan, and the Advanced Security view in violet" width="100%">

<sub>The popup on a local test page with 8 blocked requests: the Simple view, and the Page and Security views of Advanced, in three accent colours and panel shapes.</sub>

## ◆ Install

NoAd is not in a browser store yet. Download it from the [**latest release**](https://github.com/0xViKi/noad/releases/latest).

**Chrome, Edge, Brave, Opera, Vivaldi (128+)**

1. Download `noad-chromium-<version>.zip` and unzip it into a folder that you keep.
2. Open `chrome://extensions` (Vivaldi: `vivaldi://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder.

**Firefox (128+)**

1. Download `noad-firefox-<version>.zip` (or the `-signed.xpi` when the release has one: open it in Firefox).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the ZIP. Firefox removes a temporary add-on when it closes.

The setup opens by itself. It has five steps, and **Skip: use recommended** sets the protection for you.

<img src="docs/assets/setup.png" alt="The first setup, step 1 of 5: Recommended, Maximum or My choice, and a line for each kind of protection" width="100%">

Update: replace the files in the folder with the new ones and click the reload button on the extensions page. Your settings stay.

<details>
<summary>Build from source</summary>

Node 22+ and pnpm 10:

```bash
git clone https://github.com/0xViKi/noad.git
```

```bash
cd noad && pnpm install && pnpm build
```

Then load `dist/chromium` (Chromium browsers) or `dist/firefox/manifest.json` (Firefox) as above. Chromium Full: [INSTALL_FULL.md](docs/INSTALL_FULL.md).

</details>

<details>
<summary>No animations on the dashboard?</summary>

NoAd follows your system's reduce-motion option. Turn animations on, then restart the browser:

- **Windows 11:** Settings → Accessibility → Visual effects → **Animation effects** on.
- **Windows 10:** Settings → Ease of Access → Display → **Show animations in Windows** on.
- **macOS:** System Settings → Accessibility → Display → **Reduce motion** off.
- **Linux (GNOME):** Settings → Accessibility → **Reduce animation** off.

</details>

More help: [USER_GUIDE.md](docs/USER_GUIDE.md#1-install) · problems: [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## ◆ Features

<table>
<tr>
<td width="50%" valign="top">

### 🛡️ Blocking
- Network filtering with EasyList / ABP syntax, uBlock Origin extensions and an AdGuard subset
- **Pop-up guard**: closes ad tabs that open when you click a player or an empty part of the page, and stops pages that send their own tab to an ad; a short notice says what was closed and why. Links that a site opens from a button through its own tracking link still work
- Cosmetic filtering, procedural selectors, **Banish** (hide an element for good) and **Snooze** (hide it until the page reloads)
- uBlock Origin's **99 scriptlets and 48 redirect resources** (uBO 1.77.4, hash-locked); run before the page's own scripts when user scripts are allowed
- **Per-site mode**, pause, script block and site settings
- **Filter list manager**: safe updates, version history, rollback, custom lists, uBO and AdGuard backup import
- **NoAd lists**: domains the big lists miss (ads, trackers, malware, crypto miners), kept in [`filters/`](filters/) and updated every 24 hours

</td>
<td width="50%" valign="top">

### 🔒 Privacy and security
- **Clean links**: tracking parameters removed, and tracking links from Google, Facebook, Instagram, YouTube and Outlook go straight to the real page
- Browser privacy settings (WebRTC, third-party cookies and more), changed from NoAd
- **Password warning** before you type on a look-alike, unencrypted or new site
- **Blocked page** with the reason and **Proceed once**; in a private window NoAd takes you back and says why
- Page guards: scam pages, clipboard, canvas fingerprint noise, common WebGL and hardware values, notification prompts
- Session-recorder warning or block, HTTPS upgrade, download checks
- **Site security report** and privacy score, look-alike domain warnings, threat lists
- CNAME uncloaking and HTML filtering (Firefox)
- All data stays in the browser; the only network traffic is list downloads ([PRIVACY.md](PRIVACY.md))

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 📊 Insight
- **Live feed** and blocked domains for each page, with a one-click site exception
- Statistics by category (ads, trackers, threats), 30-day history
- **Request logger** with the rule and list that decided each request, and temporary rules
- **Messages** in the popup: blocked pop-ups, blocked pages and password warnings of this session, with the reason and the buttons
- Activity log and notifications

</td>
<td width="50%" valign="top">

### 🧰 Tools
- **Rule editor** with highlighting, linting, explanations and version history
- **Simulator**: what each build does with a request, and why
- **`noad` CLI**: validate, compile to DNR, test URLs, import/export, diagnose, add to the NoAd lists
- **Reader view** in a closed shadow root, with a Contents bar that tracks your place
- Backups, profiles, command palette (<kbd>Ctrl</kbd>+<kbd>K</kbd>)

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🎨 Your look
- Dark, Light, System or **High contrast**; seven neon **accent colours**, also on the toolbar icon, badge, logo and Reader view
- Three heading fonts, four panel shapes (also on the popup, Snooze, Banish and the pop-up notice), three switch styles, four mode pickers
- Six animated **power buttons**: Hex ring, Reactor core, Hex swarm, Shield lock, Stargate and Sunrise
- Motion Full, Reduced or Off: a background sweep, a marker trail, growing charts, counting numbers, hover glow and a surge in the popup
  (no animations? turn on your system's animations, see [Install](#-install))
- Popup: Simple or Advanced, the view it opens on, text size, Card or Slim notice
- **Reader theme**: eight, from Paper to Cyberpunk
- Live previews of the popup, the dashboard and Reader view; Reset with Undo
- Every choice is also in the first setup

</td>
<td width="50%" valign="top">

### ⏻ Power
- **NoAd on all sites** in Overview → Power
- Off for 15 minutes, 1 hour, until the browser restarts, or until you turn it on
- Turns on again by itself, with an Activity entry and an optional notification
- A banner on every dashboard section and a grey toolbar icon while it is off

</td>
</tr>
</table>

Every feature and its support per browser: [FEATURES.md](docs/FEATURES.md).

<br>

<img src="docs/assets/dashboard.png" alt="The dashboard Overview: today's blocks by category, the Power panel with the Hex ring switch and the choice of how long NoAd stays off, protection mode and totals" width="100%">

<img src="docs/assets/appearance.png" alt="Dashboard → Appearance: a picture for each theme, accent colour swatches, the toolbar icon in its three states, and live previews of the popup, the dashboard and Reader view" width="100%">

<img src="docs/assets/power.png" alt="The six power buttons in lime: Hex ring, Reactor core, Hex swarm, Shield lock, Stargate and Sunrise" width="70%">

<sub>The six power buttons. Each one has its own start, movement and power-down.</sub>

<img src="docs/assets/notice.png" alt="The pop-up notice at the bottom right of a page: Pop-up blocked, the address, the reason, Open once, Allow on this site, Don't show again, and a 5-second countdown bar" width="100%">

## ◆ Help test NoAd

NoAd 4.0 is ready for daily use, and it needs more real sites and more browsers than one person can test. You can help:

1. Use it for a few days as your only blocker (two blockers at once hide each other's faults).
2. When an ad stays, a pop-up opens or a site breaks, [**open an issue**](https://github.com/0xViKi/noad/issues/new) with the site's address, your browser and its version, the mode (Light to Aggressive), and what you saw.
3. For a broken site, first try **Broken?** in the popup and say which fix helped.

NoAd sends no reports by itself. Leave private addresses and personal data out of an issue: issues are public.

## ◆ Modes

One control, four levels. Set it for all sites, or save a mode for one site (for example, Strong on a video site and Light on a shop).

| Mode | Blocks |
|---|---|
| **Light** | Ads, plus the fixes that keep sites working. |
| **Medium** · *default* | Light, plus trackers, analytics and badware (scam and malware) sites. |
| **Strong** | Medium, plus annoyances and cookie notices. |
| **Aggressive** | Strong, plus hosts lists and all third-party scripts and frames. Expect some sites to break. |

## ◆ Three builds

| | **Chromium Standard** | **Chromium Full** | **Firefox** |
|---|---|---|---|
| Browsers | Chrome, Edge, Brave, Opera, Vivaldi (128+) | Chromium browsers installed by policy: verified on Linux Chrome; Windows and macOS need a managed machine | Firefox 128+ |
| Engine | Declarative rules (DNR) | NoAd's engine via `webRequest`, DNR backstop | NoAd's engine via `webRequest` |
| Filter coverage | What DNR can express (about uBlock Origin Lite, extended) | Every supported rule (about classic uBlock Origin) | Every supported rule, plus CNAME uncloaking and HTML filtering |
| Install | Load unpacked | Policy ([INSTALL_FULL.md](docs/INSTALL_FULL.md)) | Temporary add-on, or unsigned on Developer Edition / Nightly / ESR |

NoAd does not claim full uBlock Origin parity. Its engine agrees with an independent engine on **99.964% of 213,171** test requests ([DIFFERENTIAL.md](docs/DIFFERENTIAL.md)). What each build can and cannot do is reported in the extension and in [FILTER_SYNTAX.md](docs/FILTER_SYNTAX.md).

## ◆ Principles

<table>
<tr>
<td align="center" width="16%"><b>Local-first</b><br><sub>All settings and statistics stay in the browser</sub></td>
<td align="center" width="16%"><b>No telemetry</b><br><sub>No account, no server, no analytics</sub></td>
<td align="center" width="16%"><b>Transparent</b><br><sub>Every block shows its rule and list</sub></td>
<td align="center" width="16%"><b>Least privilege</b><br><sub>Optional permissions, asked when needed</sub></td>
<td align="center" width="16%"><b>Honest</b><br><sub>Limits reported per browser</sub></td>
<td align="center" width="16%"><b>No remote code</b><br><sub>Scriptlets ship with the extension</sub></td>
</tr>
</table>

## ◆ Documentation

<table>
<tr>
<td valign="top" width="50%">

**Using NoAd**

- [User guide](docs/USER_GUIDE.md): install, popup, dashboard, tasks, shortcuts
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Browser compatibility](docs/BROWSER_COMPATIBILITY.md)
- [Filter syntax](docs/FILTER_SYNTAX.md), per build
- [Installing NoAd Full](docs/INSTALL_FULL.md)
- [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Permissions](docs/PERMISSIONS.md)
- [Privacy score](docs/PRIVACY_SCORE.md)
- [Release notes 4.0.5](docs/releases/4.0.5.md) · [Changelog](CHANGELOG.md)

</td>
<td valign="top" width="50%">

**Working on NoAd**

- [Contributing](CONTRIBUTING.md) · [Development](docs/DEVELOPMENT.md)
- [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md)
- [Testing](docs/TESTING.md) · [Performance](docs/PERFORMANCE.md) · [Benchmarks](docs/BENCHMARKS.md)
- [Differential test](docs/DIFFERENTIAL.md)
- [Licence audit](docs/LICENSE_AUDIT.md)
- [Project status](PROJECT_STATUS.md) · [Decision records](docs/adr/README.md)

</td>
</tr>
</table>

## ◆ Develop

```bash
pnpm check          # typecheck, lint, format, unit tests
```

```bash
pnpm test:browser   # Chromium end-to-end suite (Playwright)
```

```bash
node dist/cli/noad.mjs test-url https://www.google-analytics.com/analytics.js --initiator https://news.example/
```

| Path | Holds |
|---|---|
| `apps/extension` | The extension: background, content scripts, popup, dashboard, page tools, Reader view |
| `apps/cli` | The `noad` command-line tool |
| `packages/*` | One responsibility each: parser, engine, compiler, cosmetics, scriptlets, lists, security, storage… ([Architecture §3.1](docs/ARCHITECTURE.md#31-package-responsibilities)) |
| `tests/` | Browser (Chromium, Firefox), differential and parity suites |

## ◆ Licence

[GPL-3.0-or-later](LICENSE). Copyright © 2026 the NoAd contributors. Third-party code keeps its original notices ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); filter lists keep their own licences.

## ◆ Credits

<img src="docs/assets/author.png" alt="0xViKi" width="72" align="right">

NoAd is made by **[0xViKi](https://github.com/0xViKi)**. It stands on the work of many people. Thank you.

### Filter lists

| List | By | Licence |
|---|---|---|
| EasyList, EasyPrivacy, Fanboy's Annoyance List | [The EasyList authors](https://easylist.to/) | GPL-3.0 or CC BY-SA 3.0 |
| uBlock filters (Unbreak, Quick fixes, Ads, Privacy, Badware risks, Cookie notices, Other annoyances, LAN intrusion) | [uBlock Origin contributors (uAssets)](https://github.com/uBlockOrigin/uAssets) | GPL-3.0 |
| AdGuard URL Tracking | [AdGuard](https://github.com/AdguardTeam/AdguardFilters) and contributors | GPL-3.0 |
| Unified hosts | [Steven Black](https://github.com/StevenBlack/hosts) and the sources it merges | MIT |
| Online Malicious URL Blocklist, Phishing URL Blocklist | [Ming Di Leom (malware-filter)](https://gitlab.com/malware-filter); data from URLhaus (abuse.ch), PhishTank, OpenPhish, IPThreat | CC0-1.0 and MIT |
| HaGeZi's Fake, HaGeZi's Multi PRO (optional) | [Gerd Hagezi](https://github.com/hagezi/dns-blocklists) and contributors | GPL-3.0 |
| Scam Blocklist | [durablenapkin](https://github.com/durablenapkin/scamblocklist) and contributors | MIT |
| NoCoin | [Hosh Sadiq](https://github.com/hoshsadiq/adblock-nocoin-list) and contributors | MIT |

### Scriptlets and redirect resources

From **[uBlock Origin](https://github.com/gorhill/uBlock)** 1.77.4 by Raymond Hill and contributors (GPL-3.0), included unchanged.

### Software in the extension

| Project | By | Licence |
|---|---|---|
| [React](https://react.dev/) | Meta Platforms, Inc. and affiliates | MIT |
| [Valibot](https://valibot.dev/) | Fabian Hiller | MIT |
| [Readability](https://github.com/mozilla/readability) (Reader view) | Arc90 Inc, Mozilla and contributors | Apache-2.0 |
| [CodeMirror](https://codemirror.net/) and Lezer (Rules editor) | Marijn Haverbeke and others | MIT |
| [tldts](https://github.com/remusao/tldts) | Thomas Parisot, Rémi Berson | MIT |
| [Tailwind CSS](https://tailwindcss.com/) | Tailwind Labs, Inc. | MIT |

### Fonts

Space Grotesk, Inter, JetBrains Mono, Literata, Atkinson Hyperlegible Next, Rajdhani and Exo 2, from their project authors via [Fontsource](https://fontsource.org/), all under the SIL Open Font License 1.1.

### Built and tested with

TypeScript, Vite, Vitest, ESLint, Prettier, Playwright, and [Ghostery's adblocker](https://github.com/ghostery/adblocker) as a test reference. These are not shipped in the extension.

Full licence texts and versions: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<div align="center">
<br>
<sub><b>NO</b>AD · Not One Ad Displayed · by <a href="https://github.com/0xViKi">0xViKi</a></sub>
</div>
