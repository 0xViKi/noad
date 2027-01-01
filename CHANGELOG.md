# Changelog

All notable changes to NoAd. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/). Extension versions are numeric
(`major.minor.patch`), as browsers require.

## [Unreleased]

## [4.0.5] - 2026-12-27 · ZENITH

### Added

- **Messages** in the popup: the pop-ups and pages NoAd blocked and its password warnings, each with the
  reason and its buttons (**Open once**, **Allow pop-ups on** the site, **Proceed once**, **I know this
  site**). In Advanced it is the fifth view (**Msg.**); in Simple it is a bell under the S / A switch. A
  red number counts the new ones. **Clear all** deletes them. Messages follows your theme, accent, panel
  shape, font, text size and motion; a danger is always red.
- Messages are kept in memory for this browser session only, never on disk. Messages of a private window
  show only in private windows and are deleted when their tab closes.
- **Blocked pages in private windows** (Chromium browsers). The browser cannot open NoAd's blocked page
  there and showed only its own error page. Now NoAd goes back to the page before, or closes the new tab,
  and shows a notice there: **Page blocked**, the site, the reason, **Details** and **Proceed once**. It
  closes after 5 seconds and waits under the pointer.
- For an address you typed, with no page before, the popup opens by itself on the message, and the tab
  closes after 5 seconds. A click in the menu at the left keeps the tab. The toolbar icon shows a red
  **!** while the tab still has the blocked page. If the browser does not let the popup open, a click on
  the icon shows the same message.
- The popup tour has a sixth step: Messages.
- Dashboard → Settings → **Messages**: turn Messages in the popup on or off (off deletes the kept ones and
  removes the bell), and, in Chromium browsers, whether the popup may open by itself. The switch for the
  pop-up notice moved here from Notifications.

### Changed

- A pop-up you open again from a private window opens in that private window.
- Panel shapes **Notch** and **Frame** have their own hover effect, on the dashboard panels and on the
  tools and boxes of the popup. **Notch**: the corners cut deeper, and the two cut pieces fly in, flash
  white and stay in your accent. **Frame**: two corner brackets run along the sides until they meet and
  close the frame. A panel in a status colour, a paused tool and a danger light up in their own colour.
  With Motion **Reduced** or **Off** the end state shows at once.

### Removed

- The **High contrast** theme for the dashboard, the popup and the page tools. Who used it, or restores a
  backup with it, gets Dark. Reader view keeps its own High contrast theme.
- The keyboard shortcuts inside the popup (`S`, `1` to `4`, `P`, `Z`, `E`, `R`, `L`). The browser
  shortcuts (`Alt+Shift+…`) and Tab, Enter, Esc and the arrow keys stay.

### Fixed

- The activity log no longer records a dangerous page that NoAd blocked in a private window.
- **Snooze** hid a whole part of the page when you clicked one of several alike elements (for example, one
  card in a row). It now hides only the element you click. **Banish** had the same fault: **Exact** could
  select the parent. Exact is now always the one element you clicked.
- Snooze and Banish did nothing for an element deep in a page without names. They now find it at any depth.
- Snooze → **Remove** no longer changes the place of the elements that stay. In Banish, **Remove** is not
  available for an element that NoAd can find only by its place, because the next element would go too.
- **Ads in blank frames**: element hiding now works in `about:blank`, `srcdoc` and `data:` frames, where
  many ad scripts write their ads. Such a frame gets the rules of the page around it, and follows its pause
  and site settings.
- **Unlock page** keeps the page open until it loads again. Before, a script could lock it again at once.
  It also works when a script refuses the mouse wheel and when the lock is on an inner box of the page.
- With the shapes Notch and Frame, the hover effect was almost not visible.
- Popup → Security: with the shape Frame, the edge of a box moved with its text when you scrolled.

## [4.0.1] - 2026-12-26 · ZENITH

Not published on its own: these changes are part of 4.0.5.

### Added

- **Six power buttons** (Dashboard → Overview → Power): Hex ring (new look), Reactor core (new look),
  Hex swarm, Shield lock, Stargate and Sunrise. Each has its own start, movement and power-down, in
  your accent and one second colour. The movement stops while the button is not on the screen, and with
  Motion **Reduced** or **Off**. The dots that hit the Shield lock are decoration, not real trackers.
- Appearance and the setup: small pictures on the colour, style, reader, dashboard and motion choices,
  and live previews of the popup, the dashboard and Reader view.
- Appearance and the setup: the **Reader theme**. It is the same setting as in Dashboard → Reader view.
  **Reset to defaults** and **Undo** include it.

### Changed

- The Zapper is now **Snooze**, and the Picker is now **Banish**. The keys (`Z`, `E`, `Alt+Shift+E`)
  are the same.
- **Snooze** is temporary: the element comes back each time the page loads. Before, it stayed hidden
  until the tab closed. **Keep** makes it permanent. **Banish** is always permanent.
- Popup: Site broken, Pop-ups and Site settings have a × button at the top right, as the pop-up notice
  has. Site broken follows your accent colour.
- Dashboard → Hiding follows your accent colour. About → Promises shows the three promises in the
  opposite colour.
- The version and its codename are under the logo on the dashboard (a click opens About) and in the
  setup header.
- The **password warning** has the style of the pop-up notice (Card or Slim, your theme, accent and
  panel shape), at the bottom right. A new site closes after 10 seconds. The two risks, no encryption
  (amber) and a look-alike (red), stay until you close them. **I know this site** ends the warning for
  a site, also for a wrong look-alike warning. **Leave this page** goes back, or closes the tab. For a
  field in a frame, the notice is on the main page.
- Several notices on a page stack, the newest on top. All countdowns wait while the pointer is on one.
- The hex in the popup header is bigger (92 px, it was 68 px), and so is its number. Long numbers get
  smaller text, so that they stay inside.
- The hex in the popup and on the dashboard Overview has a thinner band, and a bright comet with a
  fading tail in your accent runs around it. It is hidden with Motion **Reduced** or **Off**.
- The **light theme** has the bright colours of the dark theme: accent fills on bars, buttons and the
  chosen mode; brighter chart colours; a thicker hex with a plain inside, and the comet outside it.
  Text, icons and headings use a dark shade of your accent. The open section has a tint and a dark bar.
  A mode under the pointer gets a neon line around it.
- Light theme: a filter list's bar in Statistics has the colour of what the list blocks (ads or
  trackers; your accent for the others).
- The **toolbar icon** and the logo in the popup follow NoAd's theme: in the light theme a white tile
  with a black ring, and the slash in your accent. With the theme **System**, the toolbar icon changes when you open
  the popup or the dashboard.
- The page that skips a tracking link is empty, in your theme's colour. Only after 0.4 seconds it shows
  the logo, the site it opens and "Tracking link skipped".
- About: the ring of the author's picture has your accent and its opposite, in every theme.
- Statistics: the pop-up guard has its name in the filter lists, not `noad-popup-guard`.

### Removed

- Power buttons Keycap, Slide bolt and Rotary dial.
- Dashboard: the surge (the ring of light across the page when NoAd turned on or off). The power button
  keeps its own animation, and the popup keeps the surge.

### Fixed

- The popup opened slowly (about 0.5 s) when the browser had put NoAd's background to sleep: the
  background prepared all hiding rules in one long step. Now it works in small slices, answers the
  popup in between, and prepares scriptlet registrations only if the browser allows user scripts
  (about 0.18 s). Hiding on a page also starts sooner after a sleep.
