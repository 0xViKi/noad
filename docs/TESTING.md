# Testing

## Suites

| Suite | Location | Runner | Runs in CI |
|---|---|---|---|
| Unit | `packages/*/src/**/*.test.ts` | Vitest | yes |
| Integration | `tests/integration` (CRX3 packer; differential vs Ghostery) | Vitest | yes |
| Regression | `tests/regression` | Vitest | yes (none yet) |
| Browser (Chromium) | `tests/browser/*.chromium.spec.ts` | Playwright | yes |
| Browser (Firefox) | `tests/firefox/*.firefox.ts` (real Firefox over WebDriver/geckodriver) | `node --test` | yes |
| Firefox static checks | `web-ext lint` | web-ext | yes |
| Differential | `tests/differential` (oracle: Ghostery, dev dependency only) | Vitest + `scripts/differential.ts` | yes |
| Performance | `scripts/bench.ts` | Node | no (manual; see `docs/BENCHMARKS.md`) |

## Running

```bash
pnpm test
```

```bash
pnpm build:chromium && pnpm test:browser
```

Firefox (needs Firefox 128+ and geckodriver; paths default to `firefox` and `geckodriver` on `PATH`):

```bash
pnpm build:firefox && NOAD_FIREFOX=/path/to/firefox NOAD_GECKODRIVER=/path/to/geckodriver pnpm test:firefox
```

Differential report and benchmarks:

```bash
node scripts/differential.ts easylist easyprivacy
```

```bash
node --expose-gc scripts/bench.ts medium
```

To test another Chromium-family browser, point `NOAD_BROWSER_PATH` at its executable:

```bash
NOAD_BROWSER_PATH=/usr/bin/microsoft-edge pnpm test:browser
```

## Current results (2026-12-16, Linux container)

