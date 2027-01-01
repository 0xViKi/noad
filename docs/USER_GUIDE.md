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

NoAd opens its setup after installation. It has five steps. Every choice is saved at once, and you
can click a step's name to go to it. **Skip: use recommended** sets the recommended protection and
goes to the last step; you must still allow the browser permissions.

1. **Protection.** **Recommended** (Medium, the page guards and a warning about session recorders),
   **Maximum** (Strong, HaGeZi Multi PRO, session recorders blocked, all guards, HTTPS upgrade and no
   notification prompts), or **My choice**: change any line.
2. **Permissions.** Each one says what it is for:
   - **Access to all sites** (needed): hiding, the pop-up guard, the page guards, statistics. Without
     it, Chromium Standard still blocks requests; Firefox blocks nothing.
   - **Allow User Scripts** (needed): scriptlets run before the page's own scripts. In Chromium it is a
     switch on NoAd's details page: turn it on, then come back. Some browsers then ask you to press
     **Reload NoAd**.
   - **Browser privacy settings**: sets WebRTC addresses, link-click pings and, in Chrome, ad topics and
     ad measurement to private. Third-party cookies are not changed.
   - **Download checks** and the **Request logger**.
3. **Appearance.** Theme, accent, font, shape and the other display settings, with a live preview.
4. **Popup.** What the popup opens on, its text size, and the pop-up notice (Card or Slim).
5. **Ready.** What is on (✓) and what still needs your permission (!). **Browser capability report**
   shows what your browser lets NoAd do.

**Finish** opens the dashboard with a short tour. The popup has its own tour the first time you open
it. **Skip** or Esc ends a tour. To see them again: Dashboard → Settings → **Show the tour again**.

To open the setup again: Dashboard → **Setup & capabilities**.

## 3. The toolbar popup

The popup has one size: **460 × 480 px** at medium text (Dashboard → Appearance → Popup → Text
size zooms it: about 423 × 442 px small, 506 × 528 px large). A long view scrolls inside.

- **Switches**: every ON | OFF switch shows ON in lime and OFF in magenta, with every accent
  colour. Annoyance chips that are on are lime too. Links, hover and focus use your accent.