- Motion **Full** used the processor for as long as the popup or the dashboard was open. Now the comet
  and the power button play for 6 seconds and then rest, until the pointer is on them, a count goes
  up, NoAd turns on or off, or another section opens. The background sweep crosses the dashboard once
  per opened section, and its grid lines are no longer painted again in every frame.
- Snooze and Banish: a **right-click** anywhere on the page closes them, and the bar says so. After a start
  from the popup, some browsers (Vivaldi) keep the keyboard until you click the page, so Esc did not
  work there. The bar shows **Esc** only when the page has the keyboard.
- Light theme with the Neon shape: the edge of a panel got paler under the pointer. Now it stays dark and
  gets a halo in your bright accent, also on the popup's tools and boxes.
- Links from a button, for example on Instagram: the pop-up guard closed the new tab, because a button is
  not a link. Now a tab that starts with the site's own tracking link (`l.instagram.com/?u=…`) stays open,
  and goes directly to the real page without tracking parameters. Ad filters still check that page.
- Banish: while you edited a filter by hand, **Save** went out of the panel, and with a wide system font
  mostly out of the window. **Done editing** is now **Done**, and the buttons wrap when there is no room.
- Fingerprint guard (Chromium): on pages that read a canvas many times, the browser listed the warning
  "Multiple readback operations using getImageData…" under NoAd. From the second read the guard now reads
  its own copy of the canvas. The page gets the same pixels, with the same noise as before.

- Tracking links in a private window (Chromium): the tab stayed on a blocked page, because a private
  window cannot open NoAd's skip page. Now NoAd opens the real address in the tab.

### Migration

- Config v21: Keycap, Slide bolt and Rotary dial change to Hex ring.

## [4.0.0] - 2026-12-26 · ZENITH

The first release for everyone: a complete first setup, short tours, a new pop-up notice, and page
tools that look like the rest of NoAd. For the main changes since 2.0, read the
[release notes](docs/releases/4.0.0.md).

### Added

- **First setup in five steps**: Protection (Recommended, Maximum or My choice, with a line for each
  setting), Permissions (all sites, user scripts, browser privacy settings, download checks, request
  logger, each with its reason and a "ready" count), Appearance, Popup, and Ready (what is on and
  what still needs a permission). **Skip: use recommended** goes to the last step. The browser
  capability report is on the last step.
- **Popup tour** (5 steps) and **dashboard tour** (4 steps, and 2 more the first time Advanced is on)
  for new users, once. Dashboard → Settings → **Show the tour again** starts them again.
- Appearance → Popup → **Pop-up notice**: **Card** (everything at once) or **Slim** (one line; the
  reason and the buttons open under the pointer), each with a picture. **Show it** plays the notice.

### Changed

- The blocked pop-up notice slides in and out, has a 5-second countdown bar that waits while the
  pointer is on it, and follows your theme as well as your accent and panel shape.
- The Zapper and the Picker follow your theme, accent and panel shape, with a clearer bar and an
  **Esc Close** button.
- The Advanced popup opens on the view you used last (it opened on Site). You can still choose one view
  in Appearance → Popup.
- The Appearance section and the setup use the same controls.
- The GitHub release shows the release notes in `docs/releases/`.

### Fixed

- Esc did not close the Zapper or the Picker when the keyboard focus was in an embedded frame.

- The engine benchmark (`scripts/bench.ts`) runs each engine in its own process. Before, it made
  Ghostery's engine look about 4 times slower than it is; `docs/BENCHMARKS.md` and
  `docs/PERFORMANCE.md` are corrected.

### Removed

- Planning documents from before 1.0.0: implementation plan, research notes, risk register, feature
  matrix and the 1.0.0 final report. `docs/FEATURES.md` and `PROJECT_STATUS.md` hold the current facts.

### Migration

- Config v20: `ui.notice` (Card), `tours` (seen, for existing users), and "Advanced opens on" changes
  from Site to Last used. The setup does not open again for existing users.

## [3.8.1] - 2026-12-25 · CHAMELEON

A clearer left bar in the popup.

### Changed

- Popup: the Simple/Advanced slider shows **S** and **A** and has the cut corners of the logo.
- Popup, Advanced: the icon and text of the open view have a soft neon glow in your accent colour.
- Popup, Advanced: new icons for the views: a globe (Site), a page element with an X (Hide), bars
  (Page) and a shield with a keyhole (Security). The old Page icon looked like the Logger icon.
- Appearance: the popup preview shows the new slider and the glow.

### Fixed

- Popup, Advanced: the text of **Pause 1 h** was cut off.
- Appearance → Toolbar icon: the "Protecting" sample was always yellow (now your accent colour),
  and the paused sample was squeezed.

## [3.8.0] - 2026-12-25 · CHAMELEON

A pop-up guard that catches more ad tricks, and two quick fixes for a broken site in the Simple
view.

### Added

- Pop-up guard, tab-under: when a page opens a new tab and sends its own tab to an ad, NoAd stops
  that and keeps the page. If the ad already replaced the page, NoAd loads the page again.
- Pop-up guard, delayed ads: a new tab that starts on the same site and then goes to an ad within
  5 seconds is closed. A tab you opened with a link, or clicked in, is let through.
- Pop-up guard: ads that open on the press of the mouse button, before the click is complete, and
  ads from players in blank or embedded (`srcdoc`) frames.
- Simple view: **Use Strong / Use Medium / Use Light** lowers the mode one step on this site only,
  and a back button returns to your mode for all sites.
- Simple view: **Pause 1 h** next to "Protect this site"; **Resume** while the pause runs.

### Changed

- The blocked pop-up notice uses your accent colour and panel shape.

### Fixed

- "Off for 15 minutes" could show "in 16 min" at first.
- Escape did not always close a sheet in the popup after you changed a switch in it.
- The pop-up guard could close a tab you opened from the right-click menu (for example "Open image
  in new tab").

## [3.7.0] - 2026-12-25 · CHAMELEON

One panel style across the whole extension, six tools in the Simple view, new colours and a
clearer paused icon.

### Added

- Simple view: **Unlock page** and **Clean link** (copies the clean address and says "Copied").
  The six tools are in two rows of three, 46 px high.
- Panel shapes **Notch** (two cut corners, the edge fades from the accent), **Frame** (glowing
  corner brackets) and **Rail** (an accent bar on the left), next to **Neon**.
- Switch styles (Dashboard → Appearance → Style): **Segmented** (default), **Glow pill** and
  **Rocker I/O**, for every ON | OFF switch. On is lime and off magenta in all three.
- Mode picker **Hex chain**: numbered hexes on a line; the line fills up to your mode.
- Accents **solar**, **plasma** and **ember**. Each accent has an opposite paused colour (lime and
  magenta, cyan and ember, violet and solar; plasma pauses in lime).
- Heading fonts **Rajdhani** and **Exo 2** (bundled, OFL).

### Changed

- The panel shape applies to the popup (tools have the lit edge; boxes have a quiet edge that lights
  up under the pointer), the Zapper and Picker bars and the dashboard.
- Popup box titles use the dashboard's small capitals.
- Paused site: the toolbar icon keeps the NoAd logo and adds a pause dot (two bars in a circle) in
  the paused colour, with no number. The popup's pause button uses the same sign and shows
  **Resume** in the paused colour while the site is paused.
- Motion is one choice: **Full**, **Reduced** or **Off**. Full plays the sidebar marker trail, a
  stronger background sweep that lights the grid lines, growing charts, counting numbers, the panel
  hover glow and the power surge. Reduced and Off play none.

### Removed

- Panel shapes Rectangle, Chamfer, Double chamfer, HUD brackets and Circuit; mode pickers Hex
  cells, Terminal and Threat ladder; fonts Orbitron, Chakra Petch, Oxanium and Audiowide; accents
  volt and amber; the twelve separate animation choices and the other power effects.

### Migration

- Config v19. Old values move to the nearest new one: volt → solar, amber → ember; old fonts →
  Space Grotesk; Rectangle and Circuit → Neon, Chamfer and Double chamfer → Notch, HUD → Frame;
  Hex cells → Hex chain; Terminal and Threat ladder → Sliding chip. The animation choices are
  dropped; the Motion level stays.

## [3.6.0] - 2026-12-25 · CHAMELEON

A taller popup with one header in both views, the NoAd logo, a new shield and clearer switches.

### Added

- The NoAd logo at the top of the popup's side rail, in the accent colour (grey while NoAd is off
  on all sites).