- Unit and integration: 559 tests, all passing. New in Phase 6: the threat and URL-cleaning lists (`tests/integration/privacy-lists.test.ts`), `$removeparam` merging for DNR, config v7, the browser privacy settings and page guards, the security heuristics with an attack corpus and a false-positive corpus (`packages/security-engine/src/corpus.test.ts`: 664 legitimate host names including IDNs; zero medium or high findings, at most 2% low; also HTTPS same-site login forms, ordinary redirect chains and ordinary downloads), the privacy score (every deduction, caps, grades, unmeasured inputs), the site security service (page facts per URL, redirect chains, Firefox TLS parsing, address check, download checks) and the content-script fact collector. New in P5.2: the vendored uBO files against their lock and the checked-in catalogue, the notices, scriptlet argument splitting, name and alias resolution, trust, redirect maps, the injection protocol in `node:vm` (both orders, a page that defined the key first), the user-script builder and its in-page dispatcher (includes, excludes, exceptions, paused sites and frames inside them, entity rules left to commit time, sharding), `UserScriptSync` (unchanged plans, refused registrations, unavailable until allowed), scriptlet normalisation and exceptions in the cosmetic index, redirects compiled apart from their block twins, and the DNR backend enabling redirect rulesets only with all-sites access. New in P5.1: cosmetic stylesheet safety (hostile selectors and declarations), the procedural parser, cosmetic index semantics (exceptions across lists, `$generichide` & co., entities, exclusions), the bundled lists, and the background `CosmeticService`. New in P4.4: list analysis, backup import (uBO and AdGuard fixtures, hostile input), configuration backup and restore, and licence checks (`tests/integration/licenses.test.ts`). New in P4.3: the list update pipeline (fetch limits, sniffing, includes, gates, versions, rollback, held versions, schedule), a hostile-input suite (`filter-list-manager/src/hostile.test.ts`: insecure redirects, include traversal and loops, lying length headers, pathological lines, junk padding, hostile ids and URLs, binary/HTML imports), config v3 migration, the `lists.*` RPC service, DNR delta computation and allocation, the delta provider (regex checks, caching) and the DNR backend's delta handling. This includes the differential test: 213,114 requests over the 11 bundled lists, 99.987% agreement with Ghostery, and every disagreement explained (`docs/DIFFERENTIAL.md`).
- Chromium (bundled Chromium 158): 35 Playwright tests, all passing. Tests that need content scripts load a copy of the build whose manifest grants all-sites access, because Playwright cannot click the browser's permission prompt (`allSites` fixture option). They cover the foundation smoke tests, popup and dashboard against live data, DNR blocking with the real lists, and list updates:
  - modes;
  - global switch and site pause;
  - statistics, counted from real DNR matches;
  - an EasyList update served through Playwright's router (the service worker's request is intercepted; nothing leaves the machine): the removed rule stops blocking, the added one blocks, the budget report equals the browser's own counts, an HTML download is refused with the version kept, and rollback restores the bundled rules with no dynamic or disabled rules left;
  - a custom list imported from text blocks, is counted in statistics and can be removed;
  - the Filter lists page: turning a list off, updating, rolling back, importing a file, analysing lists;
  - a uBlock Origin backup: preview, apply (its custom list served by the router), undo;
  - cosmetic filtering on a fixture page: specific, EasyList generic, low and high generic rules, an exception, a false positive, seven procedural operators, a frame, content added after load, un-hiding, site pause and the global switch;
  - scriptlets and redirects (`scriptlets.chromium.spec.ts`): with "Allow User Scripts" turned on through `chrome://extensions` (`userScripts` fixture option), `set-constant` is in place before the page's first inline script on 5 of 5 loads, a `trusted-*` scriptlet from a custom list is refused, `noop.js` replaces the script with no server hit, the registry key is gone, and a paused site gets neither; without user scripts the scriptlet still runs (at commit); without site access the redirect rule blocks the request.
  - the element picker (`picker.chromium.spec.ts`): a hover and ↑ pick the banner, the panel proposes `picker.test###top-banner` with its count and a block-the-request suggestion, the whole page is refused, the main content asks for confirmation, another site's name is refused by the background, saving hides the element at once and after a reload, Esc quits, and a web page cannot frame `picker.html` by its static address.
  - site settings (`sites.chromium.spec.ts`): a site added in Dashboard → Sites with "Block scripts" stops its inline script (page CSP) and its own and third-party scripts, even against a list exception; "Block images" blocks images on that site only; the denylist blocks a site as a page and as a resource; a 60-minute pause beats the settings and records its end; reset removes settings and pause. The DNR rules use `topDomains`.
  - profiles (`profiles.chromium.spec.ts`): the default setup saved as a protection profile; Allowlist-only with a trusted host blocks another site's script but not the trusted one's or the site's own; applying the first profile turns it off; a site profile given to a site in Sites blocks third-party requests, and changing the profile to block scripts reaches the site; export and import add copies with new names.
  - the request logger (`logger.chromium.spec.ts`): the optional `webRequest` permission is granted from the Logger section; an EasyList block shows its DNR rule and list (observed), a custom-list exception shows as allowed, an unmatched script as passed; a rule made from an entry is saved and then blocks; CSV and JSON exports hold the filtered rows.
  - the blocked page (`blocked.chromium.spec.ts`): a page on a host blocked by a custom list (`||blocked-site.test^`) opens NoAd's blocked page with the host, address and rule; Proceed once loads the page in that tab, another tab still gets the blocked page; the DNS section's domain check says "Blocked" for a subdomain and "Not blocked" for another host, and the CNAME note says it is not available; a denylisted site's blocked page names the site settings.
  - Phase 6 privacy (`privacy.chromium.spec.ts`): a host from the bundled phishing list opens the blocked page with a security warning; `utm_*` parameters are removed from a page address; the notification-prompt and fingerprint guards change what a page sees and stop on a paused site; the browser's WebRTC setting is read and changed after the `privacy` permission (`grant` fixture option: a copy of the build with named optional permissions made required).
  - Phase 6 security (`security.chromium.spec.ts`): a look-alike login page (`login.paypa1.test`) reached through a redirect gets high-confidence warnings (look-alike name, password over HTTP, password on a look-alike, form posting to another site), its redirect chain and third parties; the popup card shows the grade and warnings, the dashboard report shows the 7-line score breakdown; "Check an address" decodes `xn--pypal-4ve.com` and refuses other schemes; with the `downloads` permission a downloaded `invoice.pdf.exe` gets a high-confidence double-extension finding.
  - Phase 5 fixtures (`overlays.chromium.spec.ts`, pages in `tests/fixtures/pages`, shared with Firefox): in Medium the cookie banner shows and the page stays locked; in Strong the OneTrust banner, a newsletter modal added later and a sticky ad are hidden by the bundled lists, look-alike content (`cookie-recipe`, `newsletter-archive`, a sticky site header) stays, scrolling is given back, and the consent handler never ran; a site's own open dialog keeps its lock; an SPA view added after `pushState` is filtered (low-generic rules via the surveyor); the paywall markup gives the popup note; the idle page's content-script cost is under 2 ms (median of five warm loads) and a busy feed's cost is recorded.
