# Browser Compatibility

> **Status:** Phase 1 design matrix. Entries are based on published API
> definitions (`@types/chrome`, `@types/firefox-webext-browser` 143) and
> platform documentation. Items marked **⚑** must be confirmed by the runtime
> capability probe built in Phase 2. Nothing here is test-verified yet.

## Supported targets and baselines

| Target | Build | Manifest | Minimum version (proposed) | Distribution (self-hosted) | Automated tests |
|---|---|---|---|---|---|
| Google Chrome | `chromium` | MV3 | 128 | Unpacked (Developer Mode) | Playwright |
| Microsoft Edge | `chromium` | MV3 | 128 | Unpacked or policy | Playwright (`msedge` channel) |
| Brave | `chromium` | MV3 | Chromium 128 base | Unpacked or policy | Playwright (`executablePath`) |
| Opera | `chromium` | MV3 | Chromium 128 base | Unpacked | Playwright (`executablePath`) ⚑ |
| Vivaldi | `chromium` | MV3 | Chromium 128 base | Unpacked | Playwright (`executablePath`) ⚑ |
| Mozilla Firefox | `firefox` | MV3 | 128 ESR | Unsigned: temporary add-on (any Firefox) or permanent on Developer Edition/Nightly/ESR with `xpinstall.signatures.required=false`. AMO unlisted signing possible later. | web-ext + Selenium/Marionette |

### Distribution caveats

- **Chrome and Edge on Windows or macOS** will not install an off-store `.crx` for ordinary users. Self-distribution means loading the extension unpacked (Developer Mode, with a startup warning). Enterprise-policy deployment is possible but out of scope for v1.
- **Firefox release** requires every add-on to be signed by Mozilla. Until the project adopts AMO unlisted signing, use a temporary add-on or Developer Edition/Nightly/ESR.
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
| Element picker | ✅ (`activeTab` on demand) | ✅ | |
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
| Toolbar badge with count | ✅ | ✅ | |
| Notifications | ✅ | ✅ | |
| Side panel for the logger | 🟡 `sidePanel` | 🟡 `sidebar_action` | Optional; a tab view is the baseline |

## Chromium flavours (ADR-0012)

- **Standard** (`chromium`, load unpacked): every "Chromium" cell above applies.
- **Full-engine** (`chromium-full`, enterprise-policy install): network filtering matches the Firefox column. The exceptions are CNAME uncloaking, HTML filtering and TLS details, which Chromium never exposes. Available on Linux, and on Windows/macOS only when the machine is domain- or MDM-managed. Vivaldi policy support is ⚑ unverified.

## Known Chromium-family differences

- **Brave:** Shields runs its own blocker. Requests that Shields blocks never reach our observers, so our counts and logger won't show them. Tests must cover both Shields on and off.
- **Opera:** has a built-in ad blocker with the same interaction as Brave's Shields. ⚑ Its MV3 API surface must be probed.
- **Vivaldi:** has a built-in tracker and ad blocker, same interaction. ⚑
- **Edge:** has its own Tracking Prevention, same interaction.

The dashboard will detect these situations where it can (for example, a request that failed with `ERR_BLOCKED_BY_CLIENT` without any of our rules matching) and label them "blocked by another component".
