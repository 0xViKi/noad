# @noad/filter-list-manager

Downloads, checks, stores and activates filter-list versions. Everything a list server sends is treated as untrusted.

| Module | Role |
|---|---|
| `fetch.ts` | HTTPS-only download (plain HTTP to loopback only), no cookies, conditional headers, streamed size cap, timeout, strict UTF-8, final-URL check after redirects |
| `sniff.ts` | Refuses HTML, JSON, binary and empty bodies before parsing |
| `includes.ts` | `!#include` from the same origin and directory, two levels, each file once, shared size cap (also used by `scripts/update-lists.ts`) |
| `gates.ts` | Analysis (rule counts, valid ratio, `! Expires:`) and sanity gates |
| `store.ts` | Versions and per-list state in a `BlobStore` (IndexedDB in the extension), three versions per list |
| `manager.ts` | `ListManager`: update, due checks with backoff, file import, rollback, held versions, removal; one operation at a time |

Status: implemented in Phase 4.3; list intelligence comes in P4.4. See [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) §8. Hostile-input cases are in `src/hostile.test.ts`.
