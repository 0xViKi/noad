# NoAd: Complete Feature List

Every feature, including the small ones, with its status. It is updated as each phase lands.

**Legend**
- ✅ Works now (v1.0.0)
- 🔜 Planned, with the phase that delivers it
- 🟡 Planned, but limited by the browser (the limit is stated)
- ⏳ Later (after v1)
- ❌ Not included (reason given)

"Chromium" means Chrome, Edge, Brave, Opera and Vivaldi. Limits marked "Chromium" apply to the **Standard** flavour; the **Full-engine** flavour (ADR-0012) lifts the network-rule caps.

---

## 1. Foundation (since v0.1.0)

| Feature | Status |
|---|---|
| Installs on Chromium browsers (load unpacked) | ✅ tested in Chromium; you confirmed Vivaldi |
| Firefox build (temporary add-on or Developer Edition/Nightly/ESR) | ✅ passes Mozilla's linter; blocking, modes, pause and statistics tested in Firefox 162 |
| Setup opens automatically on first install: five steps (protection, permissions, look, popup, summary) with Recommended, Maximum or My choice, and Skip | ✅ (4.0.0) |
| Short tours of the popup and the dashboard for new users, once; "Show the tour again" in Settings | ✅ (4.0.0) |
| "Grant access to all sites" button (optional permission) | ✅ |
| Theme: Dark (default) / Light / System, saved | ✅ |
| Finish, saved; setup can be opened again at any time | ✅ |
| Live browser capability report (what this browser can and can't do) | ✅ |
| Live rule-budget table (Chromium's real blocking-rule limits) | ✅ |
| Popup: wordmark, version, browser name, site-access status, capability summary | ✅ |
| Popup states honestly that filtering is not active yet | ✅ |
| NoAd branding (name, full name, tagline, pillars, NO\|AD wordmark, icon) | ✅ |
| Settings survive corruption (backup + reset) and are never overwritten by an older version | ✅ |
| Web pages cannot send messages to the extension | ✅ tested |
| No telemetry, no account, no server | ✅ |
| Release zips for Chromium and Firefox; CI on GitHub | ✅ |

## 2. Core blocking: Phase 3

| Feature | Status |
|---|---|
| Block ads and trackers by URL and domain | ✅ P3 |
| Filter syntax: EasyList / ABP, uBlock Origin extensions, AdGuard subset | ✅ P3 |
| Hosts files and plain domain lists | ✅ P3 |
| Options: `$script $image $media $font $xhr $subdocument $websocket $ping $other`, `$third-party`/`$first-party`, `$domain=`, `$to=`, `$denyallow`, `$method`, `$important`, `$match-case`, `$badfilter`, `$document` | ✅ P3 |
| Exception rules (`@@`) and a documented precedence order | ✅ P3 |
| Regex rules | 🟡 P3: Chromium allows at most 1,000 regex rules and only RE2 syntax; Firefox is unlimited |
| Redirect rules (serve a harmless file instead of blocking) | 🟡 P3/P5: Chromium has a 5,000-rule limit |
| `$removeparam` (strip tracking parameters) | 🟡 P3: Chromium supports exact parameter names only; Firefox supports regex too |
| `$csp`, `$header=` | 🟡 P3: limited on Chromium |
| `$popup` (block pop-up windows) | ✅ Every build: NoAd closes a new tab or window that a page opens to a matching address (checked when it opens and for 5 s after, so blank-first pop-unders are caught). Counted and shown in the Logger as "Pop-up closed". `$popunder` not supported. 3.4.0: **pop-up guard** (Medium and up: a click on a non-link, or on a link to a different site, that opens a tab on another site; sign-in and payment sites let through), per-site **Filters / Block all / Allow**, a notice in the page with the reason (**Open it once**, **Allow on this site**, **Don't show again**) and the popup's list of blocked pop-ups with **Why?** 3.8.0: tab-under (the page is kept), same-site tabs that go on to an ad within 5 s, ads that open on the press, players in blank and `srcdoc` frames; the notice in the accent colour and panel shape. 4.0.1: a tab that starts with the site's own tracking redirect stays open (a button on Instagram that opens `l.instagram.com/?u=…`); `$popup` filters still check its target |
| **Blocked domains** (Dashboard): block one domain and its subdomains as Ads, Privacy or Malware; edit, remove, import (lists, hosts files) and export | ✅ Ads and Privacy: requests from every site and pop-ups to it; Malware: also opening it (NoAd's blocked page). The type sets the statistics category. Up to 10,000 domains. Public suffixes (`co.uk`, `github.io`) refused |
| **NoAd lists**: four lists NoAd keeps in its repository (`filters/`): ad domains, trackers, malware and scams, crypto miners; each entry with why and when it was seen | ✅ (3.3.0; before: one built-in extras list) On in every mode, can be turned off, checked every 24 hours from GitHub, copy shipped with each build. Starts with `clickadu.tech` (Clickadu ad network; the big lists block only `.com`/`.io`/`.net`); the other three start empty. Dashboard → Filter lists shows the domains; `noad extras add` adds one; a unit test checks the files on every CI run |
| A clear message for every rule NoAd can't support (never silently ignored) | ✅ P3 |
| Duplicate and redundant rule removal | ✅ P3 |
| Chromium **Standard** flavour: declarative rules, load unpacked (about uBlock Origin Lite level, extended) | ✅ P3 |
| Chromium **Full-engine** flavour: full engine via policy install (about classic uBlock Origin level) | 🟡 P3: Linux, or domain/MDM-managed Windows/macOS; Vivaldi to be verified |
| Per-OS install scripts for the Full-engine flavour (Linux, Windows, macOS) | ✅ P3 |
| Firefox enforcement via the full in-memory engine (more powerful) | ✅ P3 |
| Rule-budget meter, with an exact list of rules that didn't fit | ✅ P3 (Chromium) |
| **On/off switch** (popup + dashboard) | ✅ P3 |
| **Pause on this site** (popup) | ✅ P3 |
| **Modes: Light / Medium / Strong / Aggressive** (popup + dashboard) | ✅ P3 (parts of Strong and Aggressive arrive in P5 and P6; the UI shows which) |
| **Popup stats**: blocked on this page (ads vs trackers) | ✅ P3 |
| **Popup stats**: blocked today and in total | ✅ P3 |
| **Popup stats**: 7-day sparkline | ✅ P3 |
| **Popup stats**: top blocked domain on this page | ✅ P3 |
| Toolbar badge with the blocked count | ✅ P3 |
| Dashboard page: Overview (switch, mode, stats) + capability report | ✅ P3 |
| Bundled default lists (EasyList, EasyPrivacy), with licence attribution | ✅ P3. 19 lists in all; from Strong also AdGuard URL Tracking and uBO LAN. Optional, off by default: HaGeZi's Multi PRO (about 240,000 domains) |
| Statistics stored as daily totals only, kept 30 days, one-click clear, automatic trimming | ✅ P3 |
| Correctness tests against Ghostery's engine on full real lists | ✅ P3 |
| Speed and memory benchmarks | ✅ P3 |

## 3. Filter lists: Phase 4

| Feature | Status |
|---|---|
| Built-in catalogue of lists | ✅ 11 open lists in 6 categories (fixes, ads, privacy, security, annoyances, hosts); more categories (regional, threat feeds) come with their lists |
| Per list: name, description, source, maintainer, licence, rule count, last update, recommendation | 🟡 Dashboard shows name, source host, licence (linked), version and date, rule count (after a download), last and next check, errors; which mode uses it. No per-list description or recommendation text yet |
| Catalogue search, category filter, sorting | 🟡 Search and category filter; lists are grouped by category (no other sort) |
| Subscribe / unsubscribe / enable / disable / pause | ✅ Dashboard → Filter lists: turn any list on or off, add and remove your own lists |
| Add a custom list by URL (incl. GitHub/GitLab raw files) | 🟡 HTTPS (or HTTP to this computer), up to 20; NoAd asks for access to that one host. On Chromium Standard it shares a reserved 25,000-rule dynamic budget |
| Import local files (.txt .list .hosts .dat, JSON) | ✅ Text lists and hosts files (file picker); JSON settings backups through the uBO/AdGuard import |
| Automatic updates (configurable interval), update on startup, manual update | 🟡 Hourly check following each list's `! Expires:` (12 h–14 d), first check 5 min after start, manual update, auto-update switch; the interval is the list's, not user-set |
| Update status, last-updated time, failure reports, automatic retry | ✅ Shown per list in the dashboard, plus a report after each update; retry backs off 1 h → 24 h |
| Safe updates: size limits, validation, previous versions kept, one-click rollback | ✅ 25 MiB cap, format and UTF-8 checks, sanity gates with held versions (use it anyway / discard), 3 versions kept, one-click rollback |
| A failed update never breaks the working setup | ✅ The version in use stays; failed activation rolls back automatically (browser-tested) |
| Warnings: duplicate lists, overlap, invalid rules, outdated, oversized, suspicious sources | ✅ "Analyse lists" in the dashboard; explained, never acted on. On Chromium Standard, lists still on their bundled version are left out (that build carries only compiled rules) until their first update |
| "Which lists contribute the most rules" | ✅ Rules per list, rules only in that list, rules shared with others, ignored lines |
| Import uBlock Origin / AdGuard backups, with a compatibility report | ✅ Preview first; lists (mapped to the catalogue, else subscribed by address), your rules, trusted sites. Dynamic filtering, per-site switches and other settings are reported as not supported. Undo restores the previous setup |
| Rule budget meter (Chromium) | ✅ Live counts from the browser against the share reserved for list updates, per-list additions and drops |
| Licence of every bundled list checked against its header; notices and licence texts shipped | ✅ `THIRD_PARTY_NOTICES.md`, `licenses/` in every build |

## 4. Advanced blocking: Phase 5

| Feature | Status |
|---|---|
| Cosmetic filtering: hide leftover ad boxes and empty spaces | ✅ P5.1, on sites NoAd has access to (all sites once granted at onboarding). Stylesheets are injected by the browser as user styles: the page cannot see, override or remove them |
| Site-specific and generic hiding rules, plus exceptions | ✅ including `$generichide`, `$elemhide`, `$specifichide`; exceptions apply across lists |
| Advanced (procedural) hiding: `:has-text`, `:upward`, `:xpath`, `:remove()`, `:style()`… | ✅ `:has`/`:not` with procedural arguments, `:has-text`, `:matches-css`, `:matches-attr`, `:matches-path`, `:matches-media`, `:min-text-length`, `:upward`, `:xpath`, `:watch-attr`, `:remove()`, `:style()`, `:remove-attr()`, `:remove-class()`. Not supported (rules dropped and counted): `:others()`, `:matches-prop()`, `:shadow-dom()`, `:-abp-properties()` |
| Works on dynamic pages and single-page apps | ✅ one throttled observer per frame re-runs procedural filters and reports new class and id names; elements that stop matching are shown again. Frames included (`about:blank`, `srcdoc` and `data:` frames since 4.0.5, with the rules of the page around them) |
| Cookie-banner, newsletter-popup and sticky-overlay removal (Strong mode) | ✅ P5.5e, by the annoyance and cookie lists turned on in Strong and Aggressive (Fanboy's Annoyance, uBO Annoyances and Cookie Notices); sticky ad bars by EasyList in every mode. Fixture-tested on Chromium and Firefox (OneTrust banner, newsletter modal added later, sticky ad, look-alike content kept) |
| Restores scrolling when an overlay locked the page | ✅ Strong and Aggressive, top frame: when `html` or `body` is locked (`overflow: hidden`), the page is taller than the window, no fixed element the page shows covers the centre, and a fixed element is hidden. The site's own open dialog keeps its lock; if the site shows an overlay again, its styles come back |
| Never auto-clicks consent buttons (hiding is not consent) | ✅ By design: NoAd has no code that clicks or answers a consent tool. The fixture test checks that the consent handler never ran and no consent cookie was set |
| Explains when content is locked server-side (no paywall bypass) | ✅ When the site marks the page as not free (schema.org `isAccessibleForFree: false`, the markup paywalled sites give search engines), the popup says so and that NoAd does not bypass paywalls. Pages without that markup get no note |
| Scriptlets (neutralise anti-adblock and ad scripts): uBlock Origin 1.77.4's, all 99 (ADR-0013) | ✅ P5.2, on sites NoAd has access to. Before the page's own scripts once you allow user scripts (Chromium: "Allow User Scripts" switch on NoAd's details page; Firefox: a permission, offered at onboarding). Without that they still run, but can be too late for a page's first scripts; onboarding and the capability report say so. Rules for entity domains (`example.*`) always use the later path. `trusted-*` scriptlets only from uBO's own lists |
| Redirect resources (harmless stand-ins for blocked scripts): uBlock Origin's 48 | ✅ P5.2. Chromium Standard redirects only with all-sites access; without it those requests are blocked. Firefox and Chromium Full: always |
| HTML filtering (`##^`, AdGuard `$$`) | ✅ Firefox, P5.5d: elements removed from the page's HTML before the browser parses it, so a removed script never runs. CSS selectors with `:has-text()`, `:has()`, `:not()`, `:min-text-length()`, `:upward()`, `:xpath()`; AdGuard `tag-content` and attributes. 456 rules in the bundled uBO lists apply. Exceptions `#@#^`; pause, cosmetic-off sites and `$elemhide`/`$specifichide` turn it off. The logger notes what was removed. UTF-8 pages, and pages declaring another charset (rewritten as UTF-8); pages over 16 MiB pass unfiltered. ❌ Chromium (no API) |
| **Banish** (the element picker; hides for good): hover, highlight, ↑/↓ to parent or child, selector candidates with match counts, block-the-request suggestions, edit, preview, save to "My filters", undo; "My filters" panel in Filter lists | ✅ Started from the popup (**Banish** in Simple and in the Hide view); top frame only. **Preview** is a toggle button. **Hide on**: this site, the whole domain (registrable domain), or all sites (a filter with no site name; warned) |
| **Snooze** (hide until the page loads again) | ✅ Popup → Snooze: click elements to hide them at once; the page never sees those clicks (capture phase). Each one comes back at the next page load (a reload or a link; since 4.0.1) or when the tab closes. Undo (`Ctrl/⌘+Z` or the toolbar), a right-click or Esc stops. Popup and Dashboard → Hiding list them with **Keep** (save to My filters for the site, the domain or all sites) and **Show**. Plain CSS selectors only, checked in the background; top frame only. |
| **Unlock scroll** | ✅ After each click with Snooze, and as a popup button: gives `html`/`body` scrolling back (`overflow`, `position: fixed` locks, `pointer-events: none`) and hides fixed backdrops that cover ≥90% of the window and hold almost no text and no controls. Top frame |
| **Annoyances per site**: sticky headers and footers, floating video players, newsletter and sign-up pop-ups, chat widgets | ✅ Popup → Hide → "Annoyances on this site": off by default, per site (config v13). Chat: 24 known vendor selectors (Intercom, Drift, Zendesk, HubSpot, Tidio, Crisp, Tawk…). Sign-up pop-ups: vendor selectors plus fixed dialogs with an e-mail field and sign-up words (scroll is unlocked). Floating video: small fixed boxes holding a video or a known player frame. Sticky: wide fixed or sticky bars at the top or bottom stop following the scroll (stay in the page). Page checks run in the top frame after load and on changes, at most once a second and 40 times per page, scanning at most 3000 elements. Heuristic: can miss some, and can catch a site's own bar |
| **Per-site hiding off** | ✅ Popup → Hide → "Hide elements on this site" (the site setting `cosmetic`); Dashboard → Hiding lists those sites with Turn on |
| Dashboard → **Hiding** | ✅ Saved hiding filters by site (search, Delete), snoozed elements in open tabs (Keep, Show), annoyance kinds by site (Clear), sites with hiding off |
| Banish warns when a rule is too broad or would hide main content | ✅ Shows the match count; refuses rules that hide the whole page; asks for confirmation before hiding the main content (`main`, `article`, `[role=main]` or the largest text block) |
| **DNS-style domain blocking** (hosts, DNS blocklists, wildcards, allowlists) | ✅ Hosts files and domain lists are parsed as domain rules (bundled StevenBlack hosts list, or your own file or address in Filter lists); a blocked domain is blocked with its subdomains, as a page too. Allowlist: paused sites and `@@` rules |
| DNS page: blocked and allowed domains, source list, reason | ✅ P5.5c. Dashboard → DNS: where domains can be blocked (NoAd, the browser's secure DNS, a filtering DNS service, the operating system) and that NoAd never changes DNS settings; check a domain (as a page and as a third-party load: blocked, allowed or no rule, with the rule and list; exact on Firefox and Chromium Full, whole-domain rules only on Chromium Standard); most-blocked domains; hosts lists in use |
| **Blocked page** with "Proceed once" | ✅ P5.5c. A page blocked by a rule or the denylist opens NoAd's blocked page: the address, the rule and its list (or "Your site settings"), Go back (or Close tab), Proceed once (that site in that tab, until the tab closes; its requests are still filtered) and Site settings. After 3 s the page leaves by itself: back to the page before the block, or the tab closes when there is none (a pop-up, a new tab); **Stay on this page** stops that and shows the choices. Going back skips the browser's error page for the blocked address, so it does not open the blocked page again. Chromium Standard: shown when the browser reports NoAd's rule (unpacked install); the browser's error page shows for a moment first |
| CNAME uncloaking (catch trackers disguised as first-party) | ✅ Firefox, P5.5c: off by default; switch in Dashboard → DNS. A request no rule matched is matched again under its host's canonical name when that name is on another site; answers kept 10 minutes. The logger notes "CNAME: a → b". ❌ Chromium (no DNS API) |
| Per-site settings: block scripts / images / 3rd-party / frames, cosmetic toggle | ✅ P5.5a. Popup ("Site settings") and Dashboard → Sites. A setting covers the site and its subdomains; the most specific listed site applies. "Block scripts" also stops inline scripts (a page CSP). Site settings come before every list and rule; a paused site gets nothing. Chromium Standard: DNR rules at the top-level site (`topDomains`); a Chromium too old for that uses the requesting frame instead, and NoAd says so |
| Per-site allowlist and denylist | ✅ Allowlist = paused sites. Denylist blocks a site as a page and wherever other pages load it (a page opens NoAd's blocked page) |
| Per-site protection mode | ✅ (after 1.0.0) Popup → Mode → All sites / This site; Dashboard → Sites. Firefox and Chromium Full: the engine loads the lists of the strongest mode in use and leaves out, per page, the lists above the site's mode (the Full DNR backstop runs the weakest mode in use). Chromium Standard: ⚠️ partial — the site's mode sets element hiding, scriptlets and the Aggressive third-party script and frame block (dynamic rules); network lists follow the global mode, as DNR cannot switch a ruleset on for one site |
| Popup live feed (latest 5 blocks on the page) | ✅ (after 1.0.0) Memory only. Chromium: domains when loaded unpacked (as installed); a packed install shows the category |
| Popup tabs (Site, Hide, Stats, Security), 380 px, no page scroll; count shield split by category (hover a part for its count and share) | ✅ (after 1.0.0; shield in 1.2.0) |
| Popup Undo bar (pause, off: 5 s), letter-grade card with reasons, icon footer | ✅ (1.2.0) |
| Popup blocked-domains list with Allow / Undo (exception for the site in My filters) | ✅ (after 1.0.0) |
| Popup "Loaded from others" list with Block / Undo (`||domain^$domain=site` in My filters) | ✅ Read from the page's Resource Timing entries (top frame only; the browser keeps up to 250 entries unless the page raises it); needs access to the tab (site access, or the popup's `activeTab` on Chromium). Requests NoAd blocked are not listed there |
| Popup "Site broken?" (lower site mode, pause, Logger) and Logger filtered to the tab | ✅ (after 1.0.0) |
| Popup action row: Pause ▾ (15 min, 1 h, 24 h, until you resume), Reader, Clean link (copy without tracking parameters), Forget (site data, after a confirmation; optional permission) | ✅ (2.0.0) Replaces the quick chips: Block scripts is in Site settings, hiding in the Hide tab |
| Popup stats: Site-tab strip (today, 7 days, all time, week bars; a click opens Dashboard → Statistics); Page tab (3.1.1, was Stats): blocked here, other sites on the page blocked of loaded, Blocked and Loaded lists, last 5 blocks, count on the tab label | ✅ (2.0.0, Page tab 3.1.1) NoAd's own local counters only; the global numbers are in Dashboard → Statistics |
| Display settings: mode picker style (Sliding chip, Level pips, Shield cards; Hex cells, Terminal, Threat ladder in 3.0.0); popup Simple or Advanced view with a side rail (3.5.0; the Cards, Tiles and Chips styles and the width setting were removed); 460 × 480 px, one header in both views, logo in the rail, ON | OFF switches lime/magenta (3.6.0); 3.7.0: four mode pickers (Hex chain replaces Hex cells; Terminal and Threat ladder removed), Simple view with six tools in two rows (Unlock page and Clean link added), Resume button in the paused colour; 3.8.0: Simple view with one mode lower on this site, back, and Pause 1 h | ✅ Setup steps 3 and 4 and Dashboard → Appearance; saved in backups (config v14, v16, v18, v19, v20) |
| **Messages** in the popup: this session's blocked pop-ups, blocked pages and password warnings, with the reason and the buttons; bell in Simple, fifth view in Advanced, number of new ones | ✅ (4.0.5) At most 50, in `storage.session` only; private windows' messages show only there and go with their tab. On/off, and whether the popup may open by itself, in Settings → Messages |
| Blocked page in a private window (Chromium): back to the page before with a notice, or the popup opens by itself; red "!" on the icon | ✅ (4.0.5) Tested in Chromium with a real private window and the real popup; not checked in Vivaldi. Firefox opens NoAd's blocked page as before |
| Blocked pop-up notice: Card or Slim, 5 s countdown that waits under the pointer; notice, Snooze and Banish in your theme, accent and panel shape | ✅ (4.0.0) Config v20 |
| Appearance (3.0.0; its High contrast theme was removed in 4.0.5): 6 accent colours, 5 heading fonts (bundled, OFL), 6 panel shapes, background grid, number style, motion level (Full, Reduced, Off); popup width, text size and start tab; dashboard start section, density, 5 power buttons and 12 animation choices; live popup preview; Reset to defaults with Undo. 3.2.0: five groups that fold, with a summary line; power effects Surge, Glitch, Reactor, Scan and Blackout over the whole dashboard (only Surge is left, and since 4.0.1 only in the popup); panels dimmed while NoAd is off. 3.7.0: 7 accents (lime, cyan, magenta, violet, solar, plasma, ember) with an opposite paused colour each; 3 heading fonts (Space Grotesk, Rajdhani, Exo 2); 4 panel shapes (Neon, Notch, Frame, Rail) on the dashboard, the popup and the Snooze and Banish bars; 3 switch styles (Segmented, Glow pill, Rocker I/O); Motion is one choice (Full, Reduced, Off) with six fixed effects; paused toolbar icon: the logo with a pause dot, no number. 4.0.1: six power buttons (Hex ring, Reactor core, Hex swarm, Shield lock, Stargate, Sunrise), each with a start, a movement and a power-down; pictures on most choices; live previews of the popup, the dashboard and Reader view; the Reader theme, also in the setup; a brighter light theme with its own toolbar icon | ✅ (3.0.0; groups and power effects 3.2.0; 3.7.0 set) Config v19 migrates old values (volt → solar, amber → ember; old fonts → Space Grotesk; rectangle and circuit → Neon, chamfers → Notch, HUD → Frame; Hex cells, Terminal and Threat ladder → Hex chain or Sliding chip; `motionFx` removed); v21: Keycap, Slide bolt and Rotary dial → Hex ring. Every animation moves only transform or opacity (3.2.0); the power buttons also move strokes and stop when they are not on the screen. The theme-change animation uses view transitions (Chromium); Firefox changes the theme at once. Contrast of each accent's line colour checked in unit tests (≥ 4.5:1 on the light and dark surfaces) |
| Toolbar badge in the accent colour; pause sign (II) in the opposite colour on paused sites; grey icon and no number while off on all sites | ✅ (3.0.0) |
| Popup height follows the open tab (up to 520 px at medium text, animated, reduced motion respected) and shrinks again after a long tab | ✅ (3.0.0; cap and shrink fix 3.1.1) Chromium browser tests check the fit on each tab, the cap and no minimum height on the popup page; the window resize was not checked in Vivaldi |
| Global on/off in Dashboard → Overview ("NoAd on all sites"); popup off state with Turn on | ✅ (2.0.0; own Power panel in 3.0.0) |
| Off on all sites for a time (15 min, 1 h, until the browser restarts, until you turn it on); back on by alarm or at browser start with an Activity entry and an optional notification; off banner on every dashboard section; popup says when NoAd turns on again | ✅ (3.0.0) The Power panel shows the shortcut key for the switch; there is no default key (Chromium allows default keys for four commands, all in use) |
| Dashboard About page: author, build (version, codename, build, browser, licence, source), promises, credits | ✅ (2.0.0) The author picture ships in the extension; the page loads nothing from the internet |
| Dashboard Overview band: status, mode, today by category (shield), 7 days | ✅ (after 1.0.0; shield in 1.2.0) |
| Author credit (0xViKi) in the dashboard and setup footers | ✅ (after 1.0.0) |
| Temporary per-site exceptions with expiry | ✅ "Pause for 1 hour" in the popup; any length from 1 minute to 30 days through RPC. An alarm ends the pause on time, also after a restart |
| Reset a site to defaults | ✅ Removes the site's settings and its pause (subdomain entries stay) |
| Custom and Allowlist-only modes | ✅ P5.5b. Custom: a protection profile with your own list choice. Allowlist-only (Dashboard → Profiles): blocks every third-party request except to trusted hosts you list (subdomains included); first-party requests follow your lists; paused sites are not affected. It comes before list exceptions, so trust a host instead of writing `@@` rules for it |
| Multiple custom profiles: duplicate, rename, import/export, per-site assignment | ✅ Two kinds (Dashboard → Profiles). **Protection profiles** save the mode, the catalogue lists turned off, the custom lists turned on and Allowlist-only, for every site; apply one by hand, and NoAd shows when the setup changed since. **Site profiles** are named site settings, given to sites in the popup or Dashboard → Sites; changing a profile changes every site that uses it. Up to 20 and 50. Export to JSON (names and settings only) and import as copies |
| Automatic profile choice by site rule (always visible, never silent) | ✅ A site profile given to a site applies to its subdomains too (the most specific listed site wins). The popup always names the site profile in use and the active protection profile; protection profiles never switch by themselves |
| **Network request logger**: live list, filter, search, sort | ✅ Dashboard → Logger: every tab's requests while the view is open, newest first; filter by outcome, tab and text; details per request. Needs site access; on Chromium Standard also the optional `webRequest` permission (asked for in the section) |
| Logger: why blocked/allowed, which rule, which list | ✅ Firefox and Chromium Full: the engine's rule text, list and line (*observed*); DNR backstop blocks on Chromium Full: the engine's rule, labelled *inferred*. Chromium Standard (unpacked): the DNR rule that matched, in words, with its list (*observed*); blocks with no NoAd rule reported are labelled as such |
| Logger: create a block or allow rule from a request | ✅ Suggested `||host^` or `@@||host^$domain=page`, editable, saved to "My filters" |
| Logger: temporary allow/block (session only) | ✅ "Until the browser closes" in a request's details; a Temporary rules panel (keep in My filters, remove, remove all). Tier 1: they win over site settings and every list. Plain allow/block network rules only (no regex, redirect, removeparam, CSP). Chromium: DNR session rules; Firefox and Chromium Full: a session engine. Never in backups |
| Logger: export to JSON and CSV | ✅ The filtered requests; CSV cells that a spreadsheet would read as formulas are neutralised |
| Logger is memory-only (nothing saved to disk) | ✅ Records only while the Logger view is open; emptied 15 s after it closes |

## 5. Privacy & security: Phase 6

| Feature | Status |
|---|---|
| Skip tracking redirects (`$urlskip`) | ✅ Google, Facebook, Instagram, YouTube and Outlook Safe Links wrappers in NoAd's URL-cleaning list (every mode), plus 217 in uBO Privacy (Medium and up). Trusted only from uBO and NoAd lists. Chromium Standard: through NoAd's skip page, needs all-sites access. 4.0.1: also for links that a site opens from a button, and in private windows |
| URL cleaning (remove utm_, fbclid, gclid…) | ✅ NoAd's built-in list (51 exact names, every mode, can be turned off) plus uBO Privacy's `$removeparam` rules; page and frame addresses. Chromium: needs all-sites access; parameters by pattern are not supported there |
| WebRTC IP-leak setting | ✅ Dashboard → Privacy: the browser's own setting (optional `privacy` permission), "Public address only" recommended; a mitigation, not a guarantee |
| Third-party cookie setting | ✅ The browser's own setting, shown as such (Chromium: third-party cookies; Firefox: cookie policy). Also link-click pings, preloading, Chrome's Topics / Protected Audience / ad measurement, Firefox tracking protection and resist-fingerprinting. A setting another extension or a policy controls is shown as locked |
| Fingerprinting mitigation | 🟡 Opt-in fingerprint guard (any mode): canvas readouts get per-page-load noise; WebGL renderer, CPU cores and device memory read as common values. Opt-in stronger guard on top: audio readouts get noise, screen size reads as the window size, colour depth 24, the local-font list is refused. Partial, never claimed complete: CSS font probing, time zone and Web Workers are not covered. Firefox's resist-fingerprinting is offered too |
| Camera / microphone / location / notification permission audit | 🟡 Site report lists what the current site holds (geolocation, notifications, camera, microphone, clipboard reading, persistent storage, MIDI, storage access) and counts granted ones in the score. Read-only: you change them in the browser's own site settings. No list of every site's permissions (that needs Chromium's `contentSettings`, not requested) |
| Block notification-permission spam | ✅ Opt-in: sites asking for notification permission get "denied" without a prompt (Notification, Push and Permissions APIs); sites already allowed keep working; paused sites are not affected |
| Malware, phishing and cryptomining domain blocking (open threat lists such as URLhaus) | ✅ URLhaus and the phishing list (PhishTank, OpenPhish, IPThreat) in every mode; NoCoin, HaGeZi's Fake (scams, fake shops) and DurableNapkin's Scam Blocklist from Medium; domain-level editions (single URLs on good hosts are not blocked); updated every 12 h; a blocked site shows a security warning; counted as "Threats" |
| Lookalike / fake-domain warnings (e.g. `paypa1.com`, mixed-alphabet domains) | ✅ Popup card and Dashboard → Security, with confidence: look-alike letters (Cyrillic, Greek, accents, `1`→`l`, `rn`→`m`), mixed alphabets, whole-script look-alikes, brand + phishing word, brand in front of another site, typos of long brand names. About 40 brands. Also "Check an address" for a link before you open it |
| Fake login page warning | 🟡 Heuristic, with confidence: password form on HTTP, posting over HTTP, posting to another site, on a look-alike or bare-IP site. Measured 2 s after load (later forms in single-page apps are not seen) |
| Suspicious redirect-chain detection | ✅ The page's redirect chain in the site report: hop count, sites crossed, link shorteners, HTTPS→HTTP downgrade, chain ending on a look-alike. Chromium Standard: needs the request-logger permission |
| Dangerous download warnings | 🟡 Dashboard → Security, after you allow the optional `downloads` permission: programs, double extensions, hidden text-direction characters, padded names, type mismatches, macro documents, HTTP sources, hosts on threat lists. Names and sources only: file contents are not scanned. Shown in the dashboard, no pop-up notification yet (P8) |
| HTTPS / certificate details | 🟡 Firefox only (site report: state, protocol, cipher, certificate subject and issuer, expiry, HSTS); Chromium gives extensions no TLS details. NoAd never overrides the browser's own warnings |
| Site security panel: third parties, trackers, warnings, permissions | ✅ Popup card (score and medium/high warnings) and Dashboard → Security (full report). Page facts need NoAd's access to the site |
| Privacy score with a published formula and per-site breakdown | ✅ [docs/PRIVACY_SCORE.md](PRIVACY_SCORE.md); every score shows each deduction and what was not measured |
| Third-party script and resource audit | 🟡 The sites whose resources loaded on the page (Resource Timing), by registrable domain; not split by resource type |
| Scam-page guard (tech-support and "your PC is infected" pages) | 🟡 On by default: back-button trapping (history floods), dialog loops, forced full screen right after you leave it, keyboard lock, pop-up floods. Pages still load; only those tricks are refused |
| Clipboard guard | ✅ On by default: pages may write to the clipboard only right after you click or press a key; a copied crypto-wallet address that a page swaps for another is put back |
| Clean copied links | ✅ On by default: tracking parameters (NoAd's 51 names) are removed from links you copy from a page |
| Session-recorder warning | ✅ Popup note when a page loads one of 14 session-recording services (Hotjar, FullStory, Clarity, LogRocket…); Ignore / Warn (default) / Block. Block turns on NoAd's list in every mode (third-party requests, not page loads) |
| Password-field warning | 🟡 On by default: before you type a password, a notice (style of the pop-up notice, 4.0.1) when the site looks like a known brand or like a site where you used a password, when the page is http, or (gently) when it is new to you. Site names only, kept in this browser; can be cleared. I know this site remembers it; Leave this page goes back or closes the tab. Notices of different kinds stack, at most four. Heuristic |
| Forget a site | ✅ Dashboard → Privacy (optional `browsingData`): delete one site's cookies and storage now, or by itself 15 s after its last tab closes; keep-list for sites never forgotten by themselves |
| HTTPS upgrade | ✅ Off by default: http pages of public site names load over https; if that fails NoAd loads the http page and stops upgrading that site (list can be cleared). Needs site access. Firefox's HTTPS-Only Mode is shown and settable; Chromium browsers do not expose theirs |
| Extension audit | 🟡 Dashboard → Security (optional `management`): your other extensions with their site access, powerful permissions and install source, riskiest first; Turn off / Remove. Power and origin, not a code scan |
| Newly-registered-domain warnings | ❌ no reliable local data; NoAd won't judge a site by its age |

## 6. Reader Mode: Phase 7

| Feature | Status |
|---|---|
| One-click Reader Mode toggle (popup) and keyboard shortcut | ✅ Popup "Reader view" button; `Alt+Shift+M` (change it in the browser's extension shortcut settings). Both give NoAd access to that tab only (`activeTab`) |
| Extracts title, author, date, text, headings, lists, images, captions, tables, quotes, links | ✅ Mozilla Readability on a pruned copy of the page, plus NoAd's metadata (JSON-LD, OpenGraph, `<time>`), lead-image and title layers; measured on a 38-page corpus (`docs/TESTING.md`) |
| Removes ads, nav bars, sidebars, popups, social widgets | ✅ Elements the page hides (also by NoAd's cosmetic filters), page chrome and in-text ad slots are removed before extraction; the result is rebuilt from an allowlist (no scripts, handlers, styles, frames or forms) |
| Themes: light, dark, sepia | ✅ Eight: Follow the system, Light, Paper (faint texture), Sepia, Dark, OLED black, High contrast (black, white and yellow, underlined links), Cyberpunk (NoAd's neon palette, Space Grotesk headings, chamfered controls, faint scanlines; no motion in the text). Body text is at least 7:1 against the background in every theme (WCAG AAA), secondary text at least 6:1 |
| Font size, font family, line spacing, content width | ✅ 12–32 px; spacing 1.2–2.4; narrow, medium, wide. Bundled fonts (OFL-1.1, Latin and Latin Extended): Literata (serif), Atkinson Hyperlegible Next (sans), JetBrains Mono (mono and code), Space Grotesk (Cyberpunk headings); or the system font. Each font is a separate script, injected only when Reader view needs it, and added to the page's font set from memory only while the view is open (so the page's CSP cannot block it). Other scripts (Cyrillic, Greek, Arabic…) use system fonts |
| Text-only mode, image controls, reading progress bar | ✅ Images full, small or none (text only); progress bar at the top |
| Reading time | ✅ "N min read" before you start and "N min left" as you scroll (from the article's word count) |
| Contents | ✅ For articles with 2 or more headings (3.1): a bar with a line that fills as you read, a mark per heading, the minutes per section, a progress bar under the current section and the minutes left; click a heading to go to it. Windows 1100 px or wider: beside the text, open at the start, see-through until hover or keyboard focus. Narrower: opens over the text. Key **T** |
| Reader settings layout | ✅ (3.1) A "Text and theme" button in the top bar: theme tiles in each theme's colours, "Aa" font buttons, text size presets (16, 19, 22, 26 px) and − / + for 12–32 px, a sample line, spacing, width, images, focus. Key **S**. Your accent colour for links, progress and marks in every theme but High contrast |
| Focus mode | ✅ Off, Dim (every block except the one on the reading line is dimmed) or Dim + ruler (a band marks the reading line). Saved with the other preferences. Top-bar button and key **F** step through them (3.1) |
| Read aloud | ✅ Toolbar button: reads from the first block on screen, block by block, marking and following the block being read; pause, stop, speed 0.5–2×, voice. Uses only the browser's voices installed on this computer (`localService`); online voices, which send text to a server, are never used, and the button is off when there is no local voice. Not tested with real voices here (the test browsers have none): the logic is tested with a stand-in speech engine |
| Turns off instantly without reloading the page | ✅ Esc, the × button, the popup or the shortcut; the page's DOM is restored exactly (tested by a snapshot diff on every corpus page in Chromium and Firefox) |
| Per-site preferences; auto-open on chosen sites | ✅ "This site only" in Reader view; Dashboard → Reader view for defaults, auto-open sites and per-site article selectors. Auto-open needs NoAd's access to the site |
| Clear message when a page can't be converted | ✅ A short message in the page: no article, too little text, mostly links, or a list of short items |
| No paywall or login bypass | ✅ By design: only what is already in the page is used |

## 7. Dashboard & UX: Phase 8

| Feature | Status |
|---|---|
| Full dashboard with sidebar: Overview, Statistics, Privacy, Logger, Lists, Rules, Sites, Profiles, Security, DNS, Reader, Performance, Activity, Import/Export, Settings, Diagnostics | ✅ P8: 16 sections, each loaded on first use. Overview's first meaningful render: 40 ms median (budget 600 ms) |
| Simple / Advanced mode | ✅ Simple shows 10 sections; Advanced adds Logger, Rules, Profiles, DNS, Performance and Diagnostics. Switch in the sidebar and in Settings; a section opened by link stays listed while open |
| Charts: blocked over time, categories, top domains, top trackers, list contribution | ✅ Dashboard → Statistics: 30-day stacked chart with a table view, category share, top domains, top tracker domains, blocks per list |
| Interactive tracker relationship graph (observed vs inferred clearly marked) | ✅ Opt-in (it keeps which domains were blocked on which sites; turning it off deletes that data). Sites are squares, trackers circles; inferred links are dashed; hover readout, legend and a table view. Move and zoom (3.1): drag, wheel or + / − at the pointer (50–800 %), double-click a node, Fit, Reset, mini-map, arrow keys |
| Performance panel (NoAd's own overhead) | ✅ Startup time, engine build and match timings (Firefox, Chromium Full), content-script cost per frame, storage used, DNR rule budget |
| Activity history | ✅ Dashboard → Activity: list updates and failures, threats blocked, risky downloads, settings and protection changes; grouped by day, filter, clear. At most 500 entries |
| Notifications: security events, update failures (no spam for ordinary blocks) | ✅ Optional `notifications` permission (asked in Settings). Risky downloads and failed or held list updates only; at most one per kind per 10 minutes; click opens Activity |
| Notification preferences | ✅ Settings: security warnings and list failures, each on/off |
| Command palette | ✅ `Ctrl+K` / `⌘K` or the Search button: open sections, turn protection on/off, change mode; an action says "Done" and the palette stays open |
| Search across lists, rules, domains, sites, logs | ✅ In the palette: sections, lists, My filters rules, blocked domains, sites with settings, activity, logger hosts; accent- and case-insensitive, all words must match |
| Keyboard shortcuts: toggle protection, reader, dashboard, logger, Banish, pause | 🟡 Six commands. Suggested keys: Reader `Alt+Shift+M`, dashboard `Alt+Shift+D`, pause on this site `Alt+Shift+O`, Banish `Alt+Shift+E`. Chromium pre-assigns at most 4, so logger and protection have no key until you set one in the browser's shortcuts page |
| Local filter-list recommendations from your browsing (opt-in, explained) | ✅ Off by default (Lists and Settings). Counts only, on this device: pages with a cookie-consent banner and page languages. Suggests the cookie-notice list (when your mode does not use it) and a regional list for German, French, Spanish/Portuguese, Dutch, Russian/Ukrainian/Belarusian, Turkish, Japanese or Chinese pages; says when a common language has no known list. Subscribing adds it as one of your lists |
| "This site may be broken by filtering" detection | 🟡 Best effort, in the popup: three or more blocked requests to the site itself, three loads of the same address within a minute, or an anti-adblock message. "Pause NoAd on this site" is one click away. NoAd never says it is sure |
| Anti-adblock wall detection | 🟡 Best effort, top frame, once 2 s after load: short visible text such as "Ad blocker detected" or "disable your ad blocker" (English, German, French, Spanish, Italian). Messages drawn in images or added later are missed. NoAd only reports it; it does not defeat the wall |
| Font subsetting to shrink the extension | ✅ Latin and Latin Extended only, woff2 only: 6 font files, 209 KB (was 18 files). Other scripts use the system fonts |
| Accessibility | ✅ axe (WCAG 2.2 A/AA and best practice) on the popup, onboarding, the blocked page, every dashboard section and the command palette, in dark and light: no serious or critical violations. Reduced motion respected |

## 8. Developer tooling: Phase 9

| Feature | Status |
|---|---|
| Rule editor: highlighting, autocomplete, error messages, rule explanations | ✅ Dashboard → Rules, CodeMirror 6. Highlighting for comments, `!## ` groups, `@@`, anchors, `$options`, regex, cosmetic separators and procedural operators. Completion of network options after `$`/`,` and procedural operators after `:`. Every line is checked as a save checks it (errors stop a save, warnings do not). The rule at the cursor is explained in words, with its precedence tier |
| Editor: search/replace, comments, grouping, undo/redo, version history | ✅ Find/replace panel, toggle comment (`!`), `!## Title` groups that fold and are listed beside the editor, undo/redo, and the last 20 saved texts (each save, picker, logger and backup import keeps the text it replaced; open one in the editor, then save) |
| Rule simulator: enter a URL + type, see matching rules, exceptions, final decision, why | ✅ Rules → Test a request: the deciding rule with list, line and tier, the rules it wins over, removed parameters, CSP, and what applies before any list (protection off, paused site, temporary rule, site setting) |
| Simulator shows per-browser differences | 🟡 The answer comes from this browser's build: Chromium Standard asks Chromium itself (`testMatchOutcome`) and adds notes where the DNR form differs from the engine (rules DNR cannot express, `$badfilter` across lists, redirects without site access). The CLI (`noad test-url --target`) answers for all three builds |
| Test rules without saving | ✅ Unsaved lines in the editor are added to the test as a draft (user tiers); Chromium Standard then uses NoAd's model of DNR matching, checked against Chromium on a 535-request corpus. A deleted but unsaved rule still counts |
| CLI (`noad`): validate lists, compile, test URLs, import/export, inspect, diagnose | ✅ `dist/cli/noad.mjs` (Node 22): validate, inspect, compile (DNR), test-url (one URL or a JSONL corpus), import (uBO/AdGuard → NoAd backup), export (every part), diagnose. See `apps/cli/README.md` |
| Developer diagnostics: engine status, compile info, debug log, config inspector | ✅ Diagnostics: backend state, active lists or rulesets, last engine build (time, cached lists), what Chromium holds (static rulesets, dynamic and session rules), dynamic-rule budget; an in-memory debug log (failed RPCs, failed syncs); a read-only settings inspector |
| Full backup / restore, automatic backup before big changes, rollback | ✅ NoAd backup file; restore points (last 5) before a backup import, a uBO/AdGuard import, a restore, applying a protection profile, importing profiles, and a settings repair; My filters versions; list version rollback (Lists) |
| Export: everything, lists, rules, allowlist, denylist, profiles (JSON + text) | ✅ Import/Export → What to export. Lists and rules as text are importable by uBlock Origin and AdGuard. The CLI writes the same files |
| Import preview, conflict and duplicate report | ✅ Before a NoAd backup replaces anything: changes, added, removed, conflicts (same site, list or profile with other settings: the file wins) and duplicates in the file. uBO/AdGuard imports have their own compatibility preview (P4) |
| Move settings between browsers (manual export/import) | ✅ The backup format is the same in every build (settings version 10). Lists a build cannot use are kept and reported. Tested: a Firefox backup is read by the CLI for every target |

## 9. Hardening & release: Phase 10

| Feature | Status |
|---|---|
| Automated tests on Chrome, Edge, Brave, Opera, Vivaldi and Firefox | ✅ Chrome for Testing 158, Edge 155 and Firefox 162 run the whole suites. Brave, Opera and Vivaldi were not available on the build machine: the suite runs on them with `NOAD_BROWSER_PATH` (BROWSER_COMPATIBILITY.md) |
| Security tests (malicious lists/imports, message boundaries, injection) | ✅ `tests/security`: every message method from every sender kind, hostile lists, backups and configs, unsafe URLs, manifest least privilege, a scan for unsafe DOM calls |
| Regression suite | ✅ `tests/regression`: every fixed bug with the test that guards it |
| Performance report | ✅ `docs/PERFORMANCE.md`, with engine gates in every test run |
| Complete documentation set (user guide, privacy, security, filter syntax, API, troubleshooting) | ✅ See the README's documentation table |
| Licence audit and third-party notices | ✅ `docs/LICENSE_AUDIT.md`; the licence test finds shipped packages by itself |
| Versioned release packages per browser | ✅ `pnpm release` or a `v*` tag: Chromium zip, Firefox zip (signed by AMO when keys are set), Chromium Full policy package, CLI, checksums. Reproducible |
| Changelog | ✅ `CHANGELOG.md` |

## 10. Later (after v1)

| Feature | Status |
|---|---|
| Local API (a helper app so scripts on your computer can control NoAd) | ⏳ |
| Signed Firefox build (permanent install on normal Firefox) | ⏳ The release workflow can sign through AMO (unlisted) once API keys are set; 1.0.0 is unsigned |
| Logger in a browser side panel | ⏳ |
| Store listings (Chrome Web Store, Firefox Add-ons, Edge Add-ons) | ⏳ |

## 11. Not included

| Feature | Reason |
|---|---|
| Changing your system or browser DNS | Out of scope by principle; NoAd explains your DNS options instead |
| Replacing DNS for the whole device | Browser extensions can't |
| Paywall / login bypass | Not allowed by design |
| Auto-accepting or auto-rejecting cookie consent | Hiding a banner is not consent; NoAd won't make legal choices for you |
| Complete fingerprinting protection | No extension can guarantee it |
| Telemetry, accounts, cloud sync | Against the product's principles |
| Safari | Not targeted |
| Manifest V2 builds | Removed from Chromium |