- Dashboard → Privacy → Browser privacy settings: on/off settings show **Block | Allow** (Resist
  fingerprinting: **On | Off**); the private choice is lime when chosen, the other magenta.

### Changed

- The popup is **460 × 480 px** at medium text (was 380 px high); Small and Large text scale it
  (about 423 × 442 and 506 × 528 px).
- A bigger header: shield 68 px, count 23 px, site name 19 px, status 12.5 px. Advanced uses the
  same header as Simple, with the site's ON | OFF switch next to the site name; "Medium" is in the
  status line.
- The hexagon shield (popup and dashboard): small gaps between the kinds, a thin outer edge with a
  light that runs along it, a centre that glows once for each new block, and "Blocked" under the
  popup count. The light does not move with Motion "Reduced" or "Off" or the system's
  reduced-motion setting.
- Every ON | OFF switch shows ON in lime and OFF in magenta, with every accent colour; annoyance
  chips that are on and the list switches are lime too.


## [3.5.0] - 2026-12-24 · CHAMELEON

A new popup: one size, a side rail, and a Simple view with the three switches most people need.

### Added

- **Simple view**: the count for the page, the site and its status, the counts by kind in one line,
  three switches (**Protect this site**, **Hide page clutter**, **Block pop-ups**), four tools
  (**Zapper**, **Reader**, **Still an ad** for the picker, **Broken?**) and today's count for all
  sites with the last 7 days.
- **Side rail** with a **Simple / Advanced** slider at the top, the Advanced views (Site, Hide,
  Page, Security; the Security item shows the grade letter) and links to the Logger, Settings and
  the dashboard at the bottom.
- **Keys** in the popup: `S` Simple or Advanced, `1`–`4` the views, `P` pause or resume, `Z`
  zapper, `E` picker, `R` Reader, `L` Logger (not while typing).
- Appearance → Popup: **Opens in** (Last view used, Always Simple, Always Advanced) and
  **Advanced opens on** (Site, Hide, Page, Security, Last used). The setup Look step asks Simple or
  All controls.
- A 2 px state line at the top of the popup: accent when on, amber while paused, grey when off.
- Advanced → Site: **Pause 1 h** in one click with **▾** for the other lengths, **Resume now**
  while a timed pause runs, and an "off on this site" state with **Turn on for this site**.
- Advanced → Security: Connection, one-line warnings, "Why this grade" and **Guards here** (scam
  page, clipboard, fingerprint, HTTPS upgrade).

### Changed

- The popup has one size: **460 × 380 px** at medium text (Text size zooms all of it). The height
  no longer follows the tab, and the 520 px cap is gone.
- Each item is in one place: the counts by kind only in Simple and in Advanced → Page; the live
  feed only on Page; the Advanced header has the bar by kind and no count text.
- Advanced → Site: Site settings, Pop-ups and Site broken? are three tiles that open panels; Hide
  shows Zapped and Saved side by side and the annoyance kinds as chips.
- Links, hover borders and keyboard focus outlines use your accent colour in place of cyan; cyan
  stays only as a data colour (Trackers).
- ON switches and "on" chips use your accent colour in place of lime; "blocks" stays red.
- Reader view: the Contents panel beside the text is faded (28 %) until you point at it or move
  focus into it, and has a thin accent scroll bar.
- Configuration version 18: `ui.popupView` and `ui.popupOpens` are new; `ui.popupStart` can be
  `last`; `ui.popupWidth` and `ui.siteLayout` are removed. Existing installs open in Advanced on
  their start tab.

### Removed

- The popup styles Cards, Tiles and Chips, and the popup width setting (380 or 460 px).
- The popup footer: its links are on the rail. "Setup & capabilities" is in the dashboard menu
  (Help).

## [3.4.0] - 2026-12-24 · CHAMELEON

Stronger pop-up blocking with a notice that says why, a picker that works like the zapper, and a
zapper and picker that reach full-page covers.

### Added

- **Pop-up guard** (Medium, Strong and Aggressive): when a click on a part of the page that is not
  a link (for example a video player) opens a tab on another site, NoAd closes that tab. A click on
  a link to another site still opens it, and so do sign-in and payment sites (Google, Microsoft,
  Apple, GitHub, PayPal, Stripe and others). Light mode has no guard.
- **Pop-ups on this site** in the popup's Site tab: **Filters** (default: filter lists and the
  guard), **Block all** (every new tab the site opens) or **Allow** (none). It lists the site's
  last blocked pop-ups (up to 20) with **Why?** and **Open**.
- **Blocked pop-up notice** at the bottom right of the page: the address, the reason and **Open it
  once**, **Allow on this site**, **Don't show again**. It closes after 6 seconds (not while the
  pointer is on it), and several pop-ups share one notice. Turn it off in Dashboard → Settings →
  Notifications → **Blocked pop-ups**.
- Zapper: **Hide** or **Remove**, ↑/↓ to choose a larger or smaller element, and **Unlock page**
  (gives scrolling back and removes blur and empty backdrops).

### Changed

- **Picker** is now a bar and a sheet on the page, like the zapper (the separate picker window is
  gone): ↑/↓ and Enter to pick, a slider for exact or broad, **Preview**, **Edit**, **Hide** or
  **Remove**, **This site**, **Domain** or **All sites**, **Block its request**, then Save and Undo.
- The zapper and the picker sit in the browser's top layer above the page, and a glass layer takes
  the pointer, so they work on full-page covers such as age-verification overlays at the top
  z-index, and on pages that stop clicks.
- Popup: the All sites / This site chip uses your accent colour; the popup follows the dashboard's
  hover effects and motion setting.
- Configuration version 17: `hiding.popups` (per-site pop-up policy) and `notifications.popups`
  (on). Older configurations migrate with no site policies and the notice on.

## [3.3.0] - 2026-12-24 · CHAMELEON

NoAd's own filter lists, kept in NoAd's repository and updated in every NoAd every 24 hours.

### Added