- Firefox 162 (conda-forge build, headless) with geckodriver 0.37.1: 19 tests, all passing. On GitHub Actions they also pass with the runner's Firefox 161. They cover:
  - onboarding grants all-sites access;
  - Medium blocks ads and trackers with the full engine and strips `gclid`, so the server sees the cleaned URL;
  - Light and Aggressive mode, including a blocked top-level navigation that never reaches the server;
  - site pause and the global switch;
  - statistics;
  - a custom list subscribed by URL from the local server (loopback HTTP), a refused bad update, and removal;
  - list analysis over the 11 bundled lists;
  - cosmetic filtering: specific, EasyList generic (surveyor), procedural, `:remove()` and an exception;
  - scriptlets and redirects: `set-constant` at commit time, `noop.js` served by the webRequest engine with no server hit, then the onboarding button grants `userScripts` and the scriptlet runs before the page's first inline script, from NoAd's registrations;
  - the element picker: started over RPC, the panel (driven through WebDriver frame 0) proposes `news.test###normal`, saving hides it at once and after a reload;
  - the request logger: the Logger section shows the blocked ad and the passed script; the entry names EasyList, a line number and *observed* attribution;
  - site settings in the engine: "Block scripts" stops an inline script and a third-party script, the denylist blocks a site, a timed pause lifts them, and reset restores the defaults; the server never sees the blocked requests;
  - profiles in the engine: Allowlist-only trusts a host and its subdomains and blocks another, a saved protection profile turns it off again, and a site profile that blocks scripts applies until it is deleted;
  - the blocked page: a denylisted site redirects to NoAd's blocked page with the site reason, Proceed once loads it (the server sees it), the domain check answers from the engine; the `dns.resolve` capability is full, and with CNAME uncloaking on, pages still load and ads are still blocked;
  - HTML filtering: a `##^script:has-text()` rule removes an inline script before it runs and an AdGuard `$$` rule removes a `div`; UTF-8 text survives; pause and removing the list turn it off;
  - Phase 5 fixtures: the same overlay, dialog and SPA checks, the paywall mark, and the idle page's content-script cost under 5 ms (the test profile turns `privacy.reduceTimerPrecision` off so timers have sub-millisecond precision).
  - Phase 6: a phishing site opens the blocked page with the security warning; the page guards and the browser privacy settings (WebRTC set and given back); the site security report of a look-alike login page reached through a redirect (findings, redirect chain, third parties) and the TLS details of a local HTTPS server with a self-signed certificate (`getSecurityInfo`; the session accepts the test certificate).
- `web-ext lint` (Firefox build): 0 errors, 9 expected warnings:
  - 2× `data_collection_permissions`: unknown to Firefox 128–139, which ignore the key; it is required for current AMO policy.
  - 2× `UNSAFE_VAR_ASSIGNMENT` inside React DOM's internal code. Our code cannot use `innerHTML`; ESLint forbids it.
  - 4× `DANGEROUS_EVAL` in uBO's `noeval.js` and `noeval-silent.js` resources, which replace the page's `eval` to *stop* it; they never evaluate anything.
  - 1× `UNSAFE_VAR_ASSIGNMENT` in uBO's `optimizely.js` stand-in (a fixed string, served only to pages that loaded Optimizely).
- Chromium Full is checked by hand, not in CI: it needs a policy install, which writes to the system policy directory, and Chrome refuses DevTools access to force-installed extensions unless the `DeveloperToolsAvailability` policy allows it. The last result is in `PROJECT_STATUS.md`.
- Not yet tested in automation: Edge, Brave, Opera, Vivaldi (run locally with `NOAD_BROWSER_PATH`), and Firefox 128 ESR (CI uses the runner's current Firefox).

## Known gaps in automated coverage

- The "Grant access to all sites" button triggers a native browser permission prompt that Playwright cannot click. The probe logic for granted states is unit-tested with fakes instead.
