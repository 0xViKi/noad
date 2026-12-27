# Troubleshooting

Start with Dashboard → **Diagnostics**: it shows NoAd's health, what your browser lets it do, the
rule limits, and a debug log of recent errors. **Copy report** gives a text you can attach to an
issue; it holds counts and codes, not your browsing.

## Installing

**"Could not load icon …" or "Could not load manifest"** (Chromium)
: Load the folder that holds `manifest.json` (the unzipped package, or `dist/chromium`), not its
  parent and not the zip file.

**Firefox: "This add-on could not be installed because it appears to be corrupt" or "not verified"**
: Release Firefox installs only signed add-ons. Use the `-signed.xpi` file if the release has one.
  Otherwise load the zip as a temporary add-on (`about:debugging`), or use Developer Edition,
  Nightly or ESR with `xpinstall.signatures.required` = `false`.

**Chromium Full does not install, or shows as "blocked by policy"**
: See [INSTALL_FULL.md](INSTALL_FULL.md). The policy must name the extension id from
  `extension-id.txt` and an update address the browser can reach. `chrome://policy` shows whether
  the browser read the policy.

## Ads still show

1. **Is NoAd on, and not paused here?** The popup shows both.
2. **Does NoAd have access to the site?** Hiding elements, scriptlets and (on Firefox) all
   blocking need site access. Popup: "Site access not granted" means grant it in **Setup &
   capabilities** (all sites) or the browser's extension menu (this site).
3. **Chromium: are user scripts allowed?** Without "Allow User Scripts", scriptlets run after
   the page's first scripts and some sites' ads get through. Turn it on in NoAd's details page
   (`chrome://extensions` → NoAd → Details).
4. **Is the rule enforceable in your build?** Chromium Standard cannot enforce every list rule.
   Dashboard → Rules → simulator (or `noad test-url <address>`) says what each build does with the
   request and why. Chromium Full or Firefox run every rule.
5. **Try a stronger mode** (Strong adds annoyance and cookie-notice lists).
6. **Use Banish** (popup) to hide what is left for good, and report the site to the list's maintainers.

An ad that shows for a moment before it disappears: hiding rules are applied as the page starts,
and a heavy page can paint first. This is a known limit.

## A site is broken

1. Popup → Simple → **Use Strong / Medium / Light**: one mode lower on this site only. Repeat until
   the site works. If Light does not help, use **Pause 1 h**: if the site works then, NoAd caused it.
2. Dashboard → **Logger**, reload the page, and look for blocked requests to the site's own
   domain. Make an allow rule from the entry, or try it **Until the browser closes** first.
3. Lower the mode for this site only: popup → Mode → **This site** (Aggressive blocks all
   third-party scripts and frames).
4. Site settings (Sites) may block scripts or images on that site: reset them.
5. The popup's **This site may be broken** hint is a guess from signs (an anti-adblock message,
   blocked first-party requests, quick reloads); it can be wrong both ways.

**A new tab that you wanted closes at once.** The pop-up guard cannot see what a button is for: a
button that opens a different site looks the same as an ad. Click **Open once** in the notice, or
**Allow on this site** if the site does it often. If you turned the notice off: Popup → Advanced →
Site → **Pop-ups** lists the closed tabs with the reason.

## Vivaldi and other Chromium browsers

- **"Scriptlets at document start: Needs version 120 or later"** (NoAd before this fix). Vivaldi
  and Opera have their own version numbers (Vivaldi 7.x). NoAd compared them with Chromium
  version numbers. It now uses the Chromium version the browser is built on; the setup page shows
  both, for example "Vivaldi 7 (Chromium 134)".
- **Capabilities marked Unsupported on Chromium Standard** (blocking webRequest, HTML filtering,
  TLS certificate details, DNS/CNAME uncloaking). Chromium gives extensions no API for these. This
  is a browser limit, not a fault: Standard blocks with declarativeNetRequest. Firefox has all
  four; blocking webRequest on Chromium needs the policy-installed Full build.
- **Request logger: Needs access.** The logger asks for its permission the first time you open
  Dashboard → Logger. Allow it there.
- **"Check again" still says user scripts are not allowed.** NoAd now checks by calling the
  browser's user-scripts API. If the switch is on and the page still says not allowed, the
  browser has not passed the change to NoAd: the onboarding page then shows **Reload NoAd**, which
  restarts the extension. In Vivaldi, Developer mode must be on at `vivaldi://extensions`.