- **Side rail** (left, 48 px):
  - Top: the NoAd logo in your accent colour (grey while NoAd is off on all sites), then the
    **Simple / Advanced** switch (a slider: **S** is Simple, **A** is Advanced).
  - In Simple: a bell, **Msg.**, under the switch. It opens **Messages** (below).
  - In Advanced only: the views **Site**, **Hide**, **Page**, **Sec.** (Security; the rail shows
    the site's grade letter on it) and **Msg.** (Messages). ↑/↓ move along the rail.
  - Bottom: **Log** (the Logger, filtered to this tab), **Set** (Settings) and **Dash** (the
    dashboard).
- **Where it opens** (Dashboard → Appearance → Popup): **Opens in** Last view used (default),
  Always Simple or Always Advanced; **Advanced opens on** Last used (default), Site, Hide, Page or
  Security. New installs open in Simple; after an update from 3.4 or earlier the popup opens in
  Advanced on your old start tab, with a one-time tip about the rail.
- **State line**: the 2 px line at the top is your accent colour while NoAd protects the site,
  amber while a timed pause runs, and grey when NoAd is off on the site or everywhere.
- **NoAd on all sites** is in Dashboard → Overview → Power, not in the popup (pause a site
  instead). While NoAd is off everywhere, the popup shows "Off everywhere", a note with the time it
  turns on again and a **Turn on** button; the view under it is dimmed.
- **Toolbar icon**: the number blocked on the page, in your accent colour. On a paused site: the
  same NoAd logo with a pause dot (two bars in a circle) in the opposite colour at the bottom
  right, and no number. While NoAd is off on all sites: a grey icon, no number. A red **!**: a private
  tab shows a blocked page; click the icon to see why. In NoAd's light theme
  the icon is white with a black ring. With the theme System it changes when you open the popup or
  the dashboard.

### Simple

- **Top** (the same header in Advanced): the number blocked on this page inside a hexagon shield
  with "Blocked" under it (its edge is split by kind, with small gaps; point at a part to see that
  kind; a comet in your accent runs around it for 6 seconds, then rests until a new block or the pointer, and the centre glows once for each new block; with
  Motion "Reduced" or "Off", or your system's reduced-motion setting, the comet is hidden), the site, the status and mode, a bar by kind and one line
  with the counts (for example "Ads 31 · Trackers 14 · Threats 2").
- **Use Strong / Use Medium / Use Light** (on the status line): for a site that does not work.
  Each click lowers the mode one step, on this site only. **↩** goes back to your mode for all
  sites. In Light there is no lower step and no pop-up guard.
- **Protect this site**: off pauses NoAd on the site until you turn it on again (Undo for 5 s).
  **Pause 1 h** pauses it for an hour, then NoAd starts again by itself; **Resume** ends the
  pause sooner.
- **Hide page clutter**: element hiding on the site (cookie notices, chat boxes, sticky bars).
- **Block pop-ups**: on uses the filter lists and the pop-up guard; off allows pop-ups on the site.
  **Block all** is in Advanced → Site → Pop-ups.
- Six tools in two rows: **Snooze** (hide until the page reloads), **Reader**, **Banish** (hide an ad that is still there, for good); **Unlock
  page** (gives scrolling back and removes blur and empty backdrops), **Clean link** (copies the
  page address without tracking parameters and says "Copied") and **Broken?** (the fixes, below).
  The tools have the lit edge of your panel shape; the boxes have a quiet edge that lights up
  under the pointer.
- **All sites today**: today's count, the last 7 days and their bars. Click it to open Dashboard →
  Statistics.

### Advanced

- **Top** (every view): the same header as Simple, with the site's **ON | OFF** switch (pause or
  resume) to the right of the site name.
- **Site** view:
  - **Mode**: Light, Medium (default), Strong or Aggressive, with a line on what it adds.
    - Light: ads, plus the fixes that keep sites working.
    - Medium: Light, plus trackers, analytics and badware (scam and malware) sites.
    - Strong: Medium, plus annoyances and cookie notices.
    - Aggressive: Strong, plus hosts lists and all third-party scripts and frames. Expect some
      sites to break.
    - The mode picker has four looks (Dashboard → Appearance, or setup step 4):
      **Sliding chip** (default), **Level pips**, **Shield cards** or **Hex chain** (numbered
      hexes on a line; the line fills up to your mode). Arrow keys move between modes.
    - **All sites / This site**: choose **This site** to give the site its own mode (it covers
      the site and its subdomains). **Use the mode for all sites** removes it. Dashboard → Sites
      lists sites with their own mode.
    - On Firefox and Chromium Full a site mode changes every list. On Chromium Standard it
      changes element hiding, scriptlets and the Aggressive third-party block; network filter
      lists follow the mode for all sites, because the browser cannot turn a list on for one site
      only.
  - **Actions**: **Pause 1 h** with **▾** for 15 minutes, 1 hour, 24 hours or until you resume
    (arrow keys move in the menu); while the site is paused the button shows **Resume** in the
    paused colour; **Reader**; **Clean link** (copies the page address without
    tracking parameters such as `utm_*` and `fbclid`, and names the ones it removed); **Forget**
    (deletes the site's cookies, storage and cache after a confirmation; the first time, the
    browser asks for the "browsing data" permission). While a timed pause runs: the time left and
    **Resume now**.
  - Three tiles, each opens a panel from the bottom (Esc or Close closes it):
    - **Site settings**: block scripts, images, frames and third-party requests, element hiding,
      the site profile and Reset. The tile sums up what is on.
    - **Pop-ups**: **Filters** (default), **Block all** or **Allow**, and the site's last blocked
      pop-ups with **Why?** and **Open** (see "Stop ad pop-ups" below).
    - **Site broken?**: use the next lower mode on this site, pause NoAd on it for 1 hour, or find
      the request in the Logger.
  - **All sites**: today, 7 days, all time and the week's bars. Click it to open Dashboard →
    Statistics.
  - **Off on this site** (paused until you resume): **Turn on for this site**, **Reader** and
    **Clean link** only.
- **Hide** view:
  - **Snooze**: click things on the page to hide them until the page loads again (a reload or a
    link). ↑/↓ choose a larger or smaller element, Enter hides it. **Hide** or **Remove** sets how
    it goes. **Unlock page** gives scrolling back and removes blur and empty backdrops. `Ctrl+Z`
    undoes. **Right-click** anywhere to close it. Scrolling is unlocked after each click.
  - **Banish**: hides an element for good, with a bar and a sheet on the page; the filter it saves
    stays.
  - **Unlock page**: gives scrolling back and removes a page-covering backdrop and blur. The page stays
    open until it loads again, also when a script tries to lock it. A cover with text or buttons
    stays: use **Snooze** on it. While the page is held open, a part of it that uses the mouse wheel
    itself can scroll the page instead.
  - **Hide elements on this site**: turn element hiding off where it breaks a site.
  - **Snoozed** and **Saved for site**, side by side. Snoozed: **Keep** saves one to My
    filters (this site, the whole domain or all sites); **Show** brings it back; **Undo last**,
    **Show all**. Saved: hiding filters in My filters that name the site, with **Delete**.
  - **Annoyances on this site**: chips for sticky headers and footers, floating video players,
    newsletter pop-ups and chat widgets (press to change). Reload the page to apply.
- **Page** view (the only place with the counts by kind):
  - Counts by kind and how many of the other sites the page loaded from NoAd blocked.
  - **Blocked** domains on this page, most blocked first. **Allow** lets a domain load on this
    site (an exception in Dashboard → My filters); **Undo** removes it. Reload the page to apply.
  - **Loaded from others**: the other sites this page loaded from. **Block** blocks one on this
    site only (a rule in My filters); **Undo** removes it.
  - **Live**: the latest 5 blocks, newest first, with the list that blocked each and its age. Kept
    in memory only. Chromium reports the blocked address only to an extension loaded unpacked;
    a packed install shows the kind (Ads, Trackers…) in place of the domain.
- **Security** view: the letter grade with "Looks good" (or another word) and the privacy score;
  **Connection** (HTTPS or HTTP; on Firefox also the TLS version); **Warnings** (medium and high,
  one line each); **Why this grade** (every score item: ✓ or the points taken off, and what was not
  measured; **Details** opens Dashboard → Security); **Guards here** (Scam page, Clipboard,
  Fingerprint, HTTPS upgrade: on or off, from Dashboard → Privacy).

### In both views

- **Undo bar** (at the bottom): after you pause the site, **Undo** for 5 seconds (the line under
  the bar shows the time left; pointing at the bar stops it), and **Reload** while the page needs
  a reload to apply a change.
- **This site may be broken** (Advanced → Site): shown when NoAd sees signs (an anti-adblock
  message, many blocked first-party requests, quick reloads). Its button pauses NoAd on the site.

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
| Hiding | Saved hiding filters by site, snoozed elements in open tabs, annoyance kinds by site, sites with hiding off |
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

The version and its codename are under the logo. A click opens About.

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

Dashboard → **Appearance** has six groups that fold. A closed group shows its current values on
one line (for example "Dark · Lime · toolbar icon in Lime"). NoAd remembers which groups are open
in this browser; Colour is open the first time. Most choices have a small picture of what they change.

- **Colour**: theme (System, Light, Dark), accent colour (lime, cyan, magenta,
  violet, solar, plasma, ember) and the toolbar icon: what it shows, in your colours. The paused
  colour is the accent's opposite: lime and magenta, cyan and ember, violet and solar; plasma
  pauses in lime.
- **Style**: heading font (Space Grotesk, Rajdhani, Exo 2; body text stays Inter), panel shape
  for the dashboard, the popup, Snooze, Banish and the pop-up notice (**Neon**: a glowing outline;
  **Notch**: two cut corners, the edge fades from the accent; **Frame**: glowing corner brackets;
  **Rail**: an accent bar on the left; a panel, tool or box under the pointer lights up in the way of
  its shape: Notch cuts its corners deeper, Frame closes its brackets), switch style for every on/off switch (**Segmented**,
  **Glow pill**, **Rocker I/O**; on is always lime and off magenta), background grid, number
  style (1,284 or 1.3K) and density.
- **Popup**: opens in (Last view used, Always Simple, Always Advanced), the view Advanced opens
  on, mode picker, text size and the pop-up notice (**Card** or **Slim**; **Show it** plays it).
- **Reader view**: the Reader theme (Follow system, Light, Paper, Sepia, Dark, OLED black, High
  contrast, Cyberpunk). It is the same setting as in Dashboard → Reader view.
- **Dashboard**: the section it opens on and the power button (Hex ring, Reactor core, Hex swarm,
  Shield lock, Stargate, Sunrise). Point at a card to see it move. Each one has its own start and
  power-down. The dots that hit the Shield lock are decoration; they do not show real trackers. The
  movement stops while the button is not on the screen, and with Motion Reduced or Off.
- **Motion**: one choice, **Full**, **Reduced** or **Off**. Full plays six effects: the sidebar
  marker trail, the background sweep (a beam crosses the dashboard once when you open a section and
  lights the grid lines), charts that grow, counting numbers, the panel hover
  glow and, in the popup, the surge (a ring of light from the switch) when NoAd turns on or off. The
  comet around the hex and the power button play for 6 seconds and then rest, to save the
  processor; they wake when the pointer is on them, a count goes up or you open a section. Reduced
  and Off play none: things change at once. If your system asks for reduced motion, Full acts as
  Reduced. While NoAd is off on all sites, the dashboard's panels stay dimmed; the Power panel
  does not.
  - **No animations?** The browser follows the system's reduce-motion option. Turn animations on:
    - Windows 11: Settings → Accessibility → Visual effects → **Animation effects** on.
    - Windows 10: Settings → Ease of Access → Display → **Show animations in Windows** on.
    - macOS: System Settings → Accessibility → Display → **Reduce motion** off.
    - Linux (GNOME): Settings → Accessibility → **Reduce animation** off.
    Then restart the browser.

On wide windows live previews of the popup, the dashboard and Reader view are on the right. The
setup shows the same choices and previews. **Reset to defaults** sets every display setting and the
Reader theme back (Lime, Neon glow, Dark, Follow system);
**Undo** brings your settings back.

## 5. Common tasks

### Use a different mode on one site

Popup → Mode → **This site**, then choose the mode. Use a lower mode on a site that breaks, or
Aggressive on a site that shows too much. Dashboard → Sites → **Edit** shows and changes it.

### Stop NoAd on one site

Popup → Simple → **Protect this site** off, or Advanced → Site → **Pause 1 h** (key `P`). `Alt+Shift+O` does the same. Paused
sites are listed in Sites.

### Hide something NoAd missed

Popup → **Banish** (in Advanced: the Hide view), or `Alt+Shift+E`. A bar opens at the top of the page.

1. Move the pointer over the element (↑/↓ choose a larger or smaller element) and click it, or
   press Enter.
2. In the sheet: **Exact** is only the element you clicked. Move the slider to broad for more, and read
   the match count. **Preview** shows
   the page without the matches. **Edit** changes the filter by hand.
3. Choose **Hide** or **Remove**, and **This site**, **Domain** or **All sites**. For an image or
   frame, **Block its request** blocks its address instead. **Remove** is off for an element that NoAd
   can find only by its place in the page.
4. **Save** (or Enter). The filter goes to My filters and works at once. **Undo** takes it back.

**Right-click** anywhere on the page to close Banish or Snooze; nothing is hidden. Esc closes them too, when
the page has the keyboard (the bar then shows **Esc**). After a start from the popup, some browsers
(Vivaldi) give the page the keyboard only when you click it. They follow your theme, accent and panel shape, and they sit above
everything on the page, so they also pick full-page covers such as age-verification overlays.

For a quick clean-up that ends when the page loads again, use Popup → **Snooze** and click each
thing to hide. **Keep** (Popup → Hide) makes one permanent. A page that will not scroll or stays blurred: Popup → Hide → **Unlock page**.

### Stop ad pop-ups

NoAd closes a new tab when:

- a filter list has a `$popup` rule for its address (all modes), or
- the **pop-up guard** finds it (Medium, Strong, Aggressive): you clicked a part of the page that
  is not a link (for example a video player), or a link to a different site, and the page opened
  a tab on another site. A link to the site that opens is let through, and so are sign-in and
  payment sites (Google, Microsoft, Apple, GitHub, PayPal, Stripe and others). A button that opens
  the site's own tracking link (for example Instagram's `l.instagram.com/?u=…`) is let through too:
  the new tab goes directly to the real page. Filter lists still check that page.

