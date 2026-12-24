# User guide

This guide is for people who use NoAd. For building NoAd, see [DEVELOPMENT.md](DEVELOPMENT.md).
For problems, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## 1. Install

NoAd is not in any browser store (ADR-0004). Download the package for your browser from the
GitHub release, or build it yourself (`pnpm install && pnpm build`).

| Browser | Package | How to install |
|---|---|---|
| Chrome, Edge, Brave, Opera, Vivaldi (128+) | `noad-chromium-<version>.zip` (Chromium Standard) | Unzip it. Open the extensions page (`chrome://extensions`, `edge://extensions`, …), turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder. |
| The same browsers, full engine | Chromium Full (`noad-full.crx` and the install scripts) | Installed by browser policy, with blocking webRequest like uBlock Origin. Follow [INSTALL_FULL.md](INSTALL_FULL.md). |
| Firefox (128+) | `noad-firefox-<version>-signed.xpi` when the release has one; otherwise `noad-firefox-<version>.zip` (unsigned) | Signed: open the file in Firefox. Unsigned: `about:debugging` → **This Firefox** → **Load Temporary Add-on…** (until restart), or Firefox Developer Edition, Nightly or ESR with `xpinstall.signatures.required` set to `false`, then **Install Add-on From File**. |

Check a download with `sha256sum -c SHA256SUMS` (the file is in the release).

### Chromium Standard or Chromium Full?

- **Standard** uses the browser's declarativeNetRequest rules. It installs like any unpacked
  extension, but the browser limits the number and kind of rules, so some list rules cannot be
  enforced. The simulator (Rules section) and `noad test-url` show which.
- **Full** runs NoAd's own engine on every request, like uBlock Origin on Firefox. It needs a
  browser policy (administrator rights on the computer).

## 2. First start

NoAd opens its setup page after installation.

1. **Grant access to all sites.** Optional, but needed for hiding elements, scriptlets, the
   logger and site reports. Without it, Chromium Standard still blocks requests; Firefox blocks
   nothing until you allow it.