- **NoAd lists** in `filters/`: NoAd – ad domains, trackers, malware and scams, and crypto
  miners. Each entry has a `! why` line (what the domain is, where and when it was seen), then its
  rules. Ads block requests and pop-ups; trackers and miners block requests; malware also blocks
  opening the site (NoAd's blocked page). Malware and miners count as Threats in the statistics.
- The lists are catalogue lists: on in every mode, you can turn each one off, a copy ships with
  each build (Chromium Standard too), and NoAd checks them every 24 hours (`! Expires: 1 day`).
  A list with no entries is not held as "no usable rules".
- Dashboard → Filter lists starts with the **NoAd lists** group: the four lists, **Update NoAd
  lists**, **Source on GitHub**, and each list's domains in a table (domain, why, seen).
- CLI: `noad extras add <domain> --kind ads|privacy|malware|miners --why <text>` adds an entry
  at the top, raises the list's version and updates the extension's bundled copy;
  `noad extras list` and `noad extras check`.
- A unit test checks every NoAd list on each CI run: the header, a why line for each entry, rules
  for that entry's domain only, no domain twice, no redirects, and that the bundled copy matches.

### Changed

- `clickadu.tech` moved from the built-in "NoAd – extra ad domains" list to `filters/noad-ads.txt`.
  The built-in list is gone.
- NoAd's own lists have no redirect ruleset on Chromium (they only block): the build has 48
  static rulesets, under Chromium's limit of 50 enabled at once.

## [3.2.0] - 2026-12-24 · CHAMELEON

Faster dashboard animations, five new effects for turning NoAd on or off, and a tidier Appearance
section. No configuration migration: the new effect names are new allowed values.

### Fixed

- Panel hover **Sweep** filled the panel with the accent colour and did not sweep. The sweep
  replaced the panel's own fill, so the Neon outline showed through. Now the panel keeps its
  fill, and a light band runs across it once when the pointer comes in.
- A theme change could leave its view transition over the page in a slow or hidden tab, and the
  page took no clicks until it ended. The transition now ends after 800 ms at the latest.

### Added

- Motion → **Turning on or off**: Surge, Glitch, Reactor, Scan and Blackout (Fade, CRT and Instant
  stay). The effect plays over the whole dashboard, from the power button.
- While NoAd is off on all sites, the dashboard's panels stay dimmed (not the Power panel).

### Changed

- Appearance has five groups that fold: Colour, Style, Popup, Dashboard and Motion. A closed group
  shows its current values on one line. The preview shows the popup while the Popup group is open,
  else a dashboard panel. The toolbar icon moved to Colour, density to Style.
- Every dashboard animation moves only `transform` or `opacity`: the Drift grid is a moving layer
  (before: the whole page was painted again on each frame), Glow fades in a glow layer (before: a
  filter), the sidebar marker moves with `transform` (before: `top` and `height`), counting numbers
  change their text directly (before: a React render on each frame), and Blur is shorter (220 ms).
  Endless animations stop while the dashboard tab is hidden.

## [3.1.1] - 2026-12-24 · CHAMELEON

Popup fixes.

### Fixed

- The popup stayed at full height after a long tab (Stats, Security). The dark theme gave the
  popup page `min-height: 100vh`, and in a popup 100vh is the window's own height, so the window
  could grow but not shrink. The popup page now has no minimum height; the dashboard keeps it.

### Changed

- The popup is 520 px tall at most (medium text; 478 px with small text, 572 px with large text).
  A longer tab scrolls between the tabs and the footer.
- The Stats tab is now the **Page** tab and shows only this page: blocked here, other sites on
  this page (blocked of loaded), the Blocked and Loaded from others lists with Allow and Block,
  the last 5 blocks, and a link to Dashboard → Statistics. Its label shows the page's count
  (`Page 14`). Today, 7 days, all time, by kind, the most blocked domain and the top lists are in
  the Site tab's strip and in Dashboard → Statistics. A saved start tab "Stats" opens Page.
- A click on the Site tab's stats strip opens Dashboard → Statistics.
- The Security tab is more compact: a smaller grade card and smaller Why tiles. Its content is
  the same.

## [3.1.0] - 2026-12-24 · CHAMELEON

A new Reader view layout, a tracker graph you can move and zoom, a grouped dashboard menu, and
your accent colour in more places: the toolbar icon, the logo, the scroll bars, Reader view and the
selected tab. Also fixes for the popup and the toolbar badge.

New installs start with the **Lime** accent and **Neon glow** panels. Existing settings do not
change: no configuration migration in this release.

### Added

- Reader view, **top bar**: a "Text and theme" button opens the settings: theme tiles that show each
  theme's colours, "Aa" font buttons in their own face, text size presets (small, medium, large, extra
  large: 16, 19, 22, 26 px) with − and + for any size from 12 to 32 px, and a sample line. Read
  aloud and **focus mode** are icon buttons in the bar (focus steps off → dim others → dim + ruler).
- Reader view, **Contents bar**: a line with a mark per heading that fills as you read, the minutes
  for each section, a progress bar under the section you are reading and the minutes left. In
  windows 1100 px or wider it stays open beside the text, see-through at rest and solid on hover or
  keyboard focus (always solid on touch screens). In narrower windows it opens over the text.
  Contents now shows for 2 or more headings (was 3).
- Reader view keys: **T** Contents, **S** settings, **F** focus mode.
- Reader view uses your accent colour for links, the progress bar, marks and pressed buttons in
  every theme but High contrast (which keeps yellow). Light themes use the accent's dark line colour
  so text stays at 4.5:1 or more.
- Tracker graph: drag to move, wheel or + and − to zoom (50 % to 800 %) at the pointer, double-click a
  node to zoom to it, **Fit** and **Reset** buttons, a zoom readout and a mini-map you can click to
  jump. Keys on the graph: arrows, +, −, 0. Labels keep their size at every zoom.
- Dashboard menu in groups, most-used first: Overview, Statistics, Sites, Activity, then
  **Protection**, **Customize**, **Tools** and **Help**.
- Toolbar icon in your accent colour (one icon set per accent).
- Thin scroll bars in the accent colour (popup, dashboard).

### Changed

- Default look for new installs: Lime accent with Neon glow panels (was magenta).
- Neon glow: a dimmer rest state and a brighter hover ("Ignite").
- Circuit panels keep their fill colour, and hover lights the edge in the accent colour (was a cyan
  wash that made text hard to read).
- The NoAd logo, the selected tab in the popup, the selected dashboard item and the panel hover use
  the accent colour (were fixed yellow or cyan).
- Appearance → accent swatches: wider buttons with the colour name.

### Fixed

- Toolbar badge: no more "No tab with id: -1" error from prerendered pages.
- Popup: no scroll bar flash when the height changes between tabs.
- Popup: the security grade letter is no longer cut at 380 px; the stats strip says "Trend" so it
  fits at large text; the profile line wraps instead of being cut; a lone tile in the Tiles security
  grid now fills the row; clearer Hide tab text when a site has no saved filters.

## [3.0.0] - 2026-12-23 · CHAMELEON

Version 3 (codename **CHAMELEON**): NoAd takes your colours. Accent colours, heading fonts, panel
shapes, a high-contrast theme, five power buttons, six mode pickers and twelve dashboard animations,
each a choice in Appearance. NoAd can turn itself on again after a time you choose. Also three new
filter lists and a fix for slow page loads on Chromium with user scripts allowed.

Settings migrate on their own (configuration version 14 → 15 → 16). Version 15: the new optional list
starts off, also in saved protection profiles. Version 16: the new display settings start at their
defaults, for new and existing installs alike: **magenta** accent, **Neon glow** panels, Space Grotesk
headings, the Hex ring power button. Your theme, popup style and mode picker stay as they are.

Checked and not added: Peter Lowe's ad server list. Neither the list nor its site (policy, main
and formats pages) states a licence or terms of use.

