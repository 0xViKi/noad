# Differential testing

NoAd's network engine is checked against [Ghostery's adblocker](https://github.com/ghostery/adblocker)
(`@ghostery/adblocker` 2.20.3, MPL-2.0). Ghostery is used only as a test oracle: it is a dev
dependency and nothing from it ships in the extension.

## How it works

`tests/differential/differential.ts`:

1. Both engines load the same list text.
   - Hosts lines (`0.0.0.0 host`) become `||host^` for Ghostery, which reads only adblock syntax.
   - `!#if` blocks are resolved for Ghostery with its own condition evaluator, using NoAd's
     environment (`chromium`, `webrequest`). Without this, the engines would load different branches.
2. The request corpus is generated from the rules: one request aimed at each blocking rule, one at
   each exception, plus 30 ordinary requests that must not be blocked. Duplicates are dropped.
3. Each request is matched by both engines. NoAd "blocks" on a block or redirect decision. Ghostery
   blocks when it matches a filter and no exception.
4. Every disagreement must match one entry in `KNOWN_DIFFERENCES`. An unexplained disagreement fails
   the test.

Run it:

- `pnpm test` includes `tests/integration/differential.test.ts`. It covers all 11 lists and takes
  about 20 s.
- `node scripts/differential.ts [listId ...]` prints a report. It covers EasyList and EasyPrivacy
  by default. Set `SHOW=N` to list more disagreements.

## Results (2026-12-15 list snapshots)

| Lists | Requests | Agreement | Disagreements |
|---|---:|---:|---:|
| EasyList + EasyPrivacy | 110,733 | 99.990% | 11 (5 `$rewrite`, 6 `$popup` with other types) |
| All 11 bundled lists | 213,171 | 99.964% | 76 (64 where NoAd blocks, 12 where Ghostery blocks) |

All 76 disagreements are explained:

| Cause | Count | Which engine follows uBlock Origin |
|---|---:|---|
| `$popup` together with other types (`$popup,doc`) | 49 | NoAd. Ghostery drops these rules and exceptions; uBO applies every type named, and NoAd now does too (it used to drop them). |
| `$reason=` | 8 | NoAd. Ghostery drops these rules (badware and phishing sites). |
| `$badfilter` | 7 | NoAd. Ghostery merges similar filters (shown joined by `<+>`) and the merged filter ignores the `$badfilter` from another list. |
| `$rewrite=abp-resource` | 5 | NoAd treats it as a redirect. Ghostery does not support it. |
| `$strict1p` / `$strict3p` | 3 | NoAd. Ghostery does not support these options. |
| `redirect=none:N` | 2 | NoAd. In uBO this only disables lower-priority redirects; the request stays blocked. |
| `redirect-rule=` + `$important` against an exception | 1 | NoAd. `redirect-rule` only redirects requests that are already blocked. |
| Negated-only types (`$~script,~xhr`) on a main-frame load | 1 | NoAd. In uBO such rules do not apply to `document`. |

## Bugs found and fixed

The differential run found three NoAd parser bugs. All are fixed and covered by unit tests:

- `host>>##…` cosmetic lines (uBO frame-descendant domains) were parsed as network rules. They are
  now dropped with P002.
- Cosmetic-looking lines whose domain prefix is invalid (for example `foo/bar.php#@#.x`) fell
  through to the network parser. They are now dropped with P009.
- Lines over 8 KiB were dropped, which lost 7 real rules; the longest is 17,490 characters. The
  limit is now 64 KiB.

It also found a Ghostery hang. Ghostery loops forever on `https://…/ad_log.php#@#._banner_view`,
which the old corpus produced from one of those misparsed lines. The corpus now skips URLs that
contain `#`.

## Limits

- The test covers network filtering only. Cosmetic filtering and scriptlets come in Phase 5, with
  their own tests.
- The corpus targets each rule once. It does not search for edge cases between rules, such as
  overlapping wildcards. The unit tests in `filter-engine` cover those.
- Ghostery's behaviour is not ground truth. Each known difference was checked by hand against uBO's
  documented semantics.
