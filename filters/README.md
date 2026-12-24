# NoAd filter lists

NoAd's own filter lists: domains the big lists miss. Every NoAd downloads these files every
24 hours (`! Expires: 1 day`) and ships a copy, so they work before the first download. You can
turn each one off in Dashboard → Filter lists.

| File | Kind | Statistics | An entry blocks |
|---|---|---|---|
| `noad-ads.txt` | Ads | Ads | requests and pop-ups (`||domain^`, `||domain^$popup`) |
| `noad-privacy.txt` | Trackers | Trackers | requests (`||domain^`) |
| `noad-malware.txt` | Malware and scams | Threats | requests, and opening the site: NoAd shows its blocked page (`||domain^$all`) |
| `noad-miners.txt` | Crypto miners | Threats | requests (`||domain^`) |

## Add a domain

Each entry is one `! why` line (what the domain is, where you saw it, the date), then its rules.
Newest entries go first, under the header. The CLI writes the entry and raises the version:

```bash
pnpm -s build:cli && pnpm -s noad extras add ads.example --kind ads --why "Pop-under network on video sites."
```

Then merge the change to `main`. CI checks every list (`packages/catalog/src/noad-lists.test.ts`):
the header, a why line for each entry, one domain per entry, no domain twice. The extension's
bundled copies in `apps/extension/lists/` must match these files; the CLI updates both.

A domain leaves these lists when the big lists block it.

Licence: GPL-3.0-or-later, as NoAd.
