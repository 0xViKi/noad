# Bundled filter-list snapshots

Third-party data, redistributed under each list's licence. Refreshed only on purpose with `pnpm lists:update` (downloads, inlines `!#include` files, then re-checks regexes in Chromium). Sources, hashes and dates: [`lists.lock.json`](lists.lock.json). Catalogue: [`packages/catalog/src/index.ts`](../../../packages/catalog/src/index.ts). The licence in each list's header must match the catalogue: `pnpm lists:update` stops and `tests/integration/licenses.test.ts` fails if it changes. Notices: [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).

| File | List | Licence | Source |
|---|---|---|---|
| `easylist.txt` | EasyList | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `easyprivacy.txt` | EasyPrivacy | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `fanboy-annoyance.txt` | Fanboy's Annoyance List | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `ubo-*.txt` | uBlock Origin filters (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets |
| `stevenblack-hosts.txt` | StevenBlack unified hosts | MIT (aggregates other sources; see its header) | https://github.com/StevenBlack/hosts |

`regex-verdicts.json` records which list regexes Chromium's declarativeNetRequest accepts (`scripts/check-regexes.ts`); regexes it rejects or that were never checked are left out of the Chromium Standard rulesets and reported as not enforced.