2. **Allow User Scripts** (Chromium: a switch on NoAd's details page; Firefox: a button). It
   lets scriptlets run before the page's own scripts. Without it they run a little later and can
   miss some sites' ad code.

You can come back to this page from the dashboard: **Setup & capabilities**. It shows what your
browser lets NoAd do.

## 3. The toolbar popup

- **NoAd on all sites** is in Dashboard → Overview → Power, not in the popup (pause a site
  instead). While NoAd is off everywhere, the popup shows a grey shield, "Off everywhere", a note
  with the time it turns on again, and a **Turn on** button in the header; the tabs are dimmed.
- **Toolbar badge**: the number blocked on the page, in your accent colour. On a paused site: a
  pause sign (II) in the opposite colour. While NoAd is off on all sites: a grey icon, no number.
- The popup opens on the tab chosen in Dashboard → Appearance → Popup (Site by default). There you
  also set its width (380 or 460 px) and text size.
- **Mode**: Light, Medium (default), Strong or Aggressive.
  - Light: ads, plus the fixes that keep sites working.
  - Medium: Light, plus trackers, analytics and badware (scam and malware) sites.
  - Strong: Medium, plus annoyances and cookie notices.
  - Aggressive: Strong, plus hosts lists and all third-party scripts and frames. Expect some sites
    to break.
  - The mode picker has six looks (Dashboard → Appearance, or the setup Look step):
    **Sliding chip** (default), **Level pips**, **Shield cards**, **Hex cells**, **Terminal** or
    **Threat ladder**. Arrow keys move between modes.
  - **All sites / This site** (a sliding chip): choose **This site** to give the site its own mode (it covers the
    site and its subdomains). **Use the mode for all sites** removes it. Dashboard → Sites lists
    sites with their own mode.
  - On Firefox and Chromium Full a site mode changes every list. On Chromium Standard it changes
    element hiding, scriptlets and the Aggressive third-party block; network filter lists follow
    the mode for all sites, because the browser cannot turn a list on for one site only.
- **Top band**: the number blocked on this page inside a hexagon shield. The shield's edge is
  split by kind (ads, trackers, threats, other) and its inside takes the status colour (green
  protected, amber paused or loading, grey off). Point at a part of the edge to see that kind's
  count and share. Beside it: the status, the site, the mode in use on the site, the site's pause
  switch and the counts by kind.
- **Site** tab:
  - **Mode** (above).
  - **Actions** (one row of four):
    - **Pause ▾**: 15 minutes, 1 hour, 24 hours or until you resume. Arrow keys move in the menu.
    - **Reader**: Reader view on this page.
    - **Clean link**: copies the page address without tracking parameters (`utm_*`, `fbclid` and
      others) and names the ones it removed.
    - **Forget**: deletes the site's cookies, storage and cache, after a confirmation. The first
      time, the browser asks for the "browsing data" permission.
  - **Stats strip** (Cards and Chips styles): today, 7 days, all time and the week's bars.
    Click it to open Dashboard → Statistics.
  - **Site settings** and **Site broken?** (use the next lower mode on this site, pause NoAd on it
    for 1 hour, or find the request in the Logger). How they show depends on the **popup style**
    (below):
    - **Cards** (default): each card opens a panel from the bottom; Esc or Close closes it. The
      Site settings card sums up the settings that are on and the site profile.
    - **Tiles**: every setting as a tile (press to change), and the fixes as numbered steps.
    - **Chips**: one row of setting chips, and the fixes as buttons.
  - Block scripts is in Site settings; to hide an element, use the **Hide** tab.
  - **Pop-ups on this site**: **Filters** (default), **Block all** or **Allow**, and the site's
    last blocked pop-ups with **Why?** and **Open** (see "Stop ad pop-ups" below).
- **Popup style** (Dashboard → Appearance, or the setup Look step): one style for all four tabs.
  It changes only how the popup looks.
  - **Cards** (default): one card per topic.
  - **Tiles**: everything visible at a glance. On the Hide tab the **Hiding** tile is the on/off
    switch for the site, and the annoyance kinds are tiles;
    Security shows each check as a tile (point at it for the detail).
  - **Chips**: the most compact. Annoyance kinds and security checks are chips.
- **Popup size**: the width stays 380 px (or 460 px); the height follows the open tab, up to
  520 px (478 px with small text, 572 px with large text; the browsers' limit is 600 px). A taller
  tab scrolls between the tabs and the footer. The change is animated (200 ms), or instant if your system
  asks for reduced motion. The popup opens at its size without an animation.
- **Hide** tab:
  - **Zapper**: click things on the page to hide them until the tab closes (they stay hidden after
    reloads). ↑/↓ choose a larger or smaller element, Enter zaps. **Hide** or **Remove** sets how
    it goes. **Unlock page** gives scrolling back and removes blur and empty backdrops. `Ctrl+Z`
    undoes, Esc stops. Scrolling is unlocked after each zap.
  - **Picker**: the element picker, as a bar and a sheet on the page; the filter it saves stays.
  - **Unlock page**: gives scrolling back and removes a page-covering backdrop and blur.
  - **Hide elements on this site**: turn element hiding off where it breaks a site.
  - **Annoyances on this site** (in Cards, open it to see the switches): sticky headers and footers, floating
    video players, newsletter pop-ups, chat widgets. Reload the page to apply.
  - **Zapped in this tab**: **Keep** saves one to My filters (choose this site, the whole domain or
    all sites); **Show** brings it back; **Undo last**, **Show all**.
  - **Saved for this site**: hiding filters in My filters that name the site, with **Delete**.
- **Page** tab (until 3.1.1 "Stats"; the page's count shows on the tab):
  - **Blocked here** and **Other sites on this page**: how many of the other sites the page loaded
    from NoAd blocked.
  - **Blocked** domains on this page, most blocked first. **Allow** lets a domain load on this site
    (an exception in Dashboard → My filters); **Undo** removes it. Reload the page to apply.
  - **Loaded from others**: the other sites this page loaded from. **Block** blocks one on this
    site only (a rule in My filters); **Undo** removes it. Reload the page to apply.
  - **Live**: the latest 5 blocks, newest first, with the list that blocked each and its age. Kept
    in memory only. Chromium reports the blocked address only to an extension loaded unpacked;
    a packed install shows the kind (Ads, Trackers…) in place of the domain.
  - **All statistics in the dashboard** opens Dashboard → Statistics (today, 7 days, all time, the
    top domains and lists).
- **Security** tab (its grade shows on the tab): a card with the site's letter grade, its score
  and up to three items that took points off; **Why** lists every score item (✓ or !) and what was
  not measured; then any warnings.
- **Undo bar** (above the footer): after you pause the site or turn NoAd off, **Undo** for 5
  seconds (the line under the bar shows the time left; pointing at the bar stops it), and
  **Reload** while the page needs a reload to apply a change.
- **Footer**: **Dashboard**, and icons for **Logger** (filtered to this tab), **Settings** and
  **Setup & capabilities** (their names show on hover and keyboard focus).
- **This site may be broken**: shown when NoAd sees signs (an anti-adblock message, many blocked
  first-party requests, quick reloads). Its button pauses NoAd on the site.

## 4. The dashboard

Open it from the popup or with `Alt+Shift+D`. Simple view shows the main sections; turn on
**Advanced** (bottom of the menu) for all 18. The menu puts the most-used sections first, then
groups them under **Protection**, **Customize**, **Tools** and **Help**. Press `Ctrl+K` (`⌘K`) to search lists, rules,
sites and activity, or to run an action such as "Set protection mode: Strong".

| Section | What you do there |
|---|---|
| Overview | **Power**: NoAd on all sites, how long it stays off, the shortcut. Status and mode; today's blocks as a shield split by category and the last 7 days; totals, capability status, recent activity; **Clear statistics** |
| Statistics | Blocks by day and category, top domains and trackers, each list's share; the opt-in tracker graph (drag to move, wheel or + / − to zoom, double-click a node, Fit, Reset, mini-map) |
| Privacy | Page guards (notification prompts, fingerprinting), URL cleaning, the browser's own privacy settings |
| Logger | Every request and what NoAd did, with the rule and list; make a rule from an entry |
| Filter lists | Turn lists on and off, update, roll back, add a list by address or file, import a uBlock Origin or AdGuard backup |
| Blocked domains | Block a domain (and its subdomains) as Ads, Privacy or Malware; change the type, unblock, import and export |
| Hiding | Saved hiding filters by site, zapped filters in open tabs, annoyance kinds by site, sites with hiding off |
| Rules | My filters editor, version history, and the simulator |
| Sites | Per-site settings and pauses |
| Profiles | Protection profiles and site profiles; Allowlist-only |
| Security | Site security report, address check, download checks |
| DNS | Domain check, CNAME uncloaking (Firefox) |
| Reader view | Default look and per-site settings |
| Performance | Engine, page and start-up timings, measured on your device |
| Activity | List updates, threats, risky downloads, setting changes |
| Import/Export | NoAd backups, restore points, export of single parts |
| Appearance | Theme, accent colour, fonts, panel shape, popup and dashboard choices, motion; a live popup preview and Reset to defaults |
| Settings | Dashboard view, statistics retention, notifications, list recommendations |
| Diagnostics | Health, capabilities, rule limits, debug report, the debug log and a settings inspector |

### Turn NoAd off for a while

Dashboard → Overview → **Power**. Under "When turned off, stay off", choose **15 min**, **1 hour**,
**Until restart** or **Until I turn it on**, then press the power button. Every dashboard section
then shows a banner with the time NoAd turns on again and a **Turn on** button. When the time ends,
NoAd turns on again and writes "NoAd is on again" to Activity. If you allowed notifications
(Settings → Notifications), you also get one.

A keyboard shortcut for the power switch has no default key (browsers allow default keys for four
commands, and NoAd uses them for the shortcuts below). Set one on the browser's extension shortcuts
page: `chrome://extensions/shortcuts` in Chromium browsers, or Add-ons Manager → gear menu → Manage
Extension Shortcuts in Firefox. The Power panel shows the key you set.

### Change how NoAd looks

Dashboard → **Appearance** has five groups that fold. A closed group shows its current values on
one line (for example "Dark · Lime · toolbar icon in Lime"). NoAd remembers which groups are open
in this browser; Colour is open the first time.

- **Colour**: theme (System, Light, Dark, High contrast), accent colour (volt, cyan, magenta,
  lime, amber, violet) and the toolbar icon: what the badge shows, in your colours.
- **Style**: heading font (Space Grotesk, Orbitron, Chakra Petch, Oxanium, Audiowide; body text
  stays Inter), panel shape (Rectangle, Chamfer, Double chamfer, HUD brackets, Neon glow,
  Circuit), background grid, number style (1,284 or 1.3K) and density.
- **Popup**: style (Cards, Tiles, Chips), mode picker, width, text size and the tab it opens on.
- **Dashboard**: the section it opens on and the power button (Hex ring, Reactor core, Keycap,
  Slide bolt, Rotary dial).
- **Motion**: the level (Full, Reduced, Off) and one choice for each of twelve animations, in four
  small groups: Page, Data, Pointer and Big changes. If your system asks for reduced motion, Full
  acts as Reduced. The theme change animation needs a Chromium browser; Firefox changes the theme
  at once.
  - **Turning on or off** plays over the whole dashboard, from the power button: Fade, CRT,
    Surge (a ring of light), Glitch, Reactor (the button spins up), Scan (a line runs down) and
    Blackout, or Instant. While NoAd is off on all sites, the dashboard's panels stay dimmed;
    the Power panel does not.
  - **No animations?** The browser follows the system's reduce-motion option. Turn animations on:
    - Windows 11: Settings → Accessibility → Visual effects → **Animation effects** on.
    - Windows 10: Settings → Ease of Access → Display → **Show animations in Windows** on.
    - macOS: System Settings → Accessibility → Display → **Reduce motion** off.
    - Linux (GNOME): Settings → Accessibility → **Reduce animation** off.
    Then restart the browser.

On wide windows a preview is on the right: the popup while the Popup group is open, else a
dashboard panel. **Reset to defaults** sets every display setting back (Lime, Neon glow, Dark);
**Undo** brings your settings back.

## 5. Common tasks

### Use a different mode on one site

Popup → Mode → **This site**, then choose the mode. Use a lower mode on a site that breaks, or
Aggressive on a site that shows too much. Dashboard → Sites → **Edit** shows and changes it.

### Stop NoAd on one site

Popup → **Pause NoAd on this site** (or the **Pause 1 h** chip). `Alt+Shift+O` does the same. Paused
sites are listed in Sites.

### Hide something NoAd missed

Popup → **Hide an element**, or `Alt+Shift+E`. A bar opens at the top of the page.

1. Move the pointer over the element (↑/↓ choose a larger or smaller element) and click it, or
   press Enter.
2. In the sheet: move the slider from exact to broad and read the match count. **Preview** shows
   the page without the matches. **Edit** changes the filter by hand.
3. Choose **Hide** or **Remove**, and **This site**, **Domain** or **All sites**. For an image or
   frame, **Block its request** blocks its address instead.
4. **Save** (or Enter). The filter goes to My filters and works at once. **Undo** takes it back.

Esc quits. The picker and the zapper sit above everything on the page, so they also pick full-page
covers such as age-verification overlays.

For a quick clean-up that ends with the tab, use Popup → Hide → **Zapper** and click each thing to
hide. A page that will not scroll or stays blurred: Popup → Hide → **Unlock page**.

### Stop ad pop-ups

NoAd closes a new tab when:

- a filter list has a `$popup` rule for its address (all modes), or
- the **pop-up guard** finds it (Medium, Strong, Aggressive): you clicked a part of the page that
  is not a link (for example a video player), or a link to a different site, and the page opened
  a tab on another site. A link to the site that opens is let through, and so are sign-in and
  payment sites (Google, Microsoft, Apple, GitHub, PayPal, Stripe and others).

A notice at the bottom right of the page tells you what was closed and why:

- **Open it once** opens the address in a new tab.
- **Allow on this site** lets every pop-up from this site through.
- **Don't show again** turns the notice off (turn it on again in Dashboard → Settings →
  Notifications → **Blocked pop-ups**).

In Popup → Site → **Pop-ups on this site** choose **Filters** (default), **Block all** (every new
tab from this site, links too) or **Allow**. The list below shows the last 20 blocked pop-ups;
**Why?** shows the reason, **Open** opens one.

### Find out why something was blocked

Dashboard → **Logger**. Each entry names the rule and its list. From an entry you can:

- save an allow or block rule to My filters, or
- add it **Until the browser closes** (a temporary rule), to try a change without keeping it.

The **Rules** section's simulator answers the same question for any address, also for rules you
have not saved yet, and per browser build.

### Skip tracking redirects

Many sites send a click through a tracker first (for example `google.com/url?q=…`,
`l.facebook.com/l.php?u=…`, Outlook Safe Links). NoAd opens the real address directly, so the
tracker never sees the click. On Chromium Standard this needs all-sites access; you see NoAd's
skip page for a moment. If NoAd cannot find the real address, it opens the link as is (once).
The Logger shows each skip as "Tracking redirect skipped". To keep one wrapper, add an exception
in My rules, for example `@@||l.facebook.com^$urlskip`.

### Protect yourself from scam pages and fake sites

These are on by default (Dashboard → Privacy):

- **Scam-page guard.** Pages cannot trap the Back button, loop dialogs, force full screen again
  right after you leave it, lock the keyboard or open a flood of pop-ups.
- **Clipboard guard.** Pages may copy to your clipboard only right after you click or press a key.
  If a page swaps a crypto-wallet address you copied, NoAd puts yours back.
- **Password warning.** When you click into a password field, a banner warns if the site looks
  like a well-known one or like a site where you used a password, or if the page is not
  encrypted. Read the address before you type.

From Medium mode, NoAd also blocks known scam and fake-shop sites (HaGeZi's Fake, DurableNapkin's
Scam Blocklist). From Strong mode, it removes more tracking parameters from addresses (AdGuard URL
Tracking) and stops public websites from reaching your router and other devices on your local
network (uBO's LAN list). If the web page of a device in your home network stops working in Strong
mode, turn off "uBlock filters – Block outsider intrusion into LAN" in Dashboard → Filter lists.

**HaGeZi's Multi PRO** is optional and off by default. Turn it on in Dashboard → Filter lists to
block about 240,000 more ad, tracker and telemetry domains in every mode. It adds about 1 second to
each filter rebuild and 16 MB of filter data; blocking stays as fast.

### Forget a site

Dashboard → Privacy → Forget sites. Click **Allow** once, then type a site and click **Forget now**
to delete its cookies and stored data. Turn on **Forget when the last tab closes** to do this by
itself; sites on the keep-list (for example your bank) are never forgotten by themselves.

### Load pages over https

Dashboard → Privacy → HTTPS upgrade. With it on, http pages load over https. If a site has no
working https, NoAd loads it over http and remembers that; **Try https again on these sites**
clears the list.

### Check your other extensions

Dashboard → Security → Your extensions. Click **Allow and check my extensions**. NoAd lists what
each extension may do and where it came from, riskiest first, with **Turn off** and **Remove**.

### Session recorders

Some sites record your mouse, clicks and typing (Hotjar, FullStory, Clarity…). The popup tells you
when a page does. Click **Block session recorders**, or choose Ignore / Warn / Block in
Dashboard → Privacy.

### Block one domain

1. Dashboard → **Blocked domains**.
2. Type the domain or paste an address (`ads.example.com` or `https://ads.example.com/x.js`).
   Its subdomains are blocked too.
3. Choose the type:
   - **Ads** or **Privacy**: every request to it, from every site, and pop-ups to it. You can
     still open it yourself. Blocks count as ads or trackers.
   - **Malware**: the same, and opening it shows NoAd's blocked page (with **Proceed once**).
     Blocks count as threats.
4. Select **Block**.

To change the type, use the list's **Type** menu; **Unblock** removes the domain. **Import**
takes one domain per line, hosts-file lines (`0.0.0.0 ads.example`) and `||ads.example^` rules;
**Export** saves the list as a text file. From the Logger, **Block this host** makes a rule in My
filters instead.

### Write your own rules

Dashboard → **Rules**. The editor highlights syntax, completes options, marks problems as you type
and explains the rule under the cursor. Lines starting with `!## ` make groups you can fold. Each
save keeps a version (the last 20); **Open in editor** brings an old one back. The syntax NoAd reads
is in [FILTER_SYNTAX.md](FILTER_SYNTAX.md).

### Add a filter list

Dashboard → **Filter lists** → add by address (https) or from a file. NoAd checks each download and
keeps earlier versions; **Roll back** returns to the previous one. A list on a host NoAd has no
access to asks for that access first.

### NoAd lists (domains the big lists miss)

Dashboard → **Filter lists** starts with the **NoAd lists** group: NoAd – ad domains, trackers,
malware and scams, and crypto miners. NoAd keeps them on GitHub (`filters/` in its repository),
checks them every 24 hours, and ships a copy, so they work at once. They are on in every mode; you
can turn each one off. Open a list's line ("1 domain · blocks …") to see each domain, why it is
listed and when it was seen. **Update NoAd lists** checks them now; **Source on GitHub** opens the
files.

An ad that NoAd does not block on your own computer: add its domain in Dashboard → **Blocked
domains** (this browser only). To add it for every NoAd user, add it to the NoAd lists on GitHub
(`filters/README.md` says how; the CLI has `noad extras add`).

### Move from uBlock Origin or AdGuard

Dashboard → **Filter lists** → import the other extension's backup file. You see what carries over
before anything changes, and you can undo the import.

### Back up and restore

Dashboard → **Import/Export**. Export everything or one part (settings, My filters, lists, profiles)
as JSON or text. Importing a NoAd backup first shows what would change (changes, additions,
removals, conflicts). NoAd keeps restore points before imports and profile changes (the last 5).

### Read an article without clutter

Popup → **Reader view**, or `Alt+Shift+M`. In the view:

- **Aa Text and theme** (top bar, or press **S**): theme (Light, Paper, Sepia, Dark, OLED black, High contrast, Cyberpunk, or
  follow the system), text size, font, line spacing, width, images and **Focus** (dim everything but
  the paragraph you are reading, optionally with a reading ruler). Changes are kept for all sites,
  or for this site with "Save these settings for … only".
- **Contents** (on articles with 2 or more headings, or press **T**): the headings on a line that
  fills as you read, with the minutes for each section and a bar under the one you are reading.
  Click a heading to go to it. In a wide window (1100 px or more) it stays beside the text and is
  see-through until you point at it; in a narrow window it opens over the text.
- **Focus** (target button, or press **F**): off, dim others, dim + ruler.
- **Read aloud** (speaker button): reads the article from the first paragraph on screen. Pause,
  stop, speed and voice are in the bar below the toolbar. It uses only the speech voices installed
  on your computer; if there are none, the button is off (on Linux, install a voice for
  speech-dispatcher, for example espeak-ng).
- The toolbar shows the minutes left as you scroll.

In Dashboard → **Reader view** you set the same defaults and can make a site open articles in
Reader view by itself.

## 6. Keyboard shortcuts

| Keys | Action |
|---|---|
| `Alt+Shift+M` | Reader view |
| `Alt+Shift+D` | Open the dashboard |
| `Alt+Shift+O` | Pause or resume NoAd on this site |
| `Alt+Shift+E` | Hide an element |
| (none) | Open the logger; turn NoAd on or off on all sites: set keys in the browser's shortcuts page (Overview → Power shows the key) |
| `Ctrl+K` / `⌘K` | Command palette (in the dashboard) |

## 7. Privacy

NoAd sends nothing about you anywhere. It downloads filter lists, and that is all. Details:
[PRIVACY.md](../PRIVACY.md).

## 8. Command-line tool

`noad` checks and compiles lists and tests addresses with the same engine. See [API.md](API.md).