### Added

- **Overview → Power**: the NoAd on all sites switch moves to its own panel, with a choice of how long
  NoAd stays off: 15 minutes, 1 hour, until the browser restarts, or until you turn it on. When the
  time ends, NoAd turns on again, writes "NoAd is on again" to Activity and, if you allowed
  notifications, shows one. The panel shows the time left and the keyboard shortcut for the switch
  (none by default; set it on the browser's extension shortcuts page).
- While NoAd is off on all sites: a banner on every dashboard section with the time it turns on
  again and a Turn on button; the popup says when it turns on again; the toolbar icon is grey and
  shows no number.
- Toolbar badge: the page's count in the accent colour; a pause sign (II) in the opposite colour on a
  paused site (volt ↔ violet, cyan ↔ amber, magenta ↔ lime).
- Appearance → Theme and colour: a **High contrast** theme (black, white and yellow), six **accent
  colours** (volt, cyan, magenta, lime, amber, violet; each with a line and text colour that passes
  WCAG AA in the light and dark themes), five **heading fonts** (Space Grotesk, Orbitron, Chakra
  Petch, Oxanium, Audiowide; body text stays Inter), six **panel shapes** (Rectangle, Chamfer, Double
  chamfer, HUD brackets, Neon glow, Circuit), background grid on or off, number style (1,284 or
  1.3K) and **motion** (Full, Reduced: short fades only, Off). The system's reduce-motion option
  still wins over Full.
- Appearance → Popup: width (380 or 460 px), text size (small, medium, large) and the tab it opens
  on (Site, Hide, Stats, Security).
- Appearance → Dashboard: the section it opens on (Overview or the last one), density (comfortable,
  compact), the **power button** (Hex ring, Reactor core, Keycap, Slide bolt, Rotary dial) and twelve
  **motion choices**: section change, panels, sidebar marker, numbers (count, roll, decode,
  static), charts, panel hover, turning on or off (fade, CRT, instant), theme change (fade, circle,
  instant; Chromium only, others change at once), new list rows, loading, background (still, drift,
  sweep) and switches.
- Appearance → Toolbar icon: what the badge shows in each state, in your colours.
- Appearance: a live popup preview beside the choices, and **Reset to defaults** with Undo.
- Three more mode picker looks: **Hex cells**, **Terminal** and **Threat ladder**.
- Setup → Look: the accent colour and heading font; Setup → Appearance offers High contrast.
- The four display fonts ship with NoAd (SIL Open Font License 1.1); a page loads a font only when
  it is in use.

- Strong and Aggressive: **AdGuard URL Tracking** (uBlock Origin edition, 2,762 rules) removes about
  2,200 tracking parameters that no other bundled list removes (855 Chromium rules).
- Strong and Aggressive: **uBlock filters – Block outsider intrusion into LAN** stops public sites
  from reaching your router and other devices on your local network (93 rules). Local pages can
  still use them. Turn the list off in Filter lists if a device's web page stops working.
- **HaGeZi's Multi PRO**, optional and off by default: about 240,000 ad, tracker and telemetry
  domains, about 130,000 of them not in the other lists. Once turned on in Filter lists, it works in
  every mode. Measured cost: about 1 s more per filter rebuild and 16 MB more filter data; matching
  time does not change in a measurable way. The Lists section shows this note next to the list.
- `scripts/list-impact.ts`: measures what a candidate list adds (rules, Chromium rules, overlap with
  the bundled lists, build and match times) before it joins the catalogue.
- uBlock Origin and AdGuard backups that use these lists map to them on import. uBO's own edition
  of the URL tracking list maps to AdGuard's as "approximated".
- Dashboard → **Appearance**: a new section for every display setting above; the popup style and the
  mode picker style are cards with a picture of each choice.
- Popup: the height follows the open tab, up to 600 px, with a 200 ms animation when you switch tabs
  (instant with reduced motion). The new tab's content fades in. The popup opens at its size.

### Changed

- The popup opens on the tab chosen in Appearance (Site by default), not on the last tab you used.
- The dashboard shows the background grid in the dark theme too (turn it off in Appearance).
- About page, README, third-party notices and licence audit credit the four new fonts. README: new
  screenshots (three popup looks, the Overview with the Power panel, Appearance) and feature
  sections for the looks and the Power panel.
- Docs: user guide (Power panel, Appearance, toolbar badge), features, architecture (how the looks
  are applied), browser compatibility (theme animation, popup text size), testing results.
- 19 bundled lists (was 16). Chromium builds declare 46 rulesets (was 40); Chromium enables at most
  50 at once. The Chromium Standard rulesets with all lists hold 24,740 rules.
- The extension package is about 5 MB larger: HaGeZi's Multi PRO ships as a snapshot and a ruleset,
  also while it is off.
- Filter lists: an optional list that is off shows "Off (optional)" and what turning it on costs.
- The **site controls layout** is now the **popup style** (Cards, Tiles, Chips) and applies to the
  Hide, Stats and Security tabs too: Tiles shows Hiding as an on/off tile, annoyance kinds as toggle
  tiles, counts by kind as tiles and security checks as tiles; Chips shows annoyance kinds and
  security checks as chips; Cards puts each section in a card. "Two cards" is now "Cards". The
  stored setting is the same, so your choice stays.
- Dashboard → Settings keeps the Dashboard (Simple/Advanced), Notifications and Data panels, with a
  link to Appearance.
- About page, README, third-party notices and licence audit credit the new lists.
- `scripts/bench.ts`, the engine budget test and `noad diagnose` measure a mode's lists as a new
  install has them, without the opt-in lists.

### Fixed

- Chromium with user scripts allowed: a refused scriptlet registration no longer makes NoAd register
  every scriptlet again one at a time. Each register call holds page loads while Chromium rebuilds
  its pattern index (1.3–3 s with the bundled lists), so this could stop pages from loading for
  minutes, most of all in Strong and Aggressive mode. NoAd now makes at most 3 register calls per
  change and drops only the scriptlet the browser names; that scriptlet is injected at commit.
- Mode, pause and list changes re-register only the scriptlet registrations that changed (for
  example 56 of 91 from Medium to Aggressive), not all of them.
- Chromium: opt-in lists (the session-recorder list, HaGeZi's Multi PRO) are installed disabled.
  Before, the session-recorder ruleset was on from install until NoAd first applied your settings.

## [2.0.0] - 2026-12-23 · TITAN

Version 2 (codename **TITAN**): a new popup layout, more statistics, a choice of looks, a detailed dark
theme and an About page. Settings migrate on their own (configuration version 13 → 14): the two new
display settings start at their defaults, and nothing else changes.

### Added

- Popup → Site: one row of four actions: **Pause ▾** (15 minutes, 1 hour, 24 hours or until you
  resume), **Reader**, **Clean link** (copies the page address without tracking parameters and names
  the ones removed) and **Forget** (deletes the site's cookies and stored data, after a confirmation;
  asks for the optional permission the first time).
- Popup → Site: a stats strip (today, 7 days, all time and the week's bars). A click opens the Stats
  tab.
- Popup → Stats: four tiles (this page with its domain count, today against the 6-day average,
  7 days with the daily average, all time with its start date), today by kind, other sites on this
  page (blocked of loaded), the last 7 days with the busiest day, the most blocked domain and the
  lists that blocked most. Every number comes from NoAd's own counters.
- **Site controls layout** (a display setting): **Two cards** (default; each opens a panel from the
  bottom), **Tiles** (all settings as tiles, numbered fix steps) or **Chips** (one row of chips, fix
  buttons). The card for Site settings sums up the settings that are on.
- **Mode picker style** (a display setting): **Sliding chip** (default), **Level pips** or **Shield
  cards** (a hexagon fills a quarter per level, with what each mode adds). Used in the popup and in
  Dashboard → Overview. Arrow keys move between modes in every style.
- Setup: a **Look** step to choose the mode picker style and the site controls layout, with a live
  preview. Both are also in Dashboard → Settings → Appearance, and they are saved in backups.
- Dashboard → **About**: the author (0xViKi, with the GitHub picture saved inside the extension),
  this build (version, codename, build, browser, licence, source), NoAd's promises and credits for
  every filter list, library and font NoAd ships. The page loads nothing from the internet.
- README: a **Credits** section, and new popup and dashboard pictures taken from this version.

### Changed

- The switch for NoAd on all sites moved from the popup to Dashboard → Overview → Protection ("NoAd
  on all sites"). While NoAd is off everywhere, the popup shows a grey shield, "Off everywhere", a
  note and a **Turn on** button.
- The popup's "Block scripts" and "Hide an element" chips are gone: Block scripts is in Site settings,
  and hiding has its own Hide tab (and the zapper).
- "Site settings" and "Site broken?" are no longer collapsed lists; they follow the chosen layout.
- ON | OFF switches: a chip slides between ON (green) and OFF (red) in 150 ms; it is instant with
  reduced motion. The All sites | This site choice is a cyan sliding chip.
- Dark theme: a faint grid with yellow and cyan glows behind; raised panels with a top highlight and
  a yellow accent line; tinted tabs, menu items and tiles. New dark tokens (background `#0a0d14`,
  surfaces `#121722` and `#182030`, lines `#273044`, muted text `#9aa3b8`), all checked for contrast.
  The light theme keeps its look.
- The Undo bar names the pause length ("Paused on news.test for 1 hour").
- Setup: the Finish step no longer mentions an old development phase.

### Removed

- The popup's on/off switch for all sites (now in Dashboard → Overview).
- The popup's quick chips: Pause 1 h (now in the Pause ▾ menu), Block scripts (in Site settings),
  Reader view (now the Reader action) and Hide an element (the Hide tab and `Alt+Shift+E`).

### Fixed

- Mode picker and display choices: pressing an arrow key quickly no longer skips a step; each
  press moves on from the focused option, also while the last choice is still being saved.
- Settings → Appearance: the choices stay usable while a change is saved, so keyboard focus is not
  lost.
- Settings → Appearance: the preview is a picture, not a control. It no longer adds a second set
  of mode buttons (such as a second "Light") for screen readers.
- About page: the credits use two wide columns, so long list names no longer wrap word by word.

## [1.2.0] - 2026-12-22

A Reader view upgrade (new themes, bundled fonts, Contents, Focus mode, Read aloud with local voices)
and a refreshed popup and dashboard (count shield, ON | OFF switches, Undo bar, letter-grade card,
hover effects). No configuration migration: settings from 1.1.0 are kept as they are.

### Added

- Reader view: four new themes: **Paper** (warm, faint texture), **OLED black**, **High contrast**
  (black, white and yellow, underlined links) and **Cyberpunk** (NoAd's neon palette, Space Grotesk
  headings, chamfered controls, faint scanlines; no motion in the text).
- Reader view fonts bundled with NoAd (OFL-1.1): Literata (serif), Atkinson Hyperlegible Next (sans)
  and JetBrains Mono (mono and code). Each is loaded only when the view needs it, from NoAd's package,
  and works on pages with a strict Content Security Policy.
- Reader view toolbar: **Contents** (articles with 3 or more headings), minutes left as you scroll,
  and **Read aloud** with pause, stop, speed and voice; it uses only speech voices installed on the
  computer.
- Reader view **Focus** setting: dim every paragraph except the one being read, optionally with a
  reading ruler.
- Popup: an **Undo** bar after you pause a site or turn NoAd off (5 s; pointing at it stops the
  clock), with **Reload** while the page needs it.
- Popup → Security: a letter-grade card with up to three items that took points off, and a **Why**
  list of every score item.
- Popup footer: a **Settings** icon that opens Dashboard → Settings.
- Dashboard menu: an icon for each section.

### Changed

- Reader view: Light, Dark and Sepia retuned for long reading (body text at least 7:1); better
  typography (kerning, ligatures, hyphenation, balanced headings, styled quotes, code and tables).
- Popup and dashboard: the count ring is now a hexagon shield split by category, tinted with the
  status colour; point at a part of its edge to see that kind's count and share.
- Switches are now two-part **ON | OFF** buttons with a neon glow (smaller: 64×24 and 52×20); the
  lit half shows the state.
- Popup header is more compact (status, site, mode, site switch and counts beside the shield);
  the footer keeps **Dashboard** and shows Logger, Settings and Setup as icons with names on hover
  and keyboard focus.
- Popup status texts are shorter: **Paused** (the site follows on the same line) and **Off
  everywhere**.
- Popup: the "Reload the page to apply" button is now part of the Undo bar.
- Popup → Security: the letter grade and score replace the small score badge; warnings stay below.
- Popup → Stats: **Allow** and **Block** in the domain rows show on hover or keyboard focus (always
  on touch screens); after a click, **Undo** stays visible.
- Hover and keyboard-focus effects across the popup and dashboard: glow on switches and buttons,
  tinted list rows and menu items, a volt edge on count tiles, a cyan edge on panels, brighter
  bars in the daily chart. With "reduce motion" on, only colours change.

## [1.1.0] - 2026-12-22

Hiding elements (zapper, Unlock scroll, annoyances by site), a redesigned popup, more privacy and
security protection (scam-page, clipboard and password warnings, HTTPS upgrade, extension audit,
session recorders, forgetting sites), pop-up blocking, tracking-redirect skipping and per-site
modes. Settings from 1.0.0 are migrated on first start (configuration version 10 to 13); nothing
needs to be done by hand.

### Added

- Popup → Stats: **Loaded from others** lists the other sites the page loaded from, with **Block**
  (this site only, saved to My filters) and Undo. Shown as a second view next to **Blocked**.
- Blocked page leaves by itself after 3 s: back to the page before, or the tab closes when there is
  none (pop-ups, new tabs). **Stay on this page** keeps it, with the usual choices.
- Hiding elements: a **Hide** tab in the popup and a **Hiding** section in the Dashboard.
  - **Zapper**: click to hide things until the tab closes; kept after reloads in that tab, with
    undo, and **Keep** to save one to My filters for the site, its domain or all sites.
  - **Unlock scroll** after each zap and as a button: scrolling back, page-covering backdrops gone.
  - **Annoyances per site** (off by default): sticky headers and footers, floating video players,
    newsletter pop-ups, chat widgets. Config version 13.
  - Per-site hiding on/off in the tab, and this site's saved hiding filters with Delete.
  - Picker: **Preview** is a button now; **Hide on** this site, the whole domain or all sites.
- Two more open threat lists, from Medium: HaGeZi's Fake (scams, fake shops and traps; GPL-3.0)
  and DurableNapkin's Scam Blocklist (MIT). Licence headers are checked on every update.
- HTTPS upgrade (off by default; Dashboard → Privacy): pages asked for over http load over https.
  When the https page does not load, NoAd loads it over http and stops upgrading that site (list
  shown, can be cleared). Public site names only. Needs site access. Firefox's HTTPS-Only Mode is
  now in Browser settings; Chromium browsers do not let extensions read theirs, and the page says so.
- Extension audit (Dashboard → Security → Your extensions): lists your other extensions with what
  they may do (site access, powerful permissions) and where they came from (store, unpacked,
  side-loaded, policy, off-store updates), riskiest first, with Turn off and Remove. Needs the
  optional `management` permission, asked for there. Shows power and origin, not proof of harm.
- Password warning (on by default): when you click into a password field, NoAd warns if the site
  looks like a known brand or like a site where you used a password before, if the page is not
  encrypted, or (gently) if you have not used a password there before. Only the site names are
  kept, in this browser; Dashboard → Privacy shows how many and clears them.
- Session recorders (Hotjar, FullStory, Microsoft Clarity, LogRocket and 10 more): the popup warns
  when a page loads one (default). Dashboard → Privacy → Session recorders: Ignore, Warn or Block.
  Block turns on NoAd's session-recorder list in every mode (third-party, not page loads, so the
  vendors' own sites work). EasyPrivacy, on from Medium, already blocks most of them.
- Forget sites (Dashboard → Privacy): delete one site's cookies and stored data with "Forget now",
  or by itself 15 s after the site's last tab closes (off by default), except sites on the
  keep-list. Needs the optional `browsingData` permission (asked for with an "Allow" button).
- Clean copied links (on by default): when you copy a web address, tracking parameters are removed
  from the copy. Not covered: the browser's "Copy link address" and sites' share buttons.
- Scam-page guard (on by default): stops Back-button traps (history entries added right after Back,
  or more than 5 in 2 s without a click), dialog loops (more than 3 in 10 s without a click),
  re-entering full screen within 3 s of leaving it, keyboard lock, and more than 3 new windows in
  10 s. Needs all-sites access, like every page guard.
- Clipboard guard (on by default): pages can write to the clipboard only right after a click or key
  press; when you copy a cryptocurrency address and the page swaps it for another, you get the
  address you selected.
- Stronger fingerprint guard (off; needs the fingerprint guard): audio readouts get inaudible noise,
  the screen size reads as the window size, the local-font list is refused. The time zone is not
  changed (sites would show wrong times). Settings version 12.
- Skip tracking redirects (`$urlskip`): a link that goes through a tracker's redirect page (Google,
  Facebook, Instagram, YouTube, Outlook Safe Links and the 217 wrappers in uBlock Privacy) now
  opens its real target directly; the redirect page is never loaded. Firefox and Chromium Full:
  in the engine. Chromium Standard: DNR sends the link to NoAd's skip page, which goes on to the
  target (needs all-sites access; without it links load as before). If the target cannot be
  found, the link opens as is, once. Skips count as trackers in the statistics and show in the
  Logger. Only uBO lists and NoAd's lists are trusted for `$urlskip`, as in uBO.
- Pop-up blocking on every build: `$popup` filters (about 2,770 in EasyList, more in the other
  lists) now close the new tab or window a page opens to a matching address. The address is
  checked when the tab opens and for 5 s after, so pop-unders that open a blank tab first are
  caught. Paused sites and protection off are respected. Closed pop-ups count in the statistics
  and show in the Logger as "Pop-up closed". `$all` now includes `popup`; `$popunder` stays
  unsupported. No new permission.
- Dashboard → **Blocked domains**: block a domain and its subdomains as **Ads**, **Privacy** or
  **Malware**. Ads and Privacy block requests from every site and pop-ups to it; Malware also
  blocks opening it, with NoAd's blocked page. The type sets the statistics category. Change the
  type, unblock, import (one per line, hosts files, `||domain^` rules) and export as text. Up to
  10,000 domains; public suffixes are refused.
- **NoAd extras** list (on in every mode): ad domains the bundled lists miss, each with the
  reason. First entry: `clickadu.tech` (Clickadu video banners, pixels and pop-ups; the lists
  block only `clickadu.com`, `.io` and `.net`).
- Per-site protection mode: popup → Mode → **All sites / This site**, and Dashboard → Sites. On
  Firefox and Chromium Full the site's mode decides which lists apply to its pages (the engine
  loads the lists of the strongest mode in use). On Chromium Standard it changes element hiding,
  scriptlets and the Aggressive third-party block; network lists follow the global mode.
- Popup: **Live** feed of the latest 5 blocks on the page (domain, list, age; kept in memory
  only). Chromium reports the blocked address only to an extension loaded unpacked (as NoAd is
  installed); a packed Chromium Standard install shows the category instead of the domain.
- Popup layout: 380 px wide, no page scroll. A top band shows the page count as a ring by
  category (segments resize smoothly as blocks arrive), the status, the site with its pause switch
  and the mode. Four tabs below: **Site** (mode, quick chips, site settings, **Site broken?**),
  **Hide** (see below), **Stats** (blocked and loaded domains, live feed, today/total, 7 days) and
  **Security** (grade on the tab). The last tab is remembered.
- Popup → Stats: **Blocked domains** on the page with counts; **Allow** adds an exception for the
  site to My filters (`@@||domain^$domain=site`), **Undo** removes it.
- Popup → Site → **Site broken?**: use the next lower mode on this site, pause NoAd on it, or open
  the Logger for this tab.
- Popup **Logger** button: opens the Logger filtered to the current tab, with **Reload that tab**
  (the Logger records requests only while it is open).
- Popup: quick chips for the site: **Pause 1 h**, **Block scripts**, **Reader view**, **Hide an
  element**.
- Dashboard Overview: a top band with the brand, the protection status and mode, today's blocks as
  a ring by category, and the last 7 days.
- Footer on the dashboard and the setup page: version, author credit (0xViKi, linked to the GitHub
  profile) and the tagline.
- Counters count up to new values; they show the value at once with "reduce motion".

### Changed

- Medium (the default mode) now includes **uBlock filters – Badware risks** (scam, fake-update and
  malware pages), as uBlock Origin does by default. Before, it came with Strong only. Medium uses
  20,383 DNR rules on Chromium Standard (the browser guarantees 30,000) and 283 regex rules (the
  limit is 1,000).
- Chromium Standard: the DNR compiler merges rules that differ in one list condition only (sites,
  request domains, top-level sites or resource types) into one rule with the union of the lists,
  and drops site-specific copies of a rule that already applies on every site. The bundled
  rulesets go from 24,679 to 23,800 rules (uBlock filters: 4,126 to 3,536; Unbreak: 1,488 to
  1,236). Checked against the old rulesets with 1.87 million requests, including one aimed at
  each site of each site-specific rule: the same decision for all but one request. That request
  matches two redirects of equal priority from uBlock filters (`p2pplay.pro`), where Chromium does
  not define the winner.
- Popup: smaller text and controls (14 px base size); smaller "blocked on this page" figure.
- Dark is the default theme. Settings saved with the old default ("System") change to Dark
  (settings version 11); a chosen Light or Dark stays.
- Heading and wordmark font: Space Grotesk (bundled, OFL-1.1), replacing Chakra Petch.
- Capabilities: "Not yet requested" is now "Not used", with the reason (TLS details, site
  permission settings). No more "(Phase 6)" texts.
- Dashboard Overview: "Today", "30 days" and "Total" include threats.
- Code clean-up: removed the empty `apps/dashboard` and `packages/dns-filtering` skeleton packages
  (the dashboard is an extension page; hostname sets are in `filter-engine`). Unused exports made
  file-local. One list-title function for the popup and the dashboard; catalogue look-ups by id
  use a map. The popup skips re-rendering when a poll returns the same data.

### Fixed

- Blocked page, Chromium: **Go back** loaded the blocked address again (the browser's error page
  is the entry before NoAd's page), which opened the blocked page again. It now skips both.
- Pop-ups from a tab loaded before the background started (browser start, or after Chrome put
  the background to sleep) were not checked: the opener's address now comes from
  `webNavigation.getFrame`, which needs no site access.
- Chromium, with user scripts allowed: after a pause, a mode change or a list change, the next
  page load waited about 5 s (up to 10 s) while the browser re-registered the scriptlets. NoAd
  wrote two match patterns per site (`*://d/*` and `*://*.d/*`); the second alone matches both.
  With one pattern per site the wait is about 1.2 s (measured with the bundled lists, 19,248
  sites). A likely cause of slow page loads in Aggressive mode.
- Browsers with their own version numbers (Vivaldi 7, Opera): NoAd checked API versions against
  the browser's version, not the Chromium version, so it reported "Scriptlets at document start:
  Needs version 120 or later" in Vivaldi. It now uses the Chromium engine version.
- `cosmetic.page` and scriptlet injection no longer fail when a frame or tab goes away first
  ("Frame with ID … was removed", seen in Vivaldi).
- User scripts: NoAd checks them with a call to the API, not by the API's presence, re-registers
  scriptlets as soon as the check succeeds, and offers **Reload NoAd** when the browser allows
  user scripts but NoAd's background has not seen it (reported in Vivaldi).
- Aggressive mode, Chromium Standard: when the browser reports a page in a tab as a frame (a
  likely cause of pages not loading in Vivaldi), NoAd stops blocking third-party frames and logs
  it. Not reproduced in a test browser.

## [1.0.0] - 2026-12-22

First complete release (implementation phases 1–10). Self-distributed: there is no store listing
(ADR-0004). Supported: Chrome, Edge, Brave, Opera and Vivaldi 128+ (Chromium Standard; Chromium Full
by policy install) and Firefox 128+. See `docs/BROWSER_COMPATIBILITY.md` for what was tested in
each browser.

### Filtering

- Own filtering engine: ABP, uBlock Origin and AdGuard network syntax, hosts and domain lists,
  `!#if` preprocessing, `$badfilter`, `$important`, `$redirect`, `$removeparam`, `$csp`,
  `$denyallow`, `$to`, entities. Precedence tiers with an explanation for every decision.
- Compact engine segments in typed arrays, cached as snapshots: about 23 ms to restore the
  default lists at start (`docs/BENCHMARKS.md`).
- Chromium Standard: declarativeNetRequest rulesets compiled at build time, with priority bands,
  hostname packing and rule budgets; list updates installed as dynamic rules.
- Chromium Full (policy install) and Firefox: the full engine through blocking webRequest; on
  Chromium Full a DNR backstop covers the service worker's start.
- Four protection modes (Light, Medium, Strong, Aggressive) over 11 bundled lists.
- List manager: subscriptions by address, safe update pipeline (size and content checks), held
  versions, rollback, local import, duplicate detection, licence data.
- Cosmetic filtering: specific and generic hiding, `:style()`, procedural operators, `:remove()`,
  exceptions, `$generichide` and related options, a surveyor for low-generic rules.
- Scriptlets and redirect resources vendored from uBlock Origin 1.77.4, with trusted-only
  scriptlets refused from untrusted lists; injection through `userScripts` (before page scripts)
  with a fallback.
- HTML filtering on Firefox (`##^` and AdGuard `$$`).
- CNAME uncloaking on Firefox (`dns` API).
- Per-site settings (scripts, images, third-party, denylist, timed pause), protection and site
  profiles, Allowlist-only.
- My filters: a rule editor with highlighting, completion, lint, explanations, groups, search,
  version history; a simulator that answers "what would happen to this request" per browser.
- Temporary allow and block rules from the logger, which end when the browser closes.

### Privacy and security

- Threat feeds (phishing and malware lists), URL tracking-parameter cleaning.
- Browser privacy settings (WebRTC and others, with the `privacy` permission), notification-prompt
  and fingerprinting guards.
- Security heuristics with confidence levels (look-alike names, passwords over HTTP, forms posting
  to other sites, risky downloads), tested against a 664-host false-positive corpus.
- Site security report, privacy score with its breakdown, TLS details on Firefox, permission audit.
- No telemetry and no remote code. Remote lists are data only.

### User experience

- Popup with protection controls, statistics and site hints ("This site may be broken").
- Dashboard with 16 sections (Simple and Advanced views), command palette (Ctrl+K), keyboard
  commands, activity log, notifications with preferences.
- Element picker, request logger, blocked page with "Proceed once", DNS section.
- Reader view: extraction, sanitised overlay in a closed shadow root, themes and typography,
  per-site preferences, auto-open.
- Statistics from collected data only, retention controls, an opt-in tracker graph.
- Import and export: NoAd backups with a preview of changes and conflicts, restore points, uBlock
  Origin and AdGuard backup import, export of single parts as JSON or text.

### Tools and engineering

- `noad` command-line tool: validate, compile, test-url, import, export, inspect, diagnose. It and
  the extension give the same decisions over a shared 535-request corpus.
- Tests: unit and integration (Vitest), Chromium (Playwright), Firefox (WebDriver), differential
  tests against Ghostery's engine, parser fuzzing, security and regression suites, accessibility
  checks (axe), UI and content-script budgets.
- Release pipeline: deterministic packages, a check of every package against its manifest
  definition, SHA-256 checksums, optional AMO unlisted signing, draft GitHub releases.
- Tested on Chrome for Testing 158, Microsoft Edge 155 and Firefox 162.

### Fixed in the release work (Phase 10)

- The "This site may be broken" hint could miss blocks to the site itself when the browser
  reported a page load twice (R-0011).
- Firefox and Chromium Full read the cached compiled lists in parallel at start and after a mode
  change: restore in Firefox went from 528 ms to 278–349 ms.
- Builds are reproducible: the scriptlet key comes from the build id instead of a random value.
- `tldts` and `tldts-core` were shipped without their notice; they are now listed with their
  licence texts, and the licence test computes the shipped packages from the dependency graph.
  The CLI file carries the licence texts of the packages it bundles.

### Known limitations

See `PROJECT_STATUS.md` and `docs/TROUBLESHOOTING.md`. In short: Chromium Standard cannot match
every list rule (DNR limits); scriptlets need "Allow User Scripts" for the earliest injection;
HTML filtering and CNAME uncloaking are Firefox-only; the Firefox package is unsigned unless AMO
keys are configured. Engine restore in Firefox takes about 0.3 s (budget 50 ms, met in Node only);
content-script budgets were revised to count the checks run after load (`docs/PERFORMANCE.md`).
Brave, Opera, Vivaldi and Firefox 128 ESR were not tested.

[Unreleased]: https://github.com/0xViKi/noad/compare/v3.6.0...HEAD
[3.6.0]: https://github.com/0xViKi/noad/compare/v3.5.0...v3.6.0
[2.0.0]: https://github.com/0xViKi/noad/compare/v1.2.0...v2.0.0
[1.2.0]: https://github.com/0xViKi/noad/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/0xViKi/noad/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/0xViKi/noad/releases/tag/v1.0.0
