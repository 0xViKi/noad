<div align="center">

<img src="docs/assets/banner.png" alt="NoAd: Not One Ad Displayed. No ads. No trackers. No compromises. Ad blocking, privacy, security, control." width="100%">

<br>

<a href="CHANGELOG.md"><img src="docs/assets/badges/version.svg" alt="Version 3.5.0 CHAMELEON"></a>
<a href="LICENSE"><img src="docs/assets/badges/licence.svg" alt="Licence GPL-3.0-or-later"></a>
<a href="docs/BROWSER_COMPATIBILITY.md"><img src="docs/assets/badges/chromium.svg" alt="Chromium MV3, 128 or later"></a>
<a href="docs/BROWSER_COMPATIBILITY.md"><img src="docs/assets/badges/firefox.svg" alt="Firefox 128 or later"></a>
<a href="PRIVACY.md"><img src="docs/assets/badges/telemetry.svg" alt="Telemetry: none"></a>

**A privacy-first content blocker for Chromium-based browsers and Firefox.**<br>
Its own filtering engine, uBlock Origin–style lists and scriptlets, site security checks,<br>
Reader view and developer tools. Local-first, with no account, no server and no telemetry.

[**Features**](#-features) · [**Install**](#-install) · [**Modes**](#-modes) · [**Builds**](#-three-builds) · [**Docs**](#-documentation) · [**Develop**](#-develop) · [**Credits**](#-credits)

</div>

<br>

<img src="docs/assets/popup.png" alt="Three NoAd 3.0 popups on the same page, 14 requests blocked: magenta accent with Neon glow panels and the Sliding chip mode picker; cyan with HUD brackets, Orbitron headings and the Terminal mode picker; lime with Chamfer panels, Chakra Petch headings and the Hex cells mode picker" width="100%">

<sub>The same popup in three of its looks (accent colour, panel shape, heading font, mode picker), on a local test page where 14 ad requests were blocked.</sub>

## ◆ Features

<table>
<tr>
<td width="50%" valign="top">

### 🛡️ Blocking
- Network filtering with EasyList / ABP syntax, uBlock Origin extensions and an AdGuard subset
- Cosmetic filtering, procedural selectors and the **element picker**
- uBlock Origin's **99 scriptlets and 48 redirect resources** (uBO 1.77.4, hash-locked); run before the page's own scripts when user scripts are allowed
- **Per-site mode**, pause, script block and site settings
- **Filter list manager**: safe updates, version history, rollback, custom lists, uBO and AdGuard backup import
- **NoAd lists**: domains the big lists miss (ads, trackers, malware, crypto miners), kept in [`filters/`](filters/) and updated every 24 hours

</td>
<td width="50%" valign="top">

### 🔒 Privacy and security
- Tracking-parameter removal and browser privacy settings
- Page guards: canvas fingerprint noise, common WebGL and hardware values, notification prompts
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

### 🎨 Your look (3.0 CHAMELEON)
- Dark, Light, System or **High contrast**; six **accent colours**, also on the toolbar icon, badge, logo and Reader view
- Five heading fonts, six panel shapes, five power buttons, six mode pickers
- Twelve dashboard animations, each a choice; Motion Full, Reduced or Off
  (no animations? turn on your system's animations, see [Install](#-install))
- Popup: Simple or Advanced, the view it opens on, text size; a live preview and Reset with Undo
- A tracker graph you can move and zoom; a grouped dashboard menu (3.1)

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

Every feature and its support per browser: [FEATURES.md](docs/FEATURES.md) · [FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md).

<br>

<img src="docs/assets/dashboard.png" alt="The NoAd 3.0 dashboard Overview: today's blocks by category, the Power panel with the Hex ring switch and the choice of how long NoAd stays off, protection mode and totals" width="100%">

<img src="docs/assets/appearance.png" alt="Dashboard → Appearance: theme, accent colour swatches, heading fonts shown in their own face, panel shapes, and a live popup preview" width="100%">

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

## ◆ Install

No signed release is published yet. Build NoAd from source (Node 22+, pnpm 10):

```bash
git clone https://github.com/0xViKi/noad.git
```

```bash
cd noad && pnpm install && pnpm build
```

Then load the build:

- **Chrome, Edge, Brave, Opera, Vivaldi:** open `chrome://extensions` (Vivaldi: `vivaldi://extensions`), turn on **Developer mode**, click **Load unpacked** and select `dist/chromium`. To run scriptlets before page scripts, also turn on **Allow User Scripts** in NoAd's details.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dist/firefox/manifest.json`.
- **Chromium Full:** follow [INSTALL_FULL.md](docs/INSTALL_FULL.md).

**No animations on the dashboard?** NoAd follows your system's reduce-motion option. Turn
animations on, then restart the browser:

- **Windows 11:** Settings → Accessibility → Visual effects → **Animation effects** on.
- **Windows 10:** Settings → Ease of Access → Display → **Show animations in Windows** on.
- **macOS:** System Settings → Accessibility → Display → **Reduce motion** off.
- **Linux (GNOME):** Settings → Accessibility → **Reduce animation** off.

The setup page opens on first start. Step-by-step help: [USER_GUIDE.md](docs/USER_GUIDE.md#1-install) · problems: [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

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
- [Changelog](CHANGELOG.md)

</td>
<td valign="top" width="50%">

**Working on NoAd**

- [Contributing](CONTRIBUTING.md) · [Development](docs/DEVELOPMENT.md)
- [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md)
- [Testing](docs/TESTING.md) · [Performance](docs/PERFORMANCE.md) · [Benchmarks](docs/BENCHMARKS.md)
- [Differential test](docs/DIFFERENTIAL.md)
- [Licence audit](docs/LICENSE_AUDIT.md)
- [Project status](PROJECT_STATUS.md) · [Final report](docs/FINAL_REPORT.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Risk register](docs/RISK_REGISTER.md) · [Decision records](docs/adr/README.md)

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
| `apps/extension` | The extension: background, content scripts, popup, dashboard, picker, Reader view |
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

Space Grotesk, Inter, JetBrains Mono, Literata, Atkinson Hyperlegible Next, Orbitron, Chakra Petch, Oxanium and Audiowide, from their project authors via [Fontsource](https://fontsource.org/), all under the SIL Open Font License 1.1.

### Built and tested with

TypeScript, Vite, Vitest, ESLint, Prettier, Playwright, and [Ghostery's adblocker](https://github.com/ghostery/adblocker) as a test reference. These are not shipped in the extension.

Full licence texts and versions: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<div align="center">
<br>
<sub><b>NO</b>AD · Not One Ad Displayed · by <a href="https://github.com/0xViKi">0xViKi</a></sub>
</div>
