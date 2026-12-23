# Bundled filter-list snapshots

Third-party data, redistributed under each list's licence. Refreshed only on purpose with `pnpm lists:update` (downloads, inlines `!#include` files, then re-checks regexes in Chromium). Sources, hashes and dates: [`lists.lock.json`](lists.lock.json). Catalogue: [`packages/catalog/src/index.ts`](../../../packages/catalog/src/index.ts). The licence in each list's header must match the catalogue: `pnpm lists:update` stops and `tests/integration/licenses.test.ts` fails if it changes. Notices: [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).

| File | List | Licence | Source |
|---|---|---|---|
| `easylist.txt` | EasyList | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `easyprivacy.txt` | EasyPrivacy | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `fanboy-annoyance.txt` | Fanboy's Annoyance List | GPL-3.0 or CC BY-SA 3.0 | https://easylist.to/ |
| `ubo-*.txt` | uBlock Origin filters (uAssets) | GPL-3.0 | https://github.com/uBlockOrigin/uAssets |
| `stevenblack-hosts.txt` | StevenBlack unified hosts | MIT (aggregates other sources; see its header) | https://github.com/StevenBlack/hosts |
| `urlhaus.txt` | Online Malicious URL Blocklist (URLhaus), domain-level edition | CC0-1.0 (data), MIT (scripts) | https://gitlab.com/malware-filter/urlhaus-filter |
| `phishing-filter.txt` | Phishing URL Blocklist (PhishTank, OpenPhish, IPThreat), domain-level edition | CC0-1.0 (data), MIT (scripts) | https://gitlab.com/malware-filter/phishing-filter |
| `hagezi-fake.txt` | HaGeZi's Fake (scams, fake shops, traps) | GPL-3.0 | https://github.com/hagezi/dns-blocklists |
| `scam-blocklist.txt` | Scam Blocklist by DurableNapkin | MIT | https://github.com/durablenapkin/scamblocklist |
| `hagezi-pro.txt` | HaGeZi's Multi PRO (optional, off by default) | GPL-3.0 | https://github.com/hagezi/dns-blocklists |
| `adguard-url-tracking.txt` | AdGuard URL Tracking, uBlock Origin edition | GPL-3.0 | https://github.com/AdguardTeam/AdguardFilters |
| `nocoin.txt` | NoCoin (cryptomining scripts) | MIT | https://github.com/hoshsadiq/adblock-nocoin-list |

`licenses/` holds the full licence texts of the MIT and CC0 lists; every build copies them to `licenses/list-*.txt`.

The threat feeds use the domain-level ("AdGuard Home") editions: the full URLhaus edition lists about 200,000 single URLs, more than Chromium's rule budget allows. Single malicious URLs on otherwise good hosts are therefore not blocked.

`regex-verdicts.json` records which list regexes Chromium's declarativeNetRequest accepts (`scripts/check-regexes.ts`); regexes it rejects or that were never checked are left out of the Chromium Standard rulesets and reported as not enforced.
