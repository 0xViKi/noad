# Regression suite

Every significant bug fix gets an entry here and a test that fails without the
fix. Unit-level regressions live in `regressions.test.ts` (run by `pnpm test`).
Bugs that only show in a real browser are guarded by the browser suites; the
table names the test.

| Id | Bug | Fixed in | Guarded by |
|---|---|---|---|
| R-0001 | `$domain` on a `\|\|host^` rule implied strict blocking, so whole pages were blocked | Phase 3 | `regressions.test.ts` |
| R-0002 | A manifest icon path did not exist; Vivaldi refused to load the extension | Phase 5 | `regressions.test.ts` |
| R-0003 | Scriptlets ran after the page's first inline script on Chromium | Phase 5 (P5.2) | `tests/browser/scriptlets.chromium.spec.ts` ("before the page's first inline script, every time") |
| R-0004 | Redirect rules let requests through when NoAd had no access to the site | Phase 5 (P5.2) | `tests/browser/scriptlets.chromium.spec.ts` ("without site access") |
| R-0005 | `host>>` frame-descendant cosmetic lines were read as network rules | Phase 3 | `packages/rule-parser/src/rule-parser.test.ts` ("recognises `host>>` domains…") |
| R-0006 | Command palette: the selection went to −1 when there were no results | Phase 8 | `tests/browser/activity.chromium.spec.ts` (Ctrl+K test, arrow keys) |
| R-0007 | Command palette: a late `close` event cleared an open palette (Chromium) | Phase 9 | `tests/browser/activity.chromium.spec.ts` (Ctrl+K test, "Done" status after an action) |
| R-0008 | My filters lint checked normalised text, so trailing spaces gave no warning | Phase 9 (P9.3) | `regressions.test.ts` |
| R-0009 | Temporary rules were refused: the cosmetics wrapper did not forward `setSessionRules` | Phase 9 (P9.4) | `regressions.test.ts` (checks every optional backend method) |
| R-0010 | The logger's temporary-rules panel did not refresh after a rule was added elsewhere | Phase 9 (P9.4) | `tests/browser/session-rules.chromium.spec.ts` |
| R-0011 | A second tab "loading" signal for one page load cleared the first-party block count, so the "may be broken" hint was sometimes missed (seen in Edge 155 and once in Chromium under load) | Phase 10 | `packages/core/src/page-reports.test.ts` (R-0011) |
| R-0012 | Snooze hid an ancestor (the whole content area) for an element without a name of its own, Banish offered the ancestor as "Exact", and both found nothing more than 8 levels deep | 4.0.5 | `tests/browser/hiding.chromium.spec.ts` (R-0012) |
| R-0013 | Element hiding did not work in `about:blank`, written and `srcdoc` frames | 4.0.5 | `tests/browser/cosmetic.chromium.spec.ts` (R-0013), the Firefox cosmetic test |
| R-0014 | Unlock page acted once: the page could lock itself again, refuse the wheel, or keep an inner box locked | 4.0.5 | `tests/browser/hiding.chromium.spec.ts` (R-0014) |

## Adding an entry

1. Write a test that fails on the code before the fix.
2. Add a row with the next id. Name the test in the row.
3. Prefer a unit test here. Use a browser test only when the bug needs a real browser.