The guard also stops two tricks. A new tab that starts on the same site and goes to another site
within 5 seconds is closed, unless you opened it with a link or clicked in it. A page that opens a
new tab and sends its own tab to an ad is kept where it was.

A notice at the bottom right of the page, in your theme, accent colour and panel shape, tells you
what was closed and why. It closes after 5 seconds; the countdown waits while the pointer is on it.
Choose **Card** or **Slim** in Dashboard → Appearance → Popup.

- **Open once** opens the address in a new tab.
- **Allow on this site** lets every pop-up from this site through.
- **Don't show again** turns the notice off (turn it on again in Dashboard → Settings →
  Messages → **Notice for a blocked pop-up**).

In Popup → Advanced → Site → **Pop-ups** choose **Filters** (default), **Block all** (every new
tab from this site, links too) or **Allow**. The list below shows the last 20 blocked pop-ups;
**Why?** shows the reason, **Open** opens one.

### See what NoAd told you (Messages)

Popup → the bell (Simple) or **Msg.** (Advanced). It lists the blocked pop-ups, blocked pages and
password warnings of this browser session, newest first. A red number on the bell counts the new
ones. Click a message for the reason and its buttons:

- blocked pop-up: **Open once**, **Allow pop-ups on** the site;
- blocked page: the address, the list and the rule, and **Proceed once** (that site, in that tab,
  until the tab closes);
