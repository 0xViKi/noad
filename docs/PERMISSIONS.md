# Permissions

Every permission noad declares, with the reason. The source of truth is `apps/extension/manifest.ts`. CI builds the manifest from it, and this document must be updated in the same change as any new permission.

## Current build (v0.1.0, Phase 2 foundation)

| Permission | Type | Targets | Why it is needed | Install warning |
|---|---|---|---|---|
| `storage` | required | all | Persist configuration (theme, onboarding state) locally. Nothing leaves the device. | none |
| `declarativeNetRequest` | required | all | Network blocking on Chromium (Phase 3). Also read today to report the browser's real rule-budget limits. | "Block content on any page" |
| `<all_urls>` | **optional** host permission | all | Requested only when the user clicks "Grant access to all sites". Cosmetic filtering, the request logger, and on Firefox all network blocking, need it (ADR-0009). | shown at request time |

Not declared: `tabs`, `webRequest`, `scripting`, `userScripts`, `dns`, `privacy`, `contentSettings`, `downloads`, `notifications`, `declarativeNetRequestFeedback`. Each will be added together with the feature that uses it. The capability report labels them **Not yet requested**.

## Planned additions

| Permission | Phase | Purpose |
|---|---|---|
| `webRequest`, `webRequestBlocking` | 3 | Firefox enforcement backend (blocking listener) |
| `webRequest` (observe) | 5 | Chromium request logger |
| `declarativeNetRequestFeedback` | 3/5 | Rule attribution in the logger |
| `scripting` | 5 | Cosmetic CSS, element picker, Reader Mode, MAIN-world scriptlets |
| `activeTab` | 5 | Picker and Reader Mode on user gesture without broad access |
| `webNavigation` | 5 | Inject cosmetic CSS at commit time |
| `alarms` | 4 | Scheduled filter-list updates |
| `userScripts` | 5 | Dynamic scriptlets (Chromium: the user must also enable "Allow User Scripts") |
| `dns` (Firefox) | 5 | CNAME uncloaking (opt-in) |
| `privacy` | 6 | WebRTC / third-party-cookie controls |
| `contentSettings` (Chromium) | 6 | Site permission audit |
| `downloads` (optional) | 6 | Dangerous download warnings |
| `notifications` | 8 | Security and update-failure notifications |

## Content Security Policy

Extension pages: `script-src 'self'; object-src 'self'`. There is no `unsafe-eval` and no `wasm-unsafe-eval`, and no remote scripts or fonts. No `externally_connectable` key is declared, so web pages cannot message the extension. The Chromium smoke test verifies this.