- **Pages do not load in Aggressive mode.** Some browsers show tabs inside their own interface and
  report the page in a tab as a frame; Aggressive mode's third-party frame block then blocks
  navigation between sites. When NoAd sees this (a blocked "frame" that is the tab's page), it
  stops blocking third-party frames, loads the page again and writes an entry in Dashboard →
  Activity. Third-party scripts stay blocked. This was not reproduced in a test browser; if pages
  still do not load, set the site (or all sites) to Strong and report it.
- **Pages wait a few seconds after a pause, a mode change or a list change** (user scripts
  allowed). The browser re-registers NoAd's scriptlets and holds page loads until it is done.
  Fixed in part: about 1.2–1.7 s with the bundled lists (was about 5 s), once per change. Each
  list with many scriptlet sites adds to it.
- **Aggressive mode: no page loads and the browser is slow** (user scripts allowed). If the browser
  refused one of NoAd's scriptlet registrations, NoAd used to register the scriptlets again one at
  a time; each call holds page loads for 1–3 s, so this could last minutes. Fixed in 3.0.0: at most
  3 register calls per change, and only the registrations that changed. Pages still wait about
  1.5 s once after a mode change. Steady state is not slower: in a Chromium test page with 20
  third-party hosts, Aggressive loaded in about 300 ms and Medium in about 400 ms.
- **`cosmetic.page failed: Frame with ID … was removed`** in the background console: a frame went
  away before NoAd could style it. Fixed: NoAd now ignores frames that are gone.

## Filter lists

**An update failed or is "held"**
: Dashboard → Filter lists shows why. NoAd refuses a download that is too large, is not a filter
  list (an HTML error page, for example), or lost most of its rules; a held version waits for you to
  accept or discard it. The previous version stays in use. Dashboard → Activity lists failures.

**A list rule is ignored**
: Dashboard → Filter lists → analyse the list, or `noad validate <file>`. Unsupported rules are
  listed with their code; [FILTER_SYNTAX.md](FILTER_SYNTAX.md) explains each code.

**Chromium Standard: "not enough room" for a list update**
: The browser limits dynamic rules. NoAd reports what was dropped per list. Turn off lists you
  do not need, or use Chromium Full.

**A custom list on another host cannot be added**
: NoAd needs access to that host: grant it when asked (or grant all sites).

## Logger

**The logger is empty**
: It records only while the Logger view is open. Open it, then reload the page. On Chromium
  Standard it needs the optional `webRequest` permission (the section asks for it).

**Chromium Standard shows a rule "in words" instead of the list line**
: The browser reports the compiled DNR rule, not the list text. The simulator shows the list line.

## Reader view

**"This page does not look like an article"**
: NoAd found no main text. Search pages, home pages and apps are not articles. Pages that build the
  text after loading may need a moment: try again.

**The shortcut does nothing**
: Check the key in the browser's shortcuts page (`chrome://extensions/shortcuts`, or Firefox's
  add-on manager → gear → Manage Extension Shortcuts). Another extension may use the same key.

## Settings and backups

**"The file was made by a newer version of NoAd"**
: The backup comes from a later NoAd. Update NoAd first; NoAd never overwrites settings it cannot
  read.

**Undo an import or a profile change**
: Dashboard → Import/Export → restore points (the last 5).

**NoAd says its settings were damaged and repaired**
: NoAd keeps the damaged copy as a restore point and starts from safe values. Restore it from
  Import/Export if you need something from it, and report the problem.

**The dashboard has no animations (Appearance → Motion is Full)**
: The browser follows the system's reduce-motion option, and NoAd then acts as Motion Reduced.
  Turn animations on and restart the browser. Windows 11: Settings → Accessibility → Visual
  effects → Animation effects. Windows 10: Settings → Ease of Access → Display → Show animations in
  Windows. macOS: System Settings → Accessibility → Display → Reduce motion off. GNOME: Settings →
  Accessibility → Reduce animation off.

## Statistics look wrong

Statistics count what NoAd blocked, from the browser's reports. On Chromium Full, blocks made
while NoAd's background was asleep are counted up to 30 s late, without a domain. Statistics are
daily totals and keep 30 days by default (Settings). **Clear statistics** is in the Overview.

## Reporting a problem

Open an issue with the NoAd version, the browser and version, the build (Standard, Full, Firefox),
the mode, the site, and the Diagnostics report. Security problems: see
[SECURITY.md](../SECURITY.md); do not open a public issue.