- password warning: **I know this site**.

NoAd keeps at most 50 messages, in memory only, until the browser closes. **Clear all** deletes them
sooner. Messages of a private window show only in private windows, and NoAd deletes them when their
tab closes.

Dashboard → Settings → **Messages** has the switches:

- **Messages in the popup**. Off: no bell and no **Msg.** view; NoAd deletes the messages and keeps no
  new ones.
- **Open the popup by itself** (Chromium browsers), for an address you typed in a private window. Off:
  only the red **!** shows; a click on the icon opens the message.
- **Notice for a blocked pop-up**: the small notice in the page.

### Blocked pages in a private window

NoAd works in private windows only if you allow it: the browser's extensions page → NoAd →
**Allow in Incognito** (or **Allow in Private**). A Chromium browser does not open NoAd's blocked page
there. NoAd does this instead:

- You clicked a link: NoAd goes back to the page before, or closes the new tab, and a notice there
  says **Page blocked** with the reason. **Details** opens the message in the popup, **Proceed once**
  opens the page. The notice closes after 5 seconds and waits while the pointer is on it.
- You typed the address in a new tab: the popup opens by itself with the message, and the tab closes
  after 5 seconds. The countdown waits while the pointer is on the message. Click in the menu at the
  left to stop it. If you click the page, only the popup closes; the icon shows a red **!**.
