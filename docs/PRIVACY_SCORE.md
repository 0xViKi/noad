# Privacy score

The popup and Dashboard → Security show a privacy score for the page in the current tab: a number from 0 to 100 and a grade from A to F.
This document is the method. The code is `packages/security-engine/src/score.ts`; change both together.

## Principles

- **The score is 100 minus a list of deductions.** Every deduction is a line in the breakdown, with its reason and its maximum. There are no hidden weights.
- **Only what NoAd measured counts.** When NoAd cannot measure an input (no access to the site, the page is still loading), the input is left out and named under "Not measured". It does not count as good or bad.
- **It describes this visit.** The score reflects what the page did while you had it open, with NoAd's protection on. It is not a reputation, a safety rating or a guarantee.
- **Local only.** All inputs come from your browser. Nothing is sent anywhere to compute it.

## Deductions

| Item | Input | Points | Maximum |
|---|---|---|---|
| Connection | The page is plain HTTP | 30 | 30 |
| | Firefox reports the TLS connection as broken or insecure | 30 | |
| | Firefox reports the TLS connection as weak (old protocol or cipher) | 10 | |
| Mixed content | Resources an HTTPS page loads, or refers to in its markup, over HTTP | 5 for the first, 1 for each more | 10 |
| Trackers | Requests to known trackers that the page tried (NoAd blocked them) | 2 each | 25 |
| Ads | Requests to known ad servers that the page tried (NoAd blocked them) | 1 each | 10 |
| Third parties | Other sites (registrable domains) whose resources loaded on the page | the first 2 free, then 1 each | 15 |
| Site permissions | Permissions you gave the site: geolocation, camera, microphone, notifications, clipboard reading | 5 each | 10 |
| | Other permissions: persistent storage, MIDI, storage access | 2 each | |
| Security warnings | High-confidence warnings (see below) | 25 each | 40 |
| | Medium-confidence warnings | 10 each | |

The score is never below 0. The maximums add up to more than 100, so a page with many problems reaches 0 before every item is at its maximum.

Notes:

- Mixed content is not counted on an HTTP page: the Connection item already covers it.
- Trackers and ads count what the page *tried*, because a page that tries to track you is less private even when NoAd stops it. They come from NoAd's per-tab counters, which reset when the tab loads a new page.
- Third parties are what *loaded* (the browser's Resource Timing list), so blocked requests are not counted twice. CDNs and font hosts count as third parties: they also see your visit.
- Low-confidence findings are information only. They are listed in the report and never change the score.

## Grades

| Grade | Score |
|---|---|
| A | 90–100 |
| B | 75–89 |
| C | 60–74 |
| D | 40–59 |
| F | 0–39 |

## Where the inputs come from

| Input | Source | Needs |
|---|---|---|
| Connection | The page address; on Firefox, `webRequest.getSecurityInfo` for the page request | Firefox: access to the site. Chromium gives extensions no TLS details, so only HTTP vs HTTPS counts there |
| Mixed content, third parties, permissions, password forms | NoAd's content script in the page's top frame, 2 seconds after the page loads (`performance.getEntriesByType('resource')`, the page markup, `navigator.permissions.query`) | Access to the site |
| Trackers, ads | NoAd's blocking counters for the tab | — |
| Security warnings | `@noad/security-engine`: the host name, the password forms, the redirect chain | Redirects: access to the site; on Chromium Standard also the request-logger (`webRequest`) permission |

## Security warnings and confidence

Each warning has a confidence level:

- **High**: a strong, specific signal. Examples: a brand name spelled with look-alike letters (`pаypal.com` with a Cyrillic а, `paypa1.com`); a brand domain in front of another site (`paypal.com.account-check.xyz`); a password form on a plain HTTP page or posting over HTTP; a password form on a look-alike site; a redirect chain that ends on a look-alike site.
- **Medium**: often abuse, but with legitimate uses. Examples: one label mixing alphabets; a name written only in non-Latin letters that look Latin; a brand name joined with words such as "login" or "verify"; a redirect from HTTPS down to HTTP; a password form on a bare IP address.
- **Low**: information. Examples: a name one typing error away from a long brand name; a brand-like word on a shared host; a long redirect chain or a link shortener; a password form that posts to another site.

Brand names that are also ordinary words (`apple`, `office`, `booking`, `chase`, `steam`…) never produce more than low confidence on their own.

The heuristics are tested against a corpus of more than 600 legitimate host names (`packages/security-engine/test-data/legit-domains.txt`), including internationalised names such as `müller.de`, `россия.рф` and `日本語.jp`. The test requires zero medium or high warnings on them and low findings on at most 2 %.

## Limits

- The score cannot see what a page does on its server, what it does with data you type, or what its own first-party scripts collect.
- A page that NoAd has no access to gets a score from fewer inputs; the report says which ones are missing.
- Pages that change after the first 2 seconds (single-page apps) are measured as they were at that time. Open the popup again after you reload the page to measure again.
- The brand list is small on purpose (about 40 brands). Look-alikes of other brands are not detected by name.
