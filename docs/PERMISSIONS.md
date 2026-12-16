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
| `scripting` | required | all | Cosmetic filtering: the background injects each frame's hiding stylesheet with `scripting.insertCSS` (user origin, so the page cannot override or remove it). Only into frames whose content script asked, on sites NoAd has access to. | none |
| content script (`content.js`) | manifest entry | all | Runs in every frame of `http`/`https` pages NoAd has access to, at `document_start`, in the isolated world. It asks the background about its own frame only, reports class and id names for generic rules, and evaluates procedural filters. It never sends page content or URLs anywhere; the background takes the frame's address from the browser, not from the script. | covered by host access |
| `alarms` | required | all | One hourly alarm (`noad-list-updates`) that checks which filter lists are due for an update (each list's `! Expires:` interval, clamped to 12 h–14 d). The worker can sleep between checks. Updates can be turned off; the alarm then does nothing. | none |
| `https://raw.githubusercontent.com/*` | required host permission | Chromium Standard, Firefox | Downloading updates of the bundled lists, all of which are published there. Derived from the catalogue URLs at build time (`listHostPermissions()` in the manifest), so a new list host cannot be added without showing up here. Requests send no cookies (`credentials: 'omit'`) and nothing about the user. Not used for page access: NoAd never injects into or reads pages on this host. | Chromium: "Read and change your data on raw.githubusercontent.com"; Firefox: "Access your data for raw.githubusercontent.com" |
| `<all_urls>` | **optional** host permission | Chromium Standard, Firefox | Requested only when the user clicks "Grant access to all sites". On Firefox all network blocking needs it; on both, cosmetic filtering needs it (content scripts and `insertCSS` run only where NoAd has access), and so will the logger (ADR-0009). A custom list subscribed by URL on any other host needs access to that host: subscribing is refused until it is granted (all sites, or that origin). | shown at request time |
| `<all_urls>` | required host permission | Chromium Full | Policy installs grant it at install; blocking webRequest cannot work without it. | none (policy install) |

Not declared: `tabs`, `userScripts`, `dns`, `privacy`, `contentSettings`, `downloads`, `notifications`, `webNavigation`. Each will be added together with the feature that uses it. The capability report labels them **Not yet requested**.

## Planned additions

| Permission | Phase | Purpose |
|---|---|---|
| `webRequest` (observe) | 5 | Chromium request logger |
| `scripting` (more uses) | 5, 7 | Element picker, Reader Mode, MAIN-world scriptlets |
| `webNavigation` | 5 | Inject scriptlets (and cosmetic CSS) at commit time, before the content script asks |
| `userScripts` | 5 | Dynamic scriptlets (Chromium: the user must also enable "Allow User Scripts") |
| `dns` (Firefox) | 5 | CNAME uncloaking (opt-in) |
| `privacy` | 6 | WebRTC / third-party-cookie controls |
| `contentSettings` (Chromium) | 6 | Site permission audit |
| `downloads` (optional) | 6 | Dangerous download warnings |
| `notifications` | 8 | Security and update-failure notifications |

## Content Security Policy

Extension pages: `script-src 'self'; object-src 'self'`. There is no `unsafe-eval` and no `wasm-unsafe-eval`, and no remote scripts or fonts. No `externally_connectable` key is declared, so web pages cannot message the extension. The Chromium smoke test verifies this.