- It is the only tab of the window: the popup opens, with no countdown.

### Find out why something was blocked

Dashboard → **Logger**. Each entry names the rule and its list. From an entry you can:

- save an allow or block rule to My filters, or
- add it **Until the browser closes** (a temporary rule), to try a change without keeping it.

The **Rules** section's simulator answers the same question for any address, also for rules you
have not saved yet, and per browser build.

### Skip tracking redirects

Many sites send a click through a tracker first (for example `google.com/url?q=…`,
`l.facebook.com/l.php?u=…`, `l.instagram.com/?u=…`, Outlook Safe Links). NoAd opens the real address directly, so the
tracker never sees the click. On Chromium Standard this needs all-sites access; you see an
empty page for a moment, or "Opening" and the site's name when the link is slow. It works in private windows
too, if you allow NoAd there. If NoAd cannot find the real address, it opens the link as is (once).
The Logger shows each skip as "Tracking redirect skipped". To keep one wrapper, add an exception
in My rules, for example `@@||l.facebook.com^$urlskip`.

### Protect yourself from scam pages and fake sites

These are on by default (Dashboard → Privacy):

- **Scam-page guard.** Pages cannot trap the Back button, loop dialogs, force full screen again
  right after you leave it, lock the keyboard or open a flood of pop-ups.
- **Clipboard guard.** Pages may copy to your clipboard only right after you click or press a key.
  If a page swaps a crypto-wallet address you copied, NoAd puts yours back.
- **Password warning.** When you click into a password field, a notice at the bottom right warns if
  the site looks like a well-known one or like a site where you used a password (red), if the page
  is not encrypted (amber), or if you have not used a password on the site before (your accent). It
  has the style of the pop-up notice, Card or Slim. Red and amber stay until you close them; a new
  site closes after 10 seconds, and waits while the pointer is on it.
  - **I know this site** puts the site on your list, so that NoAd does not ask about it again.
  - **Leave this page** goes back to the page before. If there is none, it closes the tab.

  Different notices stack, the newest on top. In a low window the older ones make room.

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

### Browser privacy settings

Dashboard → Privacy → Browser privacy settings shows your browser's own privacy settings with their
live values. Click **Allow** once (the optional "privacy" permission). NoAd changes a setting only
when you do.

- On/off settings show their two choices: **Block | Allow** (Resist fingerprinting: **On | Off**).
  The private choice is lime when chosen; the other choice is magenta.
- Settings with a list (WebRTC, HTTPS-Only Mode, Cookie policy, Firefox tracking protection) show
  "Private setting" or "Not the private setting" and **Use the private setting**.
- **Browser default** gives a setting NoAd changed back to the browser. Settings stay as set if you
  remove NoAd, unless you choose **Browser default** first.
- A setting that another extension or a policy controls is locked; the row says why.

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
| `Alt+Shift+E` | Banish: hide an element for good |
| (none) | Open the logger; turn NoAd on or off on all sites: set keys in the browser's shortcuts page (Overview → Power shows the key) |
| `Ctrl+K` / `⌘K` | Command palette (in the dashboard) |

## 7. Privacy

NoAd sends nothing about you anywhere. It downloads filter lists, and that is all. Details:
[PRIVACY.md](../PRIVACY.md).

## 8. Command-line tool

`noad` checks and compiles lists and tests addresses with the same engine. See [API.md](API.md).
