# Privacy

NoAd is local-first. It has no account, no server of its own and no telemetry. Everything it
learns about your browsing stays in your browser, and you can delete it.

This document describes what NoAd stores, what it sends, and to whom. It covers version 3.0.0. The
source of truth for storage is [ARCHITECTURE §9](docs/ARCHITECTURE.md#9-storage-layout), and for
permissions [PERMISSIONS.md](docs/PERMISSIONS.md).

## What NoAd sends over the network

NoAd makes only these requests itself:

| Request | To | When | What is sent |
|---|---|---|---|
| Filter-list updates | the address of each list: the bundled lists are on `raw.githubusercontent.com` (NoAd's own lists too: `0xViKi/noad`, every 24 hours) and `malware-filter.gitlab.io`; custom lists are on the hosts you add | when a list is due (each list's `! Expires:` value, 12 hours to 14 days), or when you click Update. You can turn updates off. | an ordinary `GET` for the list file. No cookies (`credentials: 'omit'`), no identifiers, nothing about you or your browsing. |

That is all. NoAd does **not**:

- send telemetry, crash reports, usage statistics or "anonymous" pings;
- look up addresses with an online reputation service. Threat checks use the downloaded lists, on your device;
- load remote code, fonts or images in its own pages (CSP `script-src 'self'`);
- contact the developers.

The list hosts see your IP address and the time of each download, as for any download. A custom
list on another host lets that host see the same.

Optional features that you start yourself:

- **Firefox CNAME uncloaking** (off by default) uses Firefox's `dns` API. Your browser resolves the
  names as it does anyway; NoAd sends nothing extra.
- **Firefox AMO signing** happens on the release machine, not in your browser.
- **Dashboard → About** shows the author's picture from NoAd's own package. Its links (GitHub,
  What's new, Report a problem) open only when you click them, in a normal browser tab; Report a
  problem opens an empty GitHub issue form and NoAd fills in nothing.
- **Popup → Clean link** writes the page address, without tracking parameters, to your clipboard.
  It is not stored or sent.

## What NoAd stores on your device

| Data | Where | How long |
|---|---|---|
| Settings, profiles, per-site settings, your custom lists' addresses, My filters | `storage.local` | until you change or remove them |
| Downloaded list versions (up to 3 per list), compiled engine caches | IndexedDB | until the list is removed; caches are rebuilt when needed |
| Statistics: daily totals by category and list, and the registrable domain of blocked third-party requests | IndexedDB | 30 days by default (Dashboard → Settings); **Clear statistics** deletes them |
| Per-site statistics (first-party host names) and the tracker graph | IndexedDB | **off by default**; only when you turn them on |
| Activity log: list updates, threats blocked, risky downloads, setting changes | `storage.local` | at most 500 entries; one-click clear |
| List-recommendation counts (pages seen, pages with a consent banner, pages per language) | `storage.local` | **off by default**; deleted when you turn it off |
| Restore points (your settings before an import or a profile change) | `storage.local` | the last 5 |
| My filters versions | `storage.local` | the last 20 |
| Temporary rules, per-tab state, blocked-page records | `storage.session` | until the browser closes |
| Messages in the popup: address or site, time and reason of blocked pop-ups, blocked pages and password warnings (the last 50) | `storage.session` (memory) | until the browser closes, **Clear all**, or Settings → Messages is turned off; those of a private window until their tab closes, and only shown in private windows |
| Request logger | memory only | only while a logger view is open; emptied 15 s after the last read |
| Site security facts (password fields, form targets, resource hosts, redirect chains, TLS details on Firefox) and download checks | memory only | forgotten when the tab closes or the browser restarts |
| Reader view preferences, per-site Reader settings | `storage.local` | until you change them |
| Password warning: the names of sites (registrable domains) where you typed a password | `storage.local` | at most 2,000; **Clear the list** in Dashboard → Privacy; never the passwords or page addresses |
| HTTPS upgrade: sites where https did not load | `storage.local` | at most 500; only while the upgrade is on; one-click clear |
| Forget sites: the origins of pages open in each tab | `storage.session` | until the browser closes; only while "Forget sites" has its permission |
| Snooze: the CSS selectors of what you hid, with the tab and the site's host name | `storage.session` | until the page loads again or the tab closes |
| Annoyances by site: host names and the kinds you turned on | `storage.local` | until you clear them (Dashboard → Hiding) |
| Pop-up policy by site (Block all or Allow): host names | `storage.local` | until you change them (Popup → Site → Pop-ups on this site) |
| Blocked pop-ups: address, time and reason, per tab (the last 20) | memory only | forgotten when the tab closes or the browser restarts |

NoAd does not store the addresses of the pages you visit, page content, form values, cookies or
passwords (the password warning keeps site names only, as above). Statistics keep counts and domains of blocked requests, not page addresses.

## What runs in web pages

- The content script runs in each frame of sites NoAd has access to. It reads class and id names
  for hiding rules, and (top frame, 2 s after load) facts for the site security report: password
  fields and where their forms post, the host names of loaded resources, and the site's
  permission states. It sends these only to NoAd's background, never to a server, and never the
  values of fields. It also lists session-recording services the page loaded (their names only),
  and, when you focus a password field, asks the background whether to warn (it sends no value;
  the background checks the frame's address). When you copy, it removes tracking parameters from
  copied links.
- Page guards (scam-page, clipboard, notification and fingerprint guards) run in the page's own
  world on sites NoAd has access to. They change how some browser features answer the page; they
  send nothing.
- Scriptlets from filter lists run in the page's own world to stop ads and trackers. They come
  from NoAd's package only (uBlock Origin's library); list text is never run as code.
- Reader view reads the page to build its view. Nothing is sent anywhere. Its fonts come from
  NoAd's package and are added to the page's font list only while the view is open (the page could
  see them there, as it can see that Reader view is open). Read aloud uses only speech voices
  installed on your computer, so the text is not sent to an online speech service.
- Snooze and Banish run in the top frame only when you start them. Snooze sends the
  selector of each element you hide to NoAd's background; Banish sends the filter you save.
  **Unlock page** and the annoyance checks change only the page's styles; they send nothing.
- The content script keeps the address of the link you last clicked (or "not a link") and how long
  ago, in memory. NoAd's background asks for it only when the page opens a new tab, to decide on
  the pop-up guard. It is not stored. The blocked pop-up notice shows inside the page in a closed
  shadow root; the page cannot read it.
- Popup → Stats → **Loaded from others** reads the host names in the page's own list of loaded
  resources when you open that view. They are shown in the popup and not stored.

## Permissions

Every permission is listed with its reason in [PERMISSIONS.md](docs/PERMISSIONS.md). Access to all
sites, `webRequest` for the logger on Chromium Standard, `privacy`, `downloads`, `notifications`,
`browsingData` (forget a site), `management` (extension audit) and (on Firefox) `userScripts` are
**optional**: NoAd asks only when you use the feature that needs
them.

## Exports and backups

Exports (backups, logger CSV/JSON, rule files) are files you save. They can contain your rules,
custom list addresses, site names you configured and, for logger exports, request addresses. Treat
them like any file with browsing data.

## Deleting your data

- Dashboard → Overview → Statistics data → **Clear statistics**; Dashboard → Activity → **Clear
  activity**.
- Dashboard → Statistics → **Stop keeping per-site data** deletes the per-site data; turning off
  list recommendations deletes their counts.
- Removing NoAd deletes all its storage (the browser does this on uninstall).

## Changes

Changes to this document are listed in [CHANGELOG.md](CHANGELOG.md). A new network request or a new
kind of stored data is a change that must be documented here in the same commit.
