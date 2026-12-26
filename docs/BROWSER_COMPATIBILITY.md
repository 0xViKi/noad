# Browser Compatibility

> **Status (v1.0.0):** the capability matrix below was designed in Phase 1 from the API definitions
> and has since been confirmed by the runtime capability report (Dashboard → Setup & capabilities)
> and the browser suites. What was actually run, and on which browser version, is in
> [Tested browsers](#tested-browsers). Items still marked **⚑** were not checked on that browser.

## Tested browsers

Release 1.0.0, Linux x64, 2026-12-22. "Suite" means the whole automated browser suite for that
build ([TESTING.md](TESTING.md)).

| Browser | Version | Build | Result |
|---|---|---|---|
| Chrome for Testing (Playwright's bundled Chrome) | 158.0.8127.88 | `chromium` | Suite: 59 of 59 pass |
| Microsoft Edge (stable, Linux) | 155.0.4283.62 | `chromium` | Suite: 59 of 59 pass |
| Firefox | 162.0 | `firefox` | Suite: 24 of 24 pass |
| Chrome (policy install) | 140 and newer, Phase 3–5 checks | `chromium-full` | Checked by hand: policy install, `webRequestBlocking`, blocking, the DNR backstop ([INSTALL_FULL.md](INSTALL_FULL.md), PROJECT_STATUS). Not automated: Chrome refuses DevTools access to force-installed extensions. |
| Brave, Opera, Vivaldi | — | `chromium` | **Not tested.** No download for them was reachable from the build machine. The suite runs on any of them: `NOAD_BROWSER_PATH=/path/to/browser pnpm test:browser`. Their built-in blockers (below) can change counts and logger entries. |
| Firefox 128 ESR (the minimum) | — | `firefox` | **Not tested.** The manifest and APIs used are available in 128 (`web-ext lint` checks keys against `strict_min_version`). |

Edge notes:
- Edge's extensions page has the same per-extension **Allow User Scripts** switch as Chrome
  (needed for scriptlets before the page's own scripts).
- The content script's measured cost was 2.2–2.3 ms (median, idle page), against 1.9 ms for the
  bundled Chrome on the same machine; the local gate for other browsers is 3 ms.
- Edge contacts its own services (SmartScreen, Bing, edge.microsoft.com) during the run; NoAd
  sends nothing.

## Supported targets and baselines

| Target | Build | Manifest | Minimum version | Distribution (self-hosted) | Automated tests |
|---|---|---|---|---|---|
| Google Chrome | `chromium` | MV3 | 128 | Unpacked (Developer Mode) | Playwright |
| Microsoft Edge | `chromium` | MV3 | 128 | Unpacked or policy | Playwright (`NOAD_BROWSER_PATH`) |
| Brave | `chromium` | MV3 | Chromium 128 base | Unpacked or policy | Playwright (`executablePath`) |
| Opera | `chromium` | MV3 | Chromium 128 base | Unpacked | Playwright (`executablePath`) ⚑ |
| Vivaldi | `chromium` | MV3 | Chromium 128 base | Unpacked | Playwright (`executablePath`) ⚑ |
| Mozilla Firefox | `firefox` | MV3 | 128 ESR | Unsigned: temporary add-on (any Firefox) or permanent on Developer Edition/Nightly/ESR with `xpinstall.signatures.required=false`. AMO unlisted signing possible later. | web-ext + Selenium/Marionette |

### Distribution caveats

- **Chrome and Edge on Windows or macOS** will not install an off-store `.crx` for ordinary users. Self-distribution means loading the extension unpacked (Developer Mode, with a startup warning). Enterprise-policy deployment is how NoAd Full installs ([INSTALL_FULL.md](INSTALL_FULL.md)); on Windows and macOS Chrome accepts it only on managed machines.
- **Firefox release** requires every add-on to be signed by Mozilla. The release workflow signs the Firefox build as an unlisted add-on when AMO API keys are configured (`noad-firefox-<v>-signed.xpi`); otherwise use a temporary add-on or Developer Edition/Nightly/ESR.
- **Manifest V2** is not a viable target. Chromium has removed it, so NoAd ships MV3 everywhere.

## Capability matrix

Legend: ✅ full · 🟡 partial / mitigated · 🔌 needs an optional permission or a user toggle · ❌ unsupported · 🏢 policy-installed only

### Network filtering

| Capability | Chromium (DNR) | Firefox (webRequest) | Notes |
|---|---|---|---|
| Block by URL pattern / hostname | ✅ | ✅ | |
| Exceptions `@@`, `$important` | ✅ via priority bands | ✅ | See the precedence table in `ARCHITECTURE.md` §5.4 |
| `$third-party` / `$first-party` | ✅ `domainType` | ✅ | |
| Resource types (script, image, media, font, xhr, sub_frame, websocket, ping, other) | ✅ | ✅ | |
| `$domain=` (initiator) | ✅ `initiatorDomains` | ✅ | Entity `example.*` is expanded at compile time on Chromium ⚑ |
| `$to=`, `$denyallow` | ✅ `requestDomains` / `excludedRequestDomains` | ✅ | |
| `$method` | ✅ `requestMethods` | ✅ | |
| Regex rules | 🟡 max 1,000 per scope, RE2 syntax only | ✅ JS RegExp | Unrewritable regexes over budget are reported as not enforced |
| `$redirect` / `$redirect-rule` | 🟡 redirect to bundled resources; "unsafe" dynamic budget 5,000 | ✅ | `$redirect-rule` semantics are approximated on DNR ⚑ |
| `$removeparam` | 🟡 `queryTransform.removeParams` (exact names only) | ✅ incl. regex | |
| `$csp` | 🟡 `modifyHeaders` append | ✅ | |
| `$header=` (response header match) | 🟡 `responseHeaders` condition (Chrome 128+) ⚑ | ✅ | |
| `$popup` | ❌ | 🟡 `webNavigation.onCreatedNavigationTarget` + tab close | Cannot be enforced reliably |
| Rule attribution for each request | 🟡 `onRuleMatchedDebug` only for **unpacked** installs, otherwise `getMatchedRules` (quota: 20 calls per 10 min, exempt on user gesture) + inferred match | ✅ exact | The logger labels each attribution *observed* or *inferred* |
| Runtime list updates | 🟡 delta into dynamic rules (30,000; 5,000 unsafe) + static rule disabling | ✅ unlimited | Budget meter in the UI |
| Blocking before the background wakes | ✅ (declarative) | 🟡 event page wakes for listeners ⚑ | |
| Full engine with blocking webRequest | 🏢 Full-engine flavour (`chromium-full`, policy-installed) | ✅ | ADR-0012. Linux, or managed Windows/macOS |

### Cosmetic, scriptlets, HTML

| Capability | Chromium | Firefox | Notes |
|---|---|---|---|
| Specific and generic CSS hiding | 🔌 needs site access | 🔌 needs site access | Onboarding asks for all-sites or per-site access |
| Procedural cosmetic filters | 🔌 | 🔌 | Content-script evaluation |
| Scriptlets at `document_start` | 🔌 `userScripts` (Chromium 120+; the user's per-extension "Allow User Scripts" switch) | 🔌 `userScripts` (Firefox 136+, optional permission) | Verified: Chromium 158 and Firefox 162. ADR-0013 |
| Scriptlets without user scripts | 🔌 🟡 `executeScript` at `webNavigation.onCommitted` | 🔌 🟡 same | Can run after a page's first inline scripts (measured on Chromium 158). Also used for entity rules (`example.*`) |
| Redirect resources (`$redirect`) | 🟡 DNR `redirect` only with host access; NoAd enables redirect rulesets only with all-sites access, else the request is blocked | ✅ webRequest | Chromium neither redirects nor falls back to a lower-priority block without host access (measured on Chromium 158) |
| HTML filtering `##^` | ❌ | ✅ `filterResponseData` | |
| Banish (element picker) | ✅ (`activeTab` on demand) | ✅ | |
| Shadow DOM (open roots) | 🟡 | 🟡 | Closed shadow roots are not reachable |

### DNS, privacy, security

| Capability | Chromium | Firefox | Notes |
|---|---|---|---|
| Hostname blocking from hosts/DNS lists | ✅ | ✅ | Request-level, not DNS-level |
| CNAME uncloaking | ❌ | ✅ `dns.resolve` | Opt-in, has a cost |
| Change DNS / DoH settings | ❌ (we won't) | ❌ (we won't) | Settings links and guidance only |
| WebRTC IP-handling policy | ✅ `privacy.network.webRTCIPHandlingPolicy` | ✅ same | Mitigation, not a guarantee |
| Third-party cookie setting | 🟡 `privacy.websites.thirdPartyCookiesAllowed` | 🟡 `privacy.websites.cookieConfig` | Browser-native setting, shown as such |
| Site permission audit (camera, mic, location, notifications) | ✅ `contentSettings` (read and set) | 🟡 `navigator.permissions.query` on the current site only | |
| Fingerprinting mitigation | 🟡 opt-in scriptlets | 🟡 opt-in scriptlets (+ Firefox's native RFP/FPP is recommended) | Never claimed complete |
| URL tracking-parameter cleaning | ✅ DNR `queryTransform` | ✅ webRequest redirect | |
| Download warnings | 🔌 `downloads` (optional permission) | 🔌 same | |
| Certificate / TLS details | ❌ | ✅ `webRequest.getSecurityInfo` | We never interfere with native warnings |
| Redirect-chain analysis | 🔌 `webRequest.onBeforeRedirect` (observe) | ✅ | |

### UX integration

| Capability | Chromium | Firefox | Notes |
|---|---|---|---|
| Keyboard shortcuts | 🟡 at most 4 suggested, the rest user-assigned in `chrome://extensions/shortcuts` | ✅ `commands.update` | |
| Toolbar badge with count | ✅ | ✅ | 3.0.0: badge colour per tab (accent, or its opposite on a paused site); grey icon while off. 3.1.0: the icon is drawn in the accent colour |
| Theme-change animation (Appearance → Motion) | ✅ view transitions | ❌ changes at once | Firefox 128 has no `document.startViewTransition` |
| Popup text size (CSS `zoom`) | ✅ | ✅ (Firefox 126+) | |
| Notifications | ✅ | ✅ | |
| Side panel for the logger | 🟡 `sidePanel` | 🟡 `sidebar_action` | Optional; a tab view is the baseline |

## Chromium flavours (ADR-0012)

- **Standard** (`chromium`, load unpacked): every "Chromium" cell above applies.
- **Full-engine** (`chromium-full`, enterprise-policy install): network filtering matches the Firefox column. The exceptions are CNAME uncloaking, HTML filtering and TLS details, which Chromium never exposes. Available on Linux, and on Windows/macOS only when the machine is domain- or MDM-managed. Vivaldi policy support is ⚑ unverified.

## Known Chromium-family differences

- **Brave:** Shields runs its own blocker. Requests that Shields blocks never reach our observers, so our counts and logger won't show them. Tests must cover both Shields on and off.
- **Opera:** has a built-in ad blocker with the same interaction as Brave's Shields. ⚑ Its MV3 API surface must be probed.
- **Vivaldi:** has a built-in tracker and ad blocker, same interaction. ⚑ User reports (not
  reproduced here): "Allow User Scripts" was not seen until NoAd restarted (onboarding now offers
  **Reload NoAd**); "Frame with ID … was removed" errors (fixed); pages not loading in Aggressive
  mode (NoAd turns off the third-party frame block when the browser reports a tab's page as a
  frame). See `docs/TROUBLESHOOTING.md`.
- **Edge:** has its own Tracking Prevention, same interaction.

The request logger labels a request that failed with `ERR_BLOCKED_BY_CLIENT` without a NoAd rule as "No NoAd rule was reported for this block: the browser, another extension, or a missed report."
