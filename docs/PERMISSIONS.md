# Permissions

Every permission NoAd declares, with the reason. The source of truth is `apps/extension/manifest.ts`. CI builds the manifest from it, and this document must be updated in the same change as any new permission.

## Current build (v0.1.0, Phase 5)

Three targets (ADR-0012): **Chromium Standard** (`chromium`), **Chromium Full** (`chromium-full`, installed by enterprise policy) and **Firefox** (`firefox`).

| Permission | Type | Targets | Why it is needed | Install warning |
|---|---|---|---|---|
| `storage` | required | all | Persist configuration (protection mode, paused sites, theme, onboarding state) locally. Nothing leaves the device. | none |
| `activeTab` | required | all | The popup reads the current tab's address only while it is open, to show its hostname and pause or resume protection on that site. No standing access to tabs. | none |
| `declarativeNetRequestFeedback` | required | Chromium Standard, Chromium Full | Statistics. Standard: Chromium reports each matched DNR rule (`onRuleMatchedDebug`, unpacked installs only); NoAd keeps the count, the list's category and the blocked request's registrable domain, and discards the URL. Full: `onRuleMatchedDebug` is unavailable to policy installs, so NoAd polls `getMatchedRules` (at most every 31 s) and keeps only the count and category per tab. | "Read your browsing history" (none for policy installs) |
| `declarativeNetRequest` | required | Chromium Standard, Chromium Full | Network blocking with the bundled static rulesets; paused sites as one `allowAllRequests` rule. Also used to report the browser's real rule-budget limits. Blocking rules need no host access. In Full the rulesets are an always-on backstop that filters before the service worker wakes (ADR-0012). | "Block content on any page" (none for policy installs) |
| `webRequest`, `webRequestBlocking` | required | Firefox, Chromium Full | The in-memory filtering engine decides each request (block, strip tracking parameters, add `$csp` headers). Chromium honours `webRequestBlocking` only for policy-installed extensions; unpacked Chromium Full blocks nothing and says so in the capability report. | Firefox: none beyond host access |
| `scripting` | required | all | Cosmetic filtering: the background injects each frame's hiding stylesheet with `scripting.insertCSS` (user origin, so the page cannot override or remove it). Only into frames whose content script asked, on sites NoAd has access to. Scriptlets: `executeScript` of packaged files into a committed frame (MAIN world). | none |
| content script (`content.js`) | manifest entry | all | Runs in every frame of `http`/`https` pages NoAd has access to, at `document_start`, in the isolated world. It asks the background about its own frame only, reports class and id names for generic rules, and evaluates procedural filters. It never sends page content or URLs anywhere; the background takes the frame's address from the browser, not from the script. | covered by host access |
| `webNavigation` | required | all | Scriptlets: when a frame commits (`onCommitted`), the background injects the scriptlets that apply to that frame with `scripting.executeScript` (MAIN world). Only the frame's own address is read, from the browser; nothing is stored or sent. Also forgets per-tab state when tabs close. ADR-0013. | Chromium: "Read your browsing history"; Firefox: "Access browser activity during navigation" |
| `userScripts` | required (Chromium), **optional** (Firefox) | all | Scriptlets before the page's own scripts: NoAd registers each scriptlet (uBO's packaged file plus a table of the sites its rules name) to run at `document_start` on those sites only. Code comes only from the extension package and NoAd's own generated dispatcher: no list text is ever executed. Chromium exposes the API only after the user turns on "Allow User Scripts" for NoAd; Firefox asks at onboarding. Without it, scriptlets are injected at commit time (above) and can be too late. ADR-0013. | Chromium: none until the user turns the switch on; Firefox: shown at request time |
| `webRequest` (observe only) | **optional** | Chromium Standard | The request logger (P5.4): sees each request and its fate (blocked, redirected, passed) without changing it. Requested from the Logger section when the user first opens it; listeners do nothing unless a logger view is open. Firefox and Chromium Full already hold `webRequest` for blocking; their logger reads the engine's decisions. | none (Chrome shows no warning for `webRequest`) |
| `war/*` | web-accessible resources | all | uBlock Origin's redirect and scriptlet resources (harmless stand-ins such as `noop.js`), served in place of blocked requests. Chromium serves them at a per-session address (`use_dynamic_url`) so pages cannot probe for NoAd. | none |
| `alarms` | required | all | One hourly alarm (`noad-list-updates`) that checks which filter lists are due for an update (each list's `! Expires:` interval, clamped to 12 h–14 d). The worker can sleep between checks. Updates can be turned off; the alarm then does nothing. A second, one-shot alarm (`noad.pause-expiry`) ends a temporary site pause on time; it exists only while a temporary pause does. | none |
| `https://raw.githubusercontent.com/*` | required host permission | Chromium Standard, Firefox | Downloading updates of the bundled lists, all of which are published there. Derived from the catalogue URLs at build time (`listHostPermissions()` in the manifest), so a new list host cannot be added without showing up here. Requests send no cookies (`credentials: 'omit'`) and nothing about the user. Not used for page access: NoAd never injects into or reads pages on this host. | Chromium: "Read and change your data on raw.githubusercontent.com"; Firefox: "Access your data for raw.githubusercontent.com" |
| `https://malware-filter.gitlab.io/*` | required host permission | Chromium Standard, Firefox | Downloading updates of the URLhaus and phishing threat lists (Phase 6), published only there (every 12 hours). Same rules as above: derived from the catalogue, no cookies, nothing about the user, never page access. | Chromium: "Read and change your data on malware-filter.gitlab.io"; Firefox: "Access your data for malware-filter.gitlab.io" |
| `<all_urls>` | **optional** host permission | Chromium Standard, Firefox | Requested only when the user clicks "Grant access to all sites". On Firefox all network blocking needs it; on both, cosmetic filtering needs it (content scripts and `insertCSS` run only where NoAd has access), and so do scriptlets and, on Chromium Standard, `$redirect` rules (without access they block; ADR-0013), and so does the logger: it sees requests only on sites NoAd has access to (ADR-0009). A custom list subscribed by URL on any other host needs access to that host: subscribing is refused until it is granted (all sites, or that origin). | shown at request time |
| `<all_urls>` | required host permission | Chromium Full | Policy installs grant it at install; blocking webRequest cannot work without it. | none (policy install) |

Not declared: `tabs`, `dns`, `privacy`, `contentSettings`, `downloads`, `notifications`. Each will be added together with the feature that uses it. The capability report labels them **Not yet requested**.

## Planned additions

| Permission | Phase | Purpose |
|---|---|---|
| `scripting` (more uses) | 5, 7 | Element picker (P5.3: `picker.js` into the top frame of the tab the popup was opened on, with `activeTab`; its stylesheet as a user style), Reader Mode |
| `webRequestFilterResponse` (Firefox) | 5 | HTML filtering: `webRequest.filterResponseData` reads and rewrites HTML documents of sites that have `##^` rules (only those), in memory. Nothing is stored or sent. |
| `dns` (Firefox) | 5 | CNAME uncloaking. Declared as required (Firefox shows no install warning for it); unused until you turn uncloaking on in Dashboard → DNS |
| `privacy` | 6 | WebRTC / third-party-cookie controls |
| `contentSettings` (Chromium) | 6 | Site permission audit |
| `downloads` (optional) | 6 | Dangerous download warnings |
| `notifications` | 8 | Security and update-failure notifications |

## Content Security Policy

Extension pages: `script-src 'self'; object-src 'self'`. There is no `unsafe-eval` and no `wasm-unsafe-eval`, and no remote scripts or fonts. No `externally_connectable` key is declared, so web pages cannot message the extension. The Chromium smoke test verifies this.
